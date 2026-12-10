import type { Request, Response } from 'express';
import {
    createReviewSchema,
    updateReviewSchema,
} from '../../modules/reviews/review.schema';
import z from 'zod';
import {
    createReview,
    deleteReview,
    getReviewById,
    updateReview,
} from '../../modules/reviews/review.repository';

export async function getReviewByIdController(req: Request, res: Response) {
    try {
        const id =
            typeof req.params.id === 'object'
                ? (req.params.id[0] ?? '')
                : req.params.id;

        const review = await getReviewById(id);
        if (!review) {
            return res.status(404).json({
                message: 'Review not found',
            });
        }

        if (review.status === 'PENDING' || review.status === 'PROCESSING') {
            return res.status(202).json(review);
        }

        return res.status(200).json(review);
    } catch (error) {
        return res.status(500).json({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not create review',
        });
    }
}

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

export async function updateReviewController(req: Request, res: Response) {
    const result = updateReviewSchema.safeParse(req.body);

    if (!result.success) {
        return res.status(400).json({
            error: 'VALIDATION_ERROR',
            message: 'Invalid request body',
            details: z.treeifyError(result.error),
        });
    }

    try {
        const id =
            typeof req.params.id === 'object'
                ? (req.params.id[0] ?? '')
                : req.params.id;

        const review = await updateReview(id, result.data);
        if (!review) {
            return res.status(404).json({
                message: 'Review not found',
            });
        }

        return res.status(200).json(review);
    } catch (error) {
        console.error('Failed to create review:', error);
        return res.status(500).json({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not update review',
        });
    }
}

export async function deleteReviewController(req: Request, res: Response) {
    const id =
        typeof req.params.id === 'object'
            ? (req.params.id[0] ?? '')
            : req.params.id;

    try {
        const deleted = await deleteReview(id);

        if (!deleted) {
            return res.status(404).json({
                message: 'Review not found',
            });
        }

        return res.status(204).send();
    } catch (error) {
        console.error('Failed to delete review:', error);
        return res.status(500).json({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not update review',
        });
    }
}
