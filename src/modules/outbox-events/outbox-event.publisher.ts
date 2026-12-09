import { randomUUID } from 'node:crypto';

import {
    createRabbitChannel,
    EXCHANGE,
    ROUTING_KEY,
} from '../../infrastructure/messaging/rabbitmq';

import {
    claimPendingEvents,
    markAsPublished,
    markAsFailed,
} from './outbox-event.repository';

const POLLING_INTERVAL_MS = 1000;
const BATCH_SIZE = 10;

const publisherId = randomUUID();

function publishMessage(
    channel: Awaited<ReturnType<typeof createRabbitChannel>>['channel'],
    event: {
        id: string;
        eventType: string;
        payload: unknown;
    },
): Promise<void> {
    return new Promise((resolve, reject) => {
        const message = Buffer.from(JSON.stringify(event.payload));

        channel.publish(
            EXCHANGE,
            ROUTING_KEY,
            message,
            {
                persistent: true,
                contentType: 'application/json',
                messageId: event.id,
                type: event.eventType,
            },
            (error) => {
                if (error) {
                    reject(error);
                } else {
                    resolve();
                }
            },
        );
    });
}

export async function startOutboxPublisher() {
    const { connection, channel } = await createRabbitChannel();

    console.log('Outbox publisher started');

    let running = true;
    let polling = false;

    async function poll() {
        if (!running || polling) {
            return;
        }

        polling = true;

        try {
            const events = await claimPendingEvents(publisherId, BATCH_SIZE);

            for (const event of events) {
                try {
                    await publishMessage(channel, event);

                    await markAsPublished(event.id, publisherId);

                    console.log(`Published event ${event.id}`);
                } catch (error) {
                    const message =
                        error instanceof Error
                            ? error.message
                            : 'Unknown publishing error';

                    console.error(
                        `Failed to publish event ${event.id}:`,
                        message,
                    );

                    await markAsFailed(
                        event.id,
                        publisherId,
                        message,
                        event.attempts,
                    );
                }
            }
        } catch (error) {
            console.error('Outbox polling failed:', error);
        } finally {
            polling = false;
        }
    }

    const interval = setInterval(() => void poll(), POLLING_INTERVAL_MS);

    // Process existing events immediately at startup.
    await poll();

    return async function stop() {
        running = false;
        clearInterval(interval);

        // Wait for the current polling operation to finish.
        while (polling) {
            await new Promise((resolve) => setTimeout(resolve, 50));
        }

        await channel.close();
        await connection.close();

        console.log('Outbox publisher stopped');
    };
}
