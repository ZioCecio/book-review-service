import { z } from 'zod';

export const reviewCreatedEventSchema = z.object({
    eventId: z.uuid(),
    reviewId: z.uuid(),
    bookExternalId: z.number().int().positive(),
    createdAt: z.iso.datetime(),
});

export type ReviewCreatedEvent = z.infer<typeof reviewCreatedEventSchema>;
