import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
    DEAD_LETTER_QUEUE,
    RETRY_QUEUES,
} from '../../src/infrastructure/messaging/rabbitmq';
import { handleMessage } from '../../src/modules/reviews/review.consumer';
import {
    markReviewAsFailed,
    processReviewCreatedEvent,
} from '../../src/modules/reviews/review.processor';

// The processor talks to the database and Open Library; the consumer
// tests only care about how its outcome is turned into queue operations.
vi.mock('../../src/modules/reviews/review.processor', () => ({
    processReviewCreatedEvent: vi.fn(),
    markReviewAsFailed: vi.fn(),
}));

const processMock = vi.mocked(processReviewCreatedEvent);
const markFailedMock = vi.mocked(markReviewAsFailed);

const event = {
    eventId: '3f2b1c9e-8a4d-4e6f-9b1a-2c3d4e5f6a7b',
    reviewId: '9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    bookExternalId: 'OL45804W',
    createdAt: '2026-12-10T10:00:00.000Z',
};

type ConfirmCallback = (error: Error | null) => void;

function createChannel(options: { confirmError?: Error } = {}) {
    const channel = {
        ack: vi.fn(),
        nack: vi.fn(),
        sendToQueue: vi.fn(
            (
                _queue: string,
                _content: Buffer,
                _options: unknown,
                callback: ConfirmCallback,
            ) => {
                callback(options.confirmError ?? null);
                return true;
            },
        ),
    };

    return { channel, asChannel: channel as unknown as ConfirmChannel };
}

function createMessage(
    content: string,
    headers?: Record<string, unknown>,
): ConsumeMessage {
    return {
        content: Buffer.from(content),
        fields: {},
        properties: {
            headers,
            messageId: event.eventId,
            contentType: 'application/json',
            type: 'review.created',
        },
    } as unknown as ConsumeMessage;
}

/** Returns the queue and headers of the single forwarded message. */
function forwarded(channel: ReturnType<typeof createChannel>['channel']) {
    expect(channel.sendToQueue).toHaveBeenCalledTimes(1);

    const [queue, content, options] = channel.sendToQueue.mock.calls[0]!;

    return {
        queue,
        content: content.toString(),
        options: options as {
            persistent: boolean;
            messageId: string;
            headers: Record<string, unknown>;
        },
    };
}

beforeEach(() => {
    processMock.mockReset();
    markFailedMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('handleMessage', () => {
    it('acknowledges the message after successful processing', async () => {
        const { channel, asChannel } = createChannel();
        const message = createMessage(JSON.stringify(event));
        processMock.mockResolvedValue();

        await handleMessage(asChannel, message);

        expect(processMock).toHaveBeenCalledWith(event);
        expect(channel.ack).toHaveBeenCalledWith(message);
        expect(channel.sendToQueue).not.toHaveBeenCalled();
        expect(channel.nack).not.toHaveBeenCalled();
    });

    it.each([
        ['invalid JSON', '{not json'],
        ['a wrong shape', JSON.stringify({ ...event, reviewId: 'nope' })],
    ])('dead-letters a message with %s', async (_label, content) => {
        const { channel, asChannel } = createChannel();
        const message = createMessage(content);

        await handleMessage(asChannel, message);

        const sent = forwarded(channel);

        expect(sent.queue).toBe(DEAD_LETTER_QUEUE);
        expect(sent.content).toBe(content);
        expect(sent.options.headers['x-failure-reason']).toBe(
            'MALFORMED_MESSAGE',
        );
        expect(processMock).not.toHaveBeenCalled();
        expect(channel.ack).toHaveBeenCalledWith(message);
    });

    it('sends a first failure to the shortest delay queue', async () => {
        const { channel, asChannel } = createChannel();
        const message = createMessage(JSON.stringify(event));
        processMock.mockRejectedValue(new Error('database down'));

        await handleMessage(asChannel, message);

        const sent = forwarded(channel);

        expect(sent.queue).toBe(RETRY_QUEUES[0]!.name);
        expect(sent.options.headers['x-retry-count']).toBe(1);
        expect(sent.options.persistent).toBe(true);
        expect(sent.options.messageId).toBe(event.eventId);
        expect(sent.content).toBe(JSON.stringify(event));
        expect(channel.ack).toHaveBeenCalledWith(message);
        expect(markFailedMock).not.toHaveBeenCalled();
    });

    it.each(RETRY_QUEUES.map((queue, index) => [index, queue.name] as const))(
        'sends a message retried %i time(s) to %s',
        async (retryCount, queueName) => {
            const { channel, asChannel } = createChannel();
            const message = createMessage(JSON.stringify(event), {
                'x-retry-count': retryCount,
                'x-custom': 'kept',
            });
            processMock.mockRejectedValue(new Error('timeout'));

            await handleMessage(asChannel, message);

            const sent = forwarded(channel);

            expect(sent.queue).toBe(queueName);
            expect(sent.options.headers).toEqual({
                'x-retry-count': retryCount + 1,
                'x-custom': 'kept',
            });
        },
    );

    it('treats an invalid retry count header as zero', async () => {
        const { channel, asChannel } = createChannel();
        const message = createMessage(JSON.stringify(event), {
            'x-retry-count': 'many',
        });
        processMock.mockRejectedValue(new Error('timeout'));

        await handleMessage(asChannel, message);

        expect(forwarded(channel).queue).toBe(RETRY_QUEUES[0]!.name);
    });

    it('marks the review as failed and dead-letters it once retries are exhausted', async () => {
        const { channel, asChannel } = createChannel();
        const message = createMessage(JSON.stringify(event), {
            'x-retry-count': RETRY_QUEUES.length,
        });
        processMock.mockRejectedValue(new Error('still failing'));
        markFailedMock.mockResolvedValue();

        await handleMessage(asChannel, message);

        expect(markFailedMock).toHaveBeenCalledWith(
            event,
            'PROCESSING_FAILED',
            'still failing',
        );

        const sent = forwarded(channel);

        expect(sent.queue).toBe(DEAD_LETTER_QUEUE);
        expect(sent.options.headers['x-failure-reason']).toBe(
            'RETRIES_EXHAUSTED',
        );
        expect(sent.options.headers['x-failure-message']).toBe('still failing');
        expect(channel.ack).toHaveBeenCalledWith(message);
    });

    it('keeps retrying at the longest delay when the review cannot be marked as failed', async () => {
        const { channel, asChannel } = createChannel();
        const message = createMessage(JSON.stringify(event), {
            'x-retry-count': RETRY_QUEUES.length,
        });
        processMock.mockRejectedValue(new Error('database down'));
        markFailedMock.mockRejectedValue(new Error('database down'));

        await handleMessage(asChannel, message);

        const sent = forwarded(channel);

        expect(sent.queue).toBe(RETRY_QUEUES.at(-1)!.name);
        expect(sent.options.headers['x-retry-count']).toBe(RETRY_QUEUES.length);
        expect(channel.ack).toHaveBeenCalledWith(message);
    });

    it('requeues the original when it cannot be moved to another queue', async () => {
        vi.useFakeTimers();

        try {
            const { channel, asChannel } = createChannel({
                confirmError: new Error('channel closed'),
            });
            const message = createMessage(JSON.stringify(event));
            processMock.mockRejectedValue(new Error('timeout'));

            const handling = handleMessage(asChannel, message);
            await vi.runAllTimersAsync();
            await handling;

            expect(channel.ack).not.toHaveBeenCalled();
            expect(channel.nack).toHaveBeenCalledWith(message, false, true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not throw when acknowledging on a closed channel', async () => {
        const { channel, asChannel } = createChannel();
        const message = createMessage(JSON.stringify(event));
        processMock.mockResolvedValue();
        channel.ack.mockImplementation(() => {
            throw new Error('Channel closed');
        });

        await expect(
            handleMessage(asChannel, message),
        ).resolves.toBeUndefined();
    });
});
