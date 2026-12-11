import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import {
    createReview,
    deleteReview,
    getReviewById,
    updateReview,
} from '../../src/modules/reviews/review.repository';
import { createTestServer } from './test-server';

// The repository talks to the database; these tests cover what the HTTP
// layer does with its results.
vi.mock('../../src/modules/reviews/review.repository', () => ({
    createReview: vi.fn(),
    deleteReview: vi.fn(),
    getReviewById: vi.fn(),
    updateReview: vi.fn(),
}));

const createReviewMock = vi.mocked(createReview);
const deleteReviewMock = vi.mocked(deleteReview);
const getReviewByIdMock = vi.mocked(getReviewById);
const updateReviewMock = vi.mocked(updateReview);

const server = createTestServer();

const REVIEW_ID = '9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

type Review = NonNullable<Awaited<ReturnType<typeof getReviewById>>>;

function buildReview(overrides: Partial<Review> = {}): Review {
    return {
        id: REVIEW_ID,
        review: 'Great book',
        score: 8,
        status: 'READY',
        book: {
            id: '3f2b1c9e-8a4d-4e6f-9b1a-2c3d4e5f6a7b',
            externalId: 'OL45804W',
            title: 'Dune',
            authors: ['/authors/OL79034A'],
            coverId: 123,
            coverUrl: 'https://covers.openlibrary.org/b/id/123-M.jpg',
            metadata: { title: 'Dune' },
        },
        error: null,
        createdAt: new Date('2026-12-10T10:00:00.000Z'),
        updatedAt: new Date('2026-12-10T10:05:00.000Z'),
        ...overrides,
    };
}

/** What the review looks like once serialised as JSON. */
function asJson(review: Review): unknown {
    return JSON.parse(JSON.stringify(review));
}

beforeAll(() => server.start());
afterAll(() => server.stop());

beforeEach(() => {
    createReviewMock.mockReset();
    deleteReviewMock.mockReset();
    getReviewByIdMock.mockReset();
    updateReviewMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('GET /review/:id', () => {
    it('returns 200 with the review once it is ready', async () => {
        const review = buildReview();
        getReviewByIdMock.mockResolvedValue(review);

        const response = await server.request(`/review/${REVIEW_ID}`);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(asJson(review));
        expect(getReviewByIdMock).toHaveBeenCalledWith(REVIEW_ID);
    });

    it.each(['PENDING', 'PROCESSING'])(
        'returns 202 while the review is %s',
        async (status) => {
            const review = buildReview({ status, book: null });
            getReviewByIdMock.mockResolvedValue(review);

            const response = await server.request(`/review/${REVIEW_ID}`);

            expect(response.status).toBe(202);
            expect(await response.json()).toEqual(asJson(review));
        },
    );

    it('returns 200 with the error details for a failed review', async () => {
        const review = buildReview({
            status: 'FAILED',
            book: null,
            error: { code: 'BOOK_NOT_FOUND', message: 'Book was not found' },
        });
        getReviewByIdMock.mockResolvedValue(review);

        const response = await server.request(`/review/${REVIEW_ID}`);

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            status: 'FAILED',
            error: { code: 'BOOK_NOT_FOUND' },
        });
    });

    it('returns 404 when the review does not exist', async () => {
        getReviewByIdMock.mockResolvedValue(null);

        const response = await server.request(`/review/${REVIEW_ID}`);

        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({
            error: 'REVIEW_NOT_FOUND',
            message: 'Review not found',
        });
    });

    it('returns 400 for an id that is not a uuid', async () => {
        const response = await server.request('/review/not-a-uuid');

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
            error: 'VALIDATION_ERROR',
            message: 'Invalid review id',
        });
        expect(getReviewByIdMock).not.toHaveBeenCalled();
    });

    it('returns 500 when the repository fails', async () => {
        getReviewByIdMock.mockRejectedValue(new Error('database down'));

        const response = await server.request(`/review/${REVIEW_ID}`);

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not retrieve review',
        });
    });
});

describe('POST /review', () => {
    const body = { id: 'OL45804W', review: 'Great book', score: 8 };

    it('returns 202 with the new review id and its location', async () => {
        createReviewMock.mockResolvedValue({
            id: REVIEW_ID,
            status: 'PENDING',
        });

        const response = await server.send('POST', '/review', {
            ...body,
            review: '  Great book  ',
        });

        expect(response.status).toBe(202);
        expect(response.headers.get('location')).toBe(`/review/${REVIEW_ID}`);
        expect(await response.json()).toEqual({
            id: REVIEW_ID,
            status: 'PENDING',
        });
        expect(createReviewMock).toHaveBeenCalledWith(body);
    });

    it('returns 400 with details for an invalid body', async () => {
        const response = await server.send('POST', '/review', {
            id: 'nope',
            score: 99,
        });
        const json = (await response.json()) as {
            details: { properties: Record<string, unknown> };
        };

        expect(response.status).toBe(400);
        expect(json).toMatchObject({
            error: 'VALIDATION_ERROR',
            message: 'Invalid request body',
        });
        expect(Object.keys(json.details.properties).sort()).toEqual([
            'id',
            'review',
            'score',
        ]);
        expect(createReviewMock).not.toHaveBeenCalled();
    });

    it('returns 400 when the body is missing', async () => {
        const response = await server.request('/review', { method: 'POST' });

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
            error: 'VALIDATION_ERROR',
        });
    });

    it('returns 400 as JSON for malformed JSON', async () => {
        const response = await server.send('POST', '/review', '{not json');

        expect(response.status).toBe(400);
        expect(response.headers.get('content-type')).toContain(
            'application/json',
        );
        expect(await response.json()).toEqual({
            error: 'INVALID_JSON',
            message: 'Request body is not valid JSON',
        });
    });

    it('returns 413 as JSON for an oversized body', async () => {
        const response = await server.send('POST', '/review', {
            ...body,
            review: 'a'.repeat(200_000),
        });

        expect(response.status).toBe(413);
        expect(await response.json()).toEqual({
            error: 'PAYLOAD_TOO_LARGE',
            message: 'Request body is too large',
        });
    });

    it('returns 500 when the repository fails', async () => {
        createReviewMock.mockRejectedValue(new Error('database down'));

        const response = await server.send('POST', '/review', body);

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not create review',
        });
    });
});

describe('PUT /review/:id', () => {
    it('returns 200 with the same representation as GET', async () => {
        const review = buildReview({ score: 3 });
        updateReviewMock.mockResolvedValue(review);

        const response = await server.send('PUT', `/review/${REVIEW_ID}`, {
            score: 3,
        });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(asJson(review));
        expect(updateReviewMock).toHaveBeenCalledWith(REVIEW_ID, { score: 3 });
    });

    it('returns 404 when the review does not exist', async () => {
        updateReviewMock.mockResolvedValue(null);

        const response = await server.send('PUT', `/review/${REVIEW_ID}`, {
            review: 'Changed my mind',
        });

        expect(response.status).toBe(404);
        expect(await response.json()).toMatchObject({
            error: 'REVIEW_NOT_FOUND',
        });
    });

    it('returns 400 for an id that is not a uuid', async () => {
        const response = await server.send('PUT', '/review/123', {
            score: 3,
        });

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
            message: 'Invalid review id',
        });
        expect(updateReviewMock).not.toHaveBeenCalled();
    });

    it.each([
        ['an empty body', {}],
        ['an out-of-range score', { score: 11 }],
        ['an empty review', { review: '  ' }],
    ])('returns 400 for %s', async (_label, body) => {
        const response = await server.send('PUT', `/review/${REVIEW_ID}`, body);

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
            error: 'VALIDATION_ERROR',
            message: 'Invalid request body',
        });
        expect(updateReviewMock).not.toHaveBeenCalled();
    });

    it('returns 500 when the repository fails', async () => {
        updateReviewMock.mockRejectedValue(new Error('database down'));

        const response = await server.send('PUT', `/review/${REVIEW_ID}`, {
            score: 3,
        });

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not update review',
        });
    });
});

describe('DELETE /review/:id', () => {
    it('returns 204 with no body when the review was deleted', async () => {
        deleteReviewMock.mockResolvedValue(true);

        const response = await server.request(`/review/${REVIEW_ID}`, {
            method: 'DELETE',
        });

        expect(response.status).toBe(204);
        expect(await response.text()).toBe('');
        expect(deleteReviewMock).toHaveBeenCalledWith(REVIEW_ID);
    });

    it('returns 404 when the review does not exist', async () => {
        deleteReviewMock.mockResolvedValue(false);

        const response = await server.request(`/review/${REVIEW_ID}`, {
            method: 'DELETE',
        });

        expect(response.status).toBe(404);
        expect(await response.json()).toMatchObject({
            error: 'REVIEW_NOT_FOUND',
        });
    });

    it('returns 400 for an id that is not a uuid', async () => {
        const response = await server.request('/review/123', {
            method: 'DELETE',
        });

        expect(response.status).toBe(400);
        expect(deleteReviewMock).not.toHaveBeenCalled();
    });

    it('returns 500 when the repository fails', async () => {
        deleteReviewMock.mockRejectedValue(new Error('database down'));

        const response = await server.request(`/review/${REVIEW_ID}`, {
            method: 'DELETE',
        });

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not delete review',
        });
    });
});

describe('unknown routes', () => {
    it.each([
        ['GET', '/nope'],
        ['GET', '/review'],
        ['GET', '/reviews'],
        ['GET', '/books?search=dune'],
        ['PATCH', `/review/${REVIEW_ID}`],
    ])('returns 404 as JSON for %s %s', async (method, path) => {
        const response = await server.request(path, { method });

        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({
            error: 'NOT_FOUND',
            message: 'Route not found',
        });
    });
});
