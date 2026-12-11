import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
    getCoverUrl,
    getWorkById,
    searchBooks,
} from '../../src/infrastructure/external/openlibrary/openlibrary.client';
import {
    OpenLibraryInvalidResponseError,
    OpenLibraryNotFoundError,
    OpenLibraryUnavailableError,
} from '../../src/infrastructure/external/openlibrary/openlibrary.errors';

const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

/** The URL passed to the given fetch call (the first one by default). */
function requestedUrl(call = 0): URL {
    const input = fetchMock.mock.calls[call]?.[0];

    if (input === undefined) {
        throw new Error(`fetch was not called ${call + 1} time(s)`);
    }

    return new URL(input instanceof Request ? input.url : input);
}

beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
});

describe('getCoverUrl', () => {
    it('builds a cover url with the default size', () => {
        expect(getCoverUrl(123)).toBe(
            'https://covers.openlibrary.org/b/id/123-M.jpg',
        );
    });

    it('uses the requested size', () => {
        expect(getCoverUrl(123, 'L')).toBe(
            'https://covers.openlibrary.org/b/id/123-L.jpg',
        );
    });

    it('returns null without a cover id', () => {
        expect(getCoverUrl(undefined)).toBeNull();
    });
});

describe('searchBooks', () => {
    const searchResponse = {
        numFound: 2,
        start: 0,
        docs: [
            { key: '/works/OL1W', title: 'Dune', author_name: ['Herbert'] },
            { key: '/works/OL2W', title: 'Dune Messiah' },
        ],
    };

    it('sends the search term, topic, languages and paging', async () => {
        fetchMock.mockResolvedValue(jsonResponse(searchResponse));

        await searchBooks({
            search: ' dune ',
            topic: 'science fiction',
            languages: ['ita', 'fre'],
            page: 2,
            limit: 5,
        });

        const url = requestedUrl();

        expect(url.origin + url.pathname).toBe(
            'https://openlibrary.org/search.json',
        );
        expect(url.searchParams.get('q')).toBe('dune');
        expect(url.searchParams.get('subject')).toBe('science fiction');
        expect(url.searchParams.getAll('language')).toEqual(['ita', 'fre']);
        expect(url.searchParams.get('page')).toBe('2');
        expect(url.searchParams.get('limit')).toBe('5');
    });

    it('omits filters that were not provided and defaults paging', async () => {
        fetchMock.mockResolvedValue(jsonResponse(searchResponse));

        await searchBooks({ topic: 'cooking' });

        const url = requestedUrl();

        expect(url.searchParams.has('q')).toBe(false);
        expect(url.searchParams.has('language')).toBe(false);
        expect(url.searchParams.get('subject')).toBe('cooking');
        expect(url.searchParams.get('page')).toBe('1');
        expect(url.searchParams.get('limit')).toBe('20');
    });

    it('returns the total, paging and documents', async () => {
        fetchMock.mockResolvedValue(jsonResponse(searchResponse));

        const result = await searchBooks({ search: 'dune', page: 1, limit: 2 });

        expect(result).toEqual({
            total: 2,
            page: 1,
            limit: 2,
            results: searchResponse.docs,
        });
    });

    it('rejects a request with neither search nor topic', async () => {
        await expect(searchBooks({})).rejects.toThrow(
            'A search term or a topic is required',
        );
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('maps a network error to OpenLibraryUnavailableError', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));

        await expect(searchBooks({ search: 'dune' })).rejects.toBeInstanceOf(
            OpenLibraryUnavailableError,
        );
    });

    it('maps an HTTP error to OpenLibraryUnavailableError', async () => {
        fetchMock.mockResolvedValue(jsonResponse({}, 503));

        await expect(searchBooks({ search: 'dune' })).rejects.toBeInstanceOf(
            OpenLibraryUnavailableError,
        );
    });

    it('maps invalid JSON to OpenLibraryInvalidResponseError', async () => {
        fetchMock.mockResolvedValue(new Response('<html>', { status: 200 }));

        await expect(searchBooks({ search: 'dune' })).rejects.toBeInstanceOf(
            OpenLibraryInvalidResponseError,
        );
    });

    it('maps an unexpected shape to OpenLibraryInvalidResponseError', async () => {
        fetchMock.mockResolvedValue(jsonResponse({ docs: 'nope' }));

        await expect(searchBooks({ search: 'dune' })).rejects.toBeInstanceOf(
            OpenLibraryInvalidResponseError,
        );
    });
});

describe('getWorkById', () => {
    it('requests the work and returns the parsed data', async () => {
        const work = {
            key: '/works/OL45804W',
            title: 'Dune',
            covers: [11, 22],
            authors: [{ author: { key: '/authors/OL1A' } }],
            extra: 'kept',
        };
        fetchMock.mockResolvedValue(jsonResponse(work));

        const result = await getWorkById('OL45804W');

        expect(requestedUrl().href).toBe(
            'https://openlibrary.org/works/OL45804W.json',
        );
        expect(result).toEqual(work);
    });

    it('follows the redirect of a merged work', async () => {
        const work = { key: '/works/OL893414W', title: 'Dune' };
        fetchMock
            .mockResolvedValueOnce(
                jsonResponse({
                    key: '/works/OL893415W',
                    type: { key: '/type/redirect' },
                    location: '/works/OL893414W',
                }),
            )
            .mockResolvedValueOnce(jsonResponse(work));

        const result = await getWorkById('OL893415W');

        expect(result).toEqual(work);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(requestedUrl(1).href).toBe(
            'https://openlibrary.org/works/OL893414W.json',
        );
    });

    it('stops following redirects that never resolve', async () => {
        let next = 1;
        fetchMock.mockImplementation(() =>
            Promise.resolve(
                jsonResponse({
                    type: { key: '/type/redirect' },
                    location: `/works/OL${++next}W`,
                }),
            ),
        );

        await expect(getWorkById('OL1W')).rejects.toBeInstanceOf(
            OpenLibraryInvalidResponseError,
        );
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it.each(['/authors/OL1A', '/works/OL1W', 'https://example.com/works/OL2W'])(
        'rejects the redirect location %j',
        async (location) => {
            fetchMock.mockResolvedValue(
                jsonResponse({ type: { key: '/type/redirect' }, location }),
            );

            await expect(getWorkById('OL1W')).rejects.toBeInstanceOf(
                OpenLibraryInvalidResponseError,
            );
            expect(fetchMock).toHaveBeenCalledTimes(1);
        },
    );

    it('maps a deleted work to OpenLibraryNotFoundError', async () => {
        fetchMock.mockResolvedValue(
            jsonResponse({
                key: '/works/OL1W',
                type: { key: '/type/delete' },
            }),
        );

        await expect(getWorkById('OL1W')).rejects.toBeInstanceOf(
            OpenLibraryNotFoundError,
        );
    });

    it('maps a 404 to OpenLibraryNotFoundError', async () => {
        fetchMock.mockResolvedValue(jsonResponse({}, 404));

        await expect(getWorkById('OL1W')).rejects.toBeInstanceOf(
            OpenLibraryNotFoundError,
        );
    });

    it('maps another HTTP error to OpenLibraryUnavailableError', async () => {
        fetchMock.mockResolvedValue(jsonResponse({}, 500));

        await expect(getWorkById('OL1W')).rejects.toBeInstanceOf(
            OpenLibraryUnavailableError,
        );
    });

    it('maps invalid JSON to OpenLibraryInvalidResponseError', async () => {
        fetchMock.mockResolvedValue(new Response('<html>', { status: 200 }));

        await expect(getWorkById('OL1W')).rejects.toBeInstanceOf(
            OpenLibraryInvalidResponseError,
        );
    });

    it('maps an unexpected shape to OpenLibraryInvalidResponseError', async () => {
        fetchMock.mockResolvedValue(jsonResponse({ covers: [1] }));

        await expect(getWorkById('OL1W')).rejects.toBeInstanceOf(
            OpenLibraryInvalidResponseError,
        );
    });

    it('lets a network error propagate so the event is retried', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));

        await expect(getWorkById('OL1W')).rejects.toThrow('fetch failed');
    });
});
