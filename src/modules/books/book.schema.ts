import { z } from 'zod';

export const searchBooksSchema = z.object({
    search: z.string().trim().optional(),

    page: z.coerce.number().int().min(1).default(1),

    languages: z
        .string()
        .optional()
        .transform((value) =>
            value
                ? value
                      .split(',')
                      .map((language) => language.trim())
                      .filter(Boolean)
                : undefined,
        ),

    topic: z.string().trim().optional(),
});

export type SearchBooksInput = z.infer<typeof searchBooksSchema>;
