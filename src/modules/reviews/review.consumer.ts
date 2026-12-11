import type { ChannelModel, ConfirmChannel, ConsumeMessage } from 'amqplib';

import {
    createRabbitConsumerChannel,
    DEAD_LETTER_QUEUE,
    QUEUE,
    RETRY_QUEUES,
    toError,
} from '../../infrastructure/messaging/rabbitmq';

import {
    markReviewAsFailed,
    processReviewCreatedEvent,
} from './review.processor';
import {
    reviewCreatedEventSchema,
    type ReviewCreatedEvent,
} from '../../shared/events/review-created.event';

type ConsumerConnection = {
    connection: ChannelModel;
    channel: ConfirmChannel;
    consumerTag: string;
};

const INITIAL_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 30000;

// Number of times this message has already been retried.
const RETRY_COUNT_HEADER = 'x-retry-count';
const FAILURE_REASON_HEADER = 'x-failure-reason';
const FAILURE_MESSAGE_HEADER = 'x-failure-message';

// Pause before requeueing when a message could not be moved to another
// queue, so a broken channel cannot cause a tight redelivery loop.
const REQUEUE_DELAY_MS = 1000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown error';
}

function getRetryCount(message: ConsumeMessage): number {
    const value: unknown = message.properties.headers?.[RETRY_COUNT_HEADER];

    return typeof value === 'number' && Number.isInteger(value) && value > 0
        ? value
        : 0;
}

function safeAck(channel: ConfirmChannel, message: ConsumeMessage) {
    try {
        channel.ack(message);
    } catch {
        // The channel may already be closed. RabbitMQ will redeliver the
        // message and the processed-events check will skip it.
    }
}

function safeNack(
    channel: ConfirmChannel,
    message: ConsumeMessage,
    requeue: boolean,
) {
    try {
        channel.nack(message, false, requeue);
    } catch {
        // The channel may already be closed.
        // RabbitMQ will requeue unacknowledged messages.
    }
}

/**
 * Publishes a copy of the message to another queue and resolves once
 * RabbitMQ has confirmed it.
 */
function forwardMessage(
    channel: ConfirmChannel,
    queue: string,
    message: ConsumeMessage,
    headers: Record<string, unknown>,
): Promise<void> {
    return new Promise((resolve, reject) => {
        channel.sendToQueue(
            queue,
            message.content,
            {
                persistent: true,
                // amqplib types these properties as `any`.
                contentType: message.properties.contentType as
                    string | undefined,
                messageId: message.properties.messageId as string | undefined,
                type: message.properties.type as string | undefined,
                headers: {
                    ...message.properties.headers,
                    ...headers,
                },
            },
            (error: unknown) => {
                if (error) {
                    reject(toError(error));
                } else {
                    resolve();
                }
            },
        );
    });
}

/**
 * Moves the message to another queue and acknowledges the original.
 * If the move fails, the original is requeued so it is never lost.
 */
async function moveMessage(
    channel: ConfirmChannel,
    queue: string,
    message: ConsumeMessage,
    headers: Record<string, unknown>,
): Promise<void> {
    try {
        await forwardMessage(channel, queue, message, headers);

        safeAck(channel, message);
    } catch (error) {
        console.error(
            `Could not move message to ${queue}, requeueing:`,
            errorMessage(error),
        );

        await sleep(REQUEUE_DELAY_MS);
        safeNack(channel, message, true);
    }
}

export async function handleMessage(
    channel: ConfirmChannel,
    message: ConsumeMessage,
): Promise<void> {
    // 1. A message that cannot be parsed will never succeed:
    // park it in the dead-letter queue.
    let event: ReviewCreatedEvent;

    try {
        event = reviewCreatedEventSchema.parse(
            JSON.parse(message.content.toString()),
        );
    } catch (error) {
        console.error(
            `Dead-lettering malformed message ${message.properties.messageId ?? '(no id)'}:`,
            error,
        );

        await moveMessage(channel, DEAD_LETTER_QUEUE, message, {
            [FAILURE_REASON_HEADER]: 'MALFORMED_MESSAGE',
            [FAILURE_MESSAGE_HEADER]: errorMessage(error).slice(0, 1000),
        });
        return;
    }

    // 2. Process the event.
    let failure: unknown;

    try {
        await processReviewCreatedEvent(event);

        // Acknowledge only after successful processing.
        safeAck(channel, message);
        return;
    } catch (error) {
        failure = error;
    }

    // 3. Transient failure: schedule a retry through the next delay queue.
    const retryCount = getRetryCount(message);
    const retryQueue = RETRY_QUEUES[retryCount];

    if (retryQueue) {
        console.error(
            `Failed to process event ${event.eventId}, retry ${retryCount + 1}/${RETRY_QUEUES.length} in ${retryQueue.delayMs}ms:`,
            failure,
        );

        await moveMessage(channel, retryQueue.name, message, {
            [RETRY_COUNT_HEADER]: retryCount + 1,
        });
        return;
    }

    // 4. Retries exhausted: mark the review as failed and park the message.
    console.error(
        `Failed to process event ${event.eventId}, retries exhausted:`,
        failure,
    );

    try {
        await markReviewAsFailed(
            event,
            'PROCESSING_FAILED',
            errorMessage(failure),
        );
    } catch (error) {
        // The failure could not be recorded (e.g. the database is down).
        // Keep retrying at the longest delay rather than leaving the
        // review pending forever.
        const lastRetryQueue = RETRY_QUEUES[RETRY_QUEUES.length - 1];

        console.error(
            `Could not mark review ${event.reviewId} as failed, retrying later:`,
            error,
        );

        if (lastRetryQueue) {
            await moveMessage(channel, lastRetryQueue.name, message, {
                [RETRY_COUNT_HEADER]: retryCount,
            });
        } else {
            await sleep(REQUEUE_DELAY_MS);
            safeNack(channel, message, true);
        }
        return;
    }

    await moveMessage(channel, DEAD_LETTER_QUEUE, message, {
        [FAILURE_REASON_HEADER]: 'RETRIES_EXHAUSTED',
        [FAILURE_MESSAGE_HEADER]: errorMessage(failure).slice(0, 1000),
    });
}

export function startReviewConsumer() {
    let running = true;
    let current: ConsumerConnection | null = null;

    console.log('Review consumer started');

    async function consumeForever(): Promise<void> {
        let retryDelay = INITIAL_RETRY_DELAY_MS;

        while (running) {
            // Tracked outside the try block so a failure at any step
            // below can still close what was opened.
            let opened: Pick<
                ConsumerConnection,
                'connection' | 'channel'
            > | null = null;

            try {
                console.log('Connecting to RabbitMQ...');

                opened = await createRabbitConsumerChannel();

                const { connection, channel } = opened;

                connection.on('error', (error) => {
                    console.error('RabbitMQ connection error:', error.message);
                });

                channel.on('error', (error) => {
                    console.error('RabbitMQ channel error:', error.message);
                });

                if (!running) {
                    await channel.close().catch(() => undefined);
                    await connection.close().catch(() => undefined);
                    break;
                }

                await channel.prefetch(1);

                const { consumerTag } = await channel.consume(
                    QUEUE,
                    (message) => {
                        if (!message) {
                            return;
                        }

                        void handleMessage(channel, message);
                    },
                    { noAck: false },
                );

                current = {
                    connection,
                    channel,
                    consumerTag,
                };

                console.log('Review consumer connected and listening');

                retryDelay = INITIAL_RETRY_DELAY_MS;

                // Wait until RabbitMQ closes the connection or channel.
                await new Promise<void>((resolve) => {
                    connection.once('close', resolve);
                    channel.once('close', resolve);
                });

                console.warn('RabbitMQ consumer connection lost');

                if (current?.connection === connection) {
                    current = null;
                }

                await channel.close().catch(() => undefined);
                await connection.close().catch(() => undefined);
            } catch (error) {
                console.error('RabbitMQ consumer error:', error);

                if (opened && current?.connection === opened.connection) {
                    current = null;
                }

                // Do not leak the connection if setup failed midway.
                await opened?.channel.close().catch(() => undefined);
                await opened?.connection.close().catch(() => undefined);
            }

            if (running) {
                console.log(`Reconnecting to RabbitMQ in ${retryDelay}ms...`);

                await sleep(retryDelay);

                retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY_MS);
            }
        }
    }

    // Run the reconnect loop in the background.
    void consumeForever();

    return async function stop() {
        running = false;

        const active = current;
        current = null;

        if (active) {
            await active.channel
                .cancel(active.consumerTag)
                .catch(() => undefined);

            await active.channel.close().catch(() => undefined);
            await active.connection.close().catch(() => undefined);
        }

        console.log('Review consumer stopped');
    };
}
