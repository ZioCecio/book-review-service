import amqp, { type ConfirmChannel, type ChannelModel, Channel } from 'amqplib';

const EXCHANGE = 'book-review.events';
const QUEUE = 'review.created';
const ROUTING_KEY = 'review.created';

async function getConnection(): Promise<ChannelModel> {
    return await amqp.connect({
        hostname: process.env.RABBITMQ_HOST ?? 'localhost',
        port: Number(process.env.RABBITMQ_PORT ?? 5672),
        username: process.env.RABBITMQ_USER!,
        password: process.env.RABBITMQ_PASSWORD!,
        vhost: '/',
    });
}

async function initializeQueue(channel: ConfirmChannel | Channel) {
    await channel.assertExchange(EXCHANGE, 'topic', {
        durable: true,
    });

    await channel.assertQueue(QUEUE, {
        durable: true,
    });

    await channel.bindQueue(QUEUE, EXCHANGE, ROUTING_KEY);
}

export async function createRabbitChannel(): Promise<{
    connection: ChannelModel;
    channel: ConfirmChannel;
}> {
    const connection = await getConnection();
    const channel = await connection.createConfirmChannel();
    await initializeQueue(channel);

    return { connection, channel };
}

export async function createRabbitConsumerChannel(): Promise<{
    connection: ChannelModel;
    channel: Channel;
}> {
    const connection = await getConnection();
    const channel = await connection.createChannel();
    await initializeQueue(channel);

    return { connection, channel };
}

export { QUEUE, EXCHANGE, ROUTING_KEY };
