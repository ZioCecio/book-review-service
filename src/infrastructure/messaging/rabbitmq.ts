import amqp, {
    type ConfirmChannel,
    type ChannelModel,
    type Channel,
} from 'amqplib';

const EXCHANGE = 'book-review.events';
const QUEUE = 'review.created';
const ROUTING_KEY = 'review.created';

type RabbitPublisher = {
    connection: ChannelModel;
    channel: ConfirmChannel;
};

let publisher: RabbitPublisher | null = null;
let publisherPromise: Promise<RabbitPublisher> | null = null;

async function getConnection(): Promise<ChannelModel> {
    return amqp.connect({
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

/**
 * Returns an active publisher connection.
 * Creates a new one if the previous connection was closed.
 */
export async function getPublisherChannel(): Promise<RabbitPublisher> {
    if (publisher) {
        return publisher;
    }

    if (publisherPromise) {
        return publisherPromise;
    }

    publisherPromise = createRabbitChannel()
        .then(({ connection, channel }) => {
            const current = { connection, channel };

            connection.on('error', (error) => {
                console.error('RabbitMQ connection error:', error.message);
            });

            connection.on('close', () => {
                console.warn('RabbitMQ connection closed');

                if (publisher === current) {
                    publisher = null;
                }
            });

            channel.on('error', (error) => {
                console.error('RabbitMQ channel error:', error.message);
            });

            channel.on('close', () => {
                console.warn('RabbitMQ channel closed');

                if (publisher === current) {
                    publisher = null;
                }
            });

            publisher = current;

            console.log('RabbitMQ publisher connected');

            return current;
        })
        .finally(() => {
            publisherPromise = null;
        });

    return publisherPromise;
}

/**
 * Closes the publisher connection gracefully.
 */
export async function closePublisherConnection(): Promise<void> {
    const current = publisher;
    publisher = null;

    if (!current) {
        return;
    }

    await current.channel.close().catch(() => undefined);
    await current.connection.close().catch(() => undefined);
}

export async function invalidatePublisherChannel(
    channel: ConfirmChannel,
): Promise<void> {
    if (!publisher || publisher.channel !== channel) {
        return;
    }

    const current = publisher;

    // Clear the cached publisher before closing anything.
    publisher = null;

    await current.channel.close().catch(() => undefined);
    await current.connection.close().catch(() => undefined);
}

export { QUEUE, EXCHANGE, ROUTING_KEY };
