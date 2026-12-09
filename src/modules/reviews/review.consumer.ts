import type { ConsumeMessage } from 'amqplib';

import {
    createRabbitConsumerChannel,
    QUEUE,
} from '../../infrastructure/messaging/rabbitmq';

import { reviewCreatedEventSchema } from '../../shared/events/review-created.event';
import { processReviewCreatedEvent } from './review.processor';

export async function startReviewConsumer() {
    const { connection, channel } = await createRabbitConsumerChannel();

    // Process one unacknowledged message at a time.
    await channel.prefetch(1);

    console.log(`Listening for messages on queue: ${QUEUE}`);

    const { consumerTag } = await channel.consume(
        QUEUE,
        async (message: ConsumeMessage | null) => {
            if (!message) {
                return;
            }

            try {
                // 1. Parse the message
                const rawPayload: unknown = JSON.parse(
                    message.content.toString(),
                );

                // 2. Validate the event
                const event = reviewCreatedEventSchema.parse(rawPayload);

                // 3. Process the event
                await processReviewCreatedEvent(event);

                // 4. Acknowledge successful processing
                channel.ack(message);

                console.log(`Successfully processed event: ${event.eventId}`);
            } catch (error) {
                console.error('Error processing message:', error);

                // Requeue the message for another attempt.
                channel.nack(message, false, true);
            }
        },
        {
            noAck: false,
        },
    );

    return async function stop() {
        console.log('Stopping review consumer...');

        await channel.cancel(consumerTag);
        await channel.close();
        await connection.close();
    };
}
