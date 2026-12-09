import { z } from 'zod';

export const reviewCreatedEventSchema = z.object({
    eventId: z.uuid(),
    reviewId: z.uuid(),
    bookExternalId: z.string().regex(/^OL\d+W$/),
    createdAt: z.iso.datetime(),
});

export type ReviewCreatedEvent = z.infer<typeof reviewCreatedEventSchema>;
