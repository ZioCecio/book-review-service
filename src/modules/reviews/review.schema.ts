import { z } from 'zod';

export const reviewIdSchema = z.uuid('Invalid review id');

export const createReviewSchema = z.object({
    id: z.string().regex(/^OL\d+W$/, 'Invalid book id'),
    review: z
        .string()
        .trim()
        .min(1, 'Review cannot be empty')
        .max(5000, 'Review cannot exceed 5000 characters'),
    score: z.number().int().min(1).max(10),
});

export type CreateReviewInput = z.infer<typeof createReviewSchema>;

export const updateReviewSchema = z
    .object({
        score: z.number().int().min(1).max(10).optional(),
        review: z.string().trim().min(1).max(5000).optional(),
    })
    .refine((data) => data.score !== undefined || data.review !== undefined, {
        message: 'At least one field must be provided',
    });

export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;
