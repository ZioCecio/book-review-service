import type { Request, Response } from 'express';
import { createReviewSchema } from '../../modules/reviews/review.schema';
import z from 'zod';
import { createReview } from '../../modules/reviews/review.repository';

export async function createReviewController(req: Request, res: Response) {
    const result = createReviewSchema.safeParse(req.body);

    if (!result.success) {
        return res.status(400).json({
            error: 'VALIDATION_ERROR',
            message: 'Invalid request body',
            details: z.treeifyError(result.error),
        });
    }

    try {
        const review = await createReview(result.data);

        return res.status(202).location(`/reviews/${review.id}`).json(review);
    } catch (error) {
        console.error('Failed to create review:', error);
        return res.status(500).json({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not create review',
        });
    }
}
