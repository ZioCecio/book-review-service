import amqp, { type ConfirmChannel, type ChannelModel } from 'amqplib';

const EXCHANGE = 'book-review.events';
const QUEUE = 'review.created';
const ROUTING_KEY = 'review.created';

export async function createRabbitChannel(): Promise<{
    connection: ChannelModel;
    channel: ConfirmChannel;
}> {
    const connection = await amqp.connect({
        hostname: process.env.RABBITMQ_HOST ?? 'localhost',
        port: Number(process.env.RABBITMQ_PORT ?? 5672),
        username: process.env.RABBITMQ_USER!,
        password: process.env.RABBITMQ_PASSWORD!,
        vhost: '/',
    });

    const channel = await connection.createConfirmChannel();

    await channel.assertExchange(EXCHANGE, 'topic', {
        durable: true,
    });

    await channel.assertQueue(QUEUE, {
        durable: true,
    });

    await channel.bindQueue(QUEUE, EXCHANGE, ROUTING_KEY);

    return { connection, channel };
}

export { EXCHANGE, ROUTING_KEY };
