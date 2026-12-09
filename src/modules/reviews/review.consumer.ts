import type { Channel, ChannelModel, ConsumeMessage } from 'amqplib';

import {
    createRabbitConsumerChannel,
    QUEUE,
} from '../../infrastructure/messaging/rabbitmq';

import { processReviewCreatedEvent } from './review.processor';
import { reviewCreatedEventSchema } from '../../shared/events/review-created.event';

type ConsumerConnection = {
    connection: ChannelModel;
    channel: Channel;
    consumerTag: string;
};

const INITIAL_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 30000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function handleMessage(
    channel: Channel,
    message: ConsumeMessage,
): Promise<void> {
    try {
        const rawEvent: unknown = JSON.parse(message.content.toString());

        const event = reviewCreatedEventSchema.parse(rawEvent);

        await processReviewCreatedEvent(event);

        // Acknowledge only after successful processing.
        channel.ack(message);
    } catch (error) {
        console.error('Failed to process RabbitMQ message:', error);

        // Requeue for retry.
        // Consider adding a retry limit and dead-letter queue later.
        try {
            channel.nack(message, false, true);
        } catch {
            // The channel may already be closed.
            // RabbitMQ will requeue unacknowledged messages.
        }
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
