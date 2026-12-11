import amqp, {
    type ConfirmChannel,
    type ChannelModel,
    type Channel,
} from 'amqplib';

const EXCHANGE = 'book-review.events';
const QUEUE = 'review.created';
const ROUTING_KEY = 'review.created';

// Messages that can never be processed, or that exhausted their retries,
// are parked here for inspection.
const DEAD_LETTER_QUEUE = `${QUEUE}.dead`;

// Delay queues used to retry failed messages. A message waits in a queue
// for its TTL and is then dead-lettered back to the main queue. There is
// one queue per delay because RabbitMQ only expires messages at the head
// of a queue, so mixed delays in a single queue would block each other.
const RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000];

const RETRY_QUEUES = RETRY_DELAYS_MS.map((delayMs) => ({
    name: `${QUEUE}.retry.${delayMs}`,
    delayMs,
}));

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

    for (const retryQueue of RETRY_QUEUES) {
        await channel.assertQueue(retryQueue.name, {
            durable: true,
            arguments: {
                'x-message-ttl': retryQueue.delayMs,
                // Expired messages go back to the main queue through the
                // default exchange, which routes by queue name.
                'x-dead-letter-exchange': '',
                'x-dead-letter-routing-key': QUEUE,
            },
        });
    }

    await channel.assertQueue(DEAD_LETTER_QUEUE, {
        durable: true,
    });
}

/**
 * Opens a connection with a confirm channel and declares the topology.
 * If anything fails after the connection is open, the connection is
 * closed before the error is rethrown, so retries do not leak connections.
 */
async function openConfirmChannel(): Promise<{
    connection: ChannelModel;
    channel: ConfirmChannel;
}> {
    const connection = await getConnection();

    // Without a listener, an 'error' event emitted while the topology is
    // being declared would crash the process. Callers add their own
    // listeners once they receive the connection.
    const onSetupError = () => undefined;
    connection.on('error', onSetupError);

    try {
        const channel = await connection.createConfirmChannel();
        channel.on('error', onSetupError);

        await initializeQueue(channel);

        return { connection, channel };
    } catch (error) {
        await connection.close().catch(() => undefined);

        throw error;
    }
}

export async function createRabbitChannel(): Promise<{
    connection: ChannelModel;
    channel: ConfirmChannel;
}> {
    return openConfirmChannel();
}

/**
 * The consumer also uses a confirm channel: it republishes failed messages
 * to the retry and dead-letter queues and must know they were stored
 * before acknowledging the original.
 */
export async function createRabbitConsumerChannel(): Promise<{
    connection: ChannelModel;
    channel: ConfirmChannel;
}> {
    return openConfirmChannel();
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

/**
 * amqplib types publish-confirmation errors as `any`; make sure a promise
 * is always rejected with a real Error.
 */
export function toError(error: unknown): Error {
    return error instanceof Error ? error : new Error(String(error));
}

export { QUEUE, EXCHANGE, ROUTING_KEY, DEAD_LETTER_QUEUE, RETRY_QUEUES };
