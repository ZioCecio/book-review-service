import { randomUUID } from 'node:crypto';

import {
    closePublisherConnection,
    invalidatePublisherChannel,
    getPublisherChannel,
    EXCHANGE,
    toError,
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
    channel: Awaited<ReturnType<typeof getPublisherChannel>>['channel'],
    event: {
        id: string;
        eventType: string;
        payload: unknown;
    },
): Promise<void> {
    return new Promise((resolve, reject) => {
        channel.publish(
            EXCHANGE,
            event.eventType,
            Buffer.from(JSON.stringify(event.payload)),
            {
                persistent: true,
                contentType: 'application/json',
                messageId: event.id,
                type: event.eventType,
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

export async function startOutboxPublisher() {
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
                let channel:
                    | Awaited<ReturnType<typeof getPublisherChannel>>['channel']
                    | undefined;

                try {
                    // Get the current channel for every event.
                    ({ channel } = await getPublisherChannel());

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

                    // Invalidate the channel if publishing failed.
                    if (channel) {
                        await invalidatePublisherChannel(channel);
                    }

                    await markAsFailed(
                        event.id,
                        publisherId,
                        message,
                        event.attempts,
                    );

                    // Stop processing this batch. The remaining claimed
                    // events will be recovered when their leases expire.
                    break;
                }
            }
        } catch (error) {
            console.error('Outbox polling failed:', error);
        } finally {
            polling = false;
        }
    }

    const interval = setInterval(() => void poll(), POLLING_INTERVAL_MS);

    await poll();

    return async function stop() {
        running = false;
        clearInterval(interval);

        while (polling) {
            await new Promise((resolve) => setTimeout(resolve, 50));
        }

        await closePublisherConnection();

        console.log('Outbox publisher stopped');
    };
}
