import type { Channel, ChannelModel, ConsumeMessage } from 'amqplib';

import {
    createRabbitConsumerChannel,
    QUEUE,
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
    channel: Channel;
    consumerTag: string;
};

const INITIAL_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 30000;

const MAX_PROCESSING_ATTEMPTS = 5;
const PROCESSING_RETRY_DELAY_MS = 1000;
const REQUEUE_DELAY_MS = 10_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function safeAck(channel: Channel, message: ConsumeMessage) {
    try {
        channel.ack(message);
    } catch {
        // The channel may already be closed. RabbitMQ will redeliver the
        // message and the processed-events check will skip it.
    }
}

function safeNack(channel: Channel, message: ConsumeMessage, requeue: boolean) {
    try {
        channel.nack(message, false, requeue);
    } catch {
        // The channel may already be closed.
        // RabbitMQ will requeue unacknowledged messages.
    }
}

async function handleMessage(
    channel: Channel,
    message: ConsumeMessage,
): Promise<void> {
    // 1. A message that cannot be parsed will never succeed: drop it
    // instead of requeueing it forever.
    let event: ReviewCreatedEvent;

    try {
        event = reviewCreatedEventSchema.parse(
            JSON.parse(message.content.toString()),
        );
    } catch (error) {
        console.error(
            `Discarding malformed RabbitMQ message ${message.properties.messageId ?? '(no id)'}:`,
            error,
        );

        safeNack(channel, message, false);
        return;
    }

    // 2. Retry transient failures a limited number of times, with backoff.
    let lastError: unknown;

    for (let attempt = 1; attempt <= MAX_PROCESSING_ATTEMPTS; attempt++) {
        try {
            await processReviewCreatedEvent(event);

            // Acknowledge only after successful processing.
            safeAck(channel, message);
            return;
        } catch (error) {
            lastError = error;

            console.error(
                `Failed to process event ${event.eventId} (attempt ${attempt}/${MAX_PROCESSING_ATTEMPTS}):`,
                error,
            );

            if (attempt < MAX_PROCESSING_ATTEMPTS) {
                await sleep(PROCESSING_RETRY_DELAY_MS * 2 ** (attempt - 1));
            }
        }
    }

    // 3. Retries exhausted: give up on this review so the queue can move on.
    try {
        await markReviewAsFailed(
            event,
            'PROCESSING_FAILED',
            lastError instanceof Error ? lastError.message : 'Unknown error',
        );

        safeAck(channel, message);
    } catch (error) {
        // The failure could not even be recorded (e.g. the database is
        // down). Requeue, but only after a pause to avoid a tight loop.
        console.error(
            `Could not mark review ${event.reviewId} as failed, requeueing:`,
            error,
        );

        await sleep(REQUEUE_DELAY_MS);
        safeNack(channel, message, true);
    }
}

export async function startReviewConsumer() {
    let running = true;
    let current: ConsumerConnection | null = null;

    console.log('Review consumer started');

    async function consumeForever(): Promise<void> {
        let retryDelay = INITIAL_RETRY_DELAY_MS;

        while (running) {
            try {
                console.log('Connecting to RabbitMQ...');

                const { connection, channel } =
                    await createRabbitConsumerChannel();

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
