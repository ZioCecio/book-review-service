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
    OpenLibraryInvalidResponseError,
    OpenLibraryUnavailableError,
} from '../../src/infrastructure/external/openlibrary/openlibrary.errors';
import { searchBooksService } from '../../src/modules/books/book.service';
import { createTestServer } from './test-server';

// The review routes import the repository, which would open a database
// pool; it is not used by these tests.
vi.mock('../../src/modules/reviews/review.repository', () => ({}));

vi.mock('../../src/modules/books/book.service', () => ({
    searchBooksService: vi.fn(),
}));

const searchBooksServiceMock = vi.mocked(searchBooksService);

const server = createTestServer();

const searchResult = {
    total: 1,
    page: 1,
    limit: 20,
    results: [
        {
            id: 'OL45804W',
            title: 'Dune',
            authors: ['Frank Herbert'],
            firstPublishYear: 1965,
            coverUrl: 'https://covers.openlibrary.org/b/id/123-M.jpg',
        },
    ],
};

beforeAll(() => server.start());
afterAll(() => server.stop());

beforeEach(() => {
    searchBooksServiceMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('GET /book/search', () => {
    it('returns 200 with the search results', async () => {
        searchBooksServiceMock.mockResolvedValue(searchResult);

        const response = await server.request('/book/search?q=dune');

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(searchResult);
    });

    it('passes the parsed query parameters to the service', async () => {
        searchBooksServiceMock.mockResolvedValue(searchResult);

        await server.request(
            '/book/search?q=%20dune%20&topic=science%20fiction&languages=ITA,fre&page=2&limit=5',
        );

        expect(searchBooksServiceMock).toHaveBeenCalledWith({
            q: 'dune',
            topic: 'science fiction',
            languages: ['ita', 'fre'],
            page: 2,
            limit: 5,
        });
    });

    it.each([
        ['no search term or topic', '/book/search'],
        ['only languages', '/book/search?languages=eng'],
        ['an invalid language code', '/book/search?q=dune&languages=italian'],
        ['a limit above 100', '/book/search?q=dune&limit=101'],
        ['a page below 1', '/book/search?q=dune&page=0'],
    ])('returns 400 for %s', async (_label, path) => {
        const response = await server.request(path);

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
            error: 'VALIDATION_ERROR',
            message: 'Invalid search parameters',
        });
        expect(searchBooksServiceMock).not.toHaveBeenCalled();
    });

    it('returns 503 when Open Library is unavailable', async () => {
        searchBooksServiceMock.mockRejectedValue(
            new OpenLibraryUnavailableError('timeout'),
        );

        const response = await server.request('/book/search?q=dune');

        expect(response.status).toBe(503);
        expect(await response.json()).toMatchObject({
            error: 'BOOK_SERVICE_UNAVAILABLE',
        });
    });

    it('returns 502 when Open Library returns an invalid response', async () => {
        searchBooksServiceMock.mockRejectedValue(
            new OpenLibraryInvalidResponseError('bad shape'),
        );

        const response = await server.request('/book/search?q=dune');

        expect(response.status).toBe(502);
        expect(await response.json()).toMatchObject({
            error: 'INVALID_BOOK_SERVICE_RESPONSE',
        });
    });

    it('returns 500 for an unexpected error', async () => {
        searchBooksServiceMock.mockRejectedValue(new Error('boom'));

        const response = await server.request('/book/search?q=dune');

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not search books',
        });
    });
});
