import { z } from 'zod';

// Open Library identifies languages with three-letter ISO 639-2 codes,
// e.g. "eng", "ita", "fre".
const languageCodeSchema = z
    .string()
    .regex(/^[a-z]{3}$/, 'Languages must be three-letter codes, e.g. "eng"');

export const searchBooksSchema = z
    .object({
        // Keywords to search for, as in GET /book/search?q=dune
        q: z.string().trim().min(1).max(200).optional(),

        topic: z.string().trim().min(1).max(100).optional(),

        // Comma-separated list, e.g. "eng,ita". A book matches when it
        // is available in at least one of the languages.
        languages: z
            .string()
            .optional()
            .transform((value) =>
                value
                    ? value
                          .split(',')
                          .map((language) => language.trim().toLowerCase())
                          .filter(Boolean)
                    : undefined,
            )
            .pipe(z.array(languageCodeSchema).max(10).optional()),

        page: z.coerce.number().int().min(1).default(1),

        limit: z.coerce.number().int().min(1).max(100).default(20),
    })
    .refine((data) => data.q !== undefined || data.topic !== undefined, {
        message: 'Provide at least one of "q" or "topic"',
    });

export type SearchBooksInput = z.infer<typeof searchBooksSchema>;
