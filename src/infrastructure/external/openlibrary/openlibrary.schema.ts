import { z } from 'zod';

export const openLibrarySearchResultSchema = z.object({
    key: z.string(),
    title: z.string(),
    author_name: z.array(z.string()).optional(),
    first_publish_year: z.number().optional(),
    cover_i: z.number().optional(),
    edition_count: z.number().optional(),
});

export const openLibrarySearchResponseSchema = z.object({
    numFound: z.number(),
    start: z.number(),
    docs: z.array(openLibrarySearchResultSchema),
});

export type OpenLibrarySearchResult = z.infer<
    typeof openLibrarySearchResultSchema
>;

export const openLibraryWorkSchema = z
    .object({
        key: z.string().optional(),
        title: z.string(),
        description: z
            .union([
                z.string(),
                z
                    .object({
                        value: z.string(),
                    })
                    .loose(),
            ])
            .optional(),
        covers: z.array(z.number()).optional(),

        authors: z
            .array(
                z
                    .object({
                        author: z
                            .object({
                                key: z.string(),
                            })
                            .loose(),
                    })
                    .loose(),
            )
            .optional(),
    })
    .loose();

export type OpenLibraryWork = z.infer<typeof openLibraryWorkSchema>;

// Returned instead of a work when it was merged into another one, e.g.
// { "type": { "key": "/type/redirect" }, "location": "/works/OL893414W" }
export const openLibraryRedirectSchema = z.object({
    type: z.object({ key: z.literal('/type/redirect') }),
    location: z.string(),
});

// Returned instead of a work when it was deleted.
export const openLibraryDeletedSchema = z.object({
    type: z.object({ key: z.literal('/type/delete') }),
});
