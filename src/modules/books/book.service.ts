import {
    getCoverUrl,
    searchBooks,
} from '../../infrastructure/external/openlibrary/openlibrary.client';
import type { SearchBooksInput } from './book.schema';

export async function searchBooksService(input: SearchBooksInput) {
    const result = await searchBooks(input);

    return {
        total: result.total,
        page: result.page,
        limit: result.limit,

        results: result.results.map((book) => ({
            id: book.key.split('/').pop()!,
            title: book.title,
            authors: book.author_name ?? [],
            firstPublishYear: book.first_publish_year ?? null,
            coverUrl: getCoverUrl(book.cover_i, 'M'),
        })),
    };
}
