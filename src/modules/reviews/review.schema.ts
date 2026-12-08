import { z } from 'zod';

export const createReviewSchema = z.object({
    id: z.string().regex(/^[1-9]\d*$/, 'Invalid book id'),
    review: z
        .string()
        .trim()
        .min(1, 'Review cannot be empty')
        .max(5000, 'Review cannot exceed 5000 characters'),
    score: z.number().int().min(1).max(10),
});

export type CreateReviewInput = z.infer<typeof createReviewSchema>;
