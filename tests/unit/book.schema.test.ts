import { describe, expect, it } from 'vitest';

import { searchBooksSchema } from '../../src/modules/books/book.schema';

describe('searchBooksSchema', () => {
    it('applies the default page and limit', () => {
        expect(searchBooksSchema.parse({ search: 'dune' })).toEqual({
            search: 'dune',
            page: 1,
            limit: 20,
        });
    });

    it('coerces page and limit from query strings', () => {
        const result = searchBooksSchema.parse({
            search: 'dune',
            page: '3',
            limit: '50',
        });

        expect(result.page).toBe(3);
        expect(result.limit).toBe(50);
    });

    it('requires a search term or a topic', () => {
        const result = searchBooksSchema.safeParse({ languages: 'eng' });

        expect(result.success).toBe(false);
        expect(result.error?.issues[0]?.message).toBe(
            'Provide at least one of "search" or "topic"',
        );
    });

    it('accepts a topic without a search term', () => {
        expect(searchBooksSchema.safeParse({ topic: 'cooking' }).success).toBe(
            true,
        );
    });

    it('rejects a whitespace-only search term', () => {
        expect(searchBooksSchema.safeParse({ search: '   ' }).success).toBe(
            false,
        );
    });

    it('splits, trims and lowercases languages', () => {
        const result = searchBooksSchema.parse({
            search: 'dune',
            languages: ' ITA, fre ,,eng',
        });

        expect(result.languages).toEqual(['ita', 'fre', 'eng']);
    });

    it('leaves languages undefined when not provided', () => {
        expect(
            searchBooksSchema.parse({ search: 'dune' }).languages,
        ).toBeUndefined();
    });

    it.each(['italian', 'en', 'e1g'])(
        'rejects the language code %j',
        (languages) => {
            expect(
                searchBooksSchema.safeParse({ search: 'dune', languages })
                    .success,
            ).toBe(false);
        },
    );

    it.each([
        ['page', '0'],
        ['page', '1.5'],
        ['page', 'abc'],
        ['limit', '0'],
        ['limit', '101'],
    ])('rejects %s=%s', (field, value) => {
        expect(
            searchBooksSchema.safeParse({ search: 'dune', [field]: value })
                .success,
        ).toBe(false);
    });

    it('accepts the limit boundaries 1 and 100', () => {
        expect(
            searchBooksSchema.safeParse({ search: 'dune', limit: '1' }).success,
        ).toBe(true);
        expect(
            searchBooksSchema.safeParse({ search: 'dune', limit: '100' })
                .success,
        ).toBe(true);
    });
});
