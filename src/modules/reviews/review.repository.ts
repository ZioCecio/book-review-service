import db from '../../infrastructure/database/connection';
import { outboxEvents, reviews } from '../../infrastructure/database/schema';
import { CreateReviewInput } from './review.schema';

export async function createReview(input: CreateReviewInput) {
    const reviewId = crypto.randomUUID();

    await db.transaction(async (tx) => {
        await tx.insert(reviews).values({
            id: reviewId,
            review: input.review,
            score: input.score,
            externalBookId: input.id,
            status: 'PENDING',
        });

        await tx.insert(outboxEvents).values({
            reviewId: reviewId,
            eventType: 'review.created',
            status: 'PENDING',
            payload: { externalBookId: input.id },
        });
    });

    return { id: reviewId, status: 'PENDING' as const };
}
