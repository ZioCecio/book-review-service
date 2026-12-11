import { describe, expect, it, vi } from 'vitest';

import { searchBooks } from '../../src/infrastructure/external/openlibrary/openlibrary.client';
import { searchBooksService } from '../../src/modules/books/book.service';

vi.mock(
    '../../src/infrastructure/external/openlibrary/openlibrary.client',
    async (importOriginal) => ({
        ...(await importOriginal<
            typeof import('../../src/infrastructure/external/openlibrary/openlibrary.client')
        >()),
        searchBooks: vi.fn(),
    }),
);

describe('searchBooksService', () => {
    it('maps Open Library documents to the API representation', async () => {
        vi.mocked(searchBooks).mockResolvedValue({
            total: 2,
            page: 1,
            limit: 20,
            results: [
                {
                    key: '/works/OL45804W',
                    title: 'Dune',
                    author_name: ['Frank Herbert'],
                    first_publish_year: 1965,
                    cover_i: 123,
                },
                { key: '/works/OL2W', title: 'Untitled' },
            ],
        });

        const result = await searchBooksService({
            q: 'dune',
            topic: 'science fiction',
            page: 1,
            limit: 20,
        });

        expect(searchBooks).toHaveBeenCalledWith({
            search: 'dune',
            topic: 'science fiction',
            page: 1,
            limit: 20,
        });

        expect(result).toEqual({
            total: 2,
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
                {
                    id: 'OL2W',
                    title: 'Untitled',
                    authors: [],
                    firstPublishYear: null,
                    coverUrl: null,
                },
            ],
        });
    });
});
