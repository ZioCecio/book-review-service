import type { Request, Response } from 'express';
import {
    createReviewSchema,
    reviewIdSchema,
    updateReviewSchema,
} from '../../modules/reviews/review.schema';
import z from 'zod';
import {
    createReview,
    deleteReview,
    getReviewById,
    updateReview,
} from '../../modules/reviews/review.repository';

/**
 * Reads and validates the :id route parameter.
 * Sends a 400 response and returns null when it is not a valid id.
 */
function parseReviewId(req: Request, res: Response): string | null {
    const result = reviewIdSchema.safeParse(req.params.id);

    if (!result.success) {
        res.status(400).json({
            error: 'VALIDATION_ERROR',
            message: 'Invalid review id',
            details: z.treeifyError(result.error),
        });

        return null;
    }

    return result.data;
}

function sendReviewNotFound(res: Response) {
    return res.status(404).json({
        error: 'REVIEW_NOT_FOUND',
        message: 'Review not found',
    });
}

export async function getReviewByIdController(req: Request, res: Response) {
    const id = parseReviewId(req, res);
    if (!id) {
        return;
    }

    try {
        const review = await getReviewById(id);
        if (!review) {
            return sendReviewNotFound(res);
        }

        if (review.status === 'PENDING' || review.status === 'PROCESSING') {
            return res.status(202).json(review);
        }

        return res.status(200).json(review);
    } catch (error) {
        console.error('Failed to retrieve review:', error);
        return res.status(500).json({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not retrieve review',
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
    const id = parseReviewId(req, res);
    if (!id) {
        return;
    }

    const result = updateReviewSchema.safeParse(req.body);

    if (!result.success) {
        return res.status(400).json({
            error: 'VALIDATION_ERROR',
            message: 'Invalid request body',
            details: z.treeifyError(result.error),
        });
    }

    try {
        const review = await updateReview(id, result.data);
        if (!review) {
            return sendReviewNotFound(res);
        }

        return res.status(200).json(review);
    } catch (error) {
        console.error('Failed to update review:', error);
        return res.status(500).json({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not update review',
        });
    }
}

export async function deleteReviewController(req: Request, res: Response) {
    const id = parseReviewId(req, res);
    if (!id) {
        return;
    }

    try {
        const deleted = await deleteReview(id);

        if (!deleted) {
            return sendReviewNotFound(res);
        }

        return res.status(204).send();
    } catch (error) {
        console.error('Failed to delete review:', error);
        return res.status(500).json({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not delete review',
        });
    }
}
