import db from '../../infrastructure/database/connection';
import { outboxEvents, reviews } from '../../infrastructure/database/schema';
import type { ReviewCreatedEvent } from '../../shared/events/review-created.event';
import type { CreateReviewInput } from './review.schema';

export async function createReview(input: CreateReviewInput) {
    const eventId = crypto.randomUUID();
    const reviewId = crypto.randomUUID();
    const now = new Date();

    const event: ReviewCreatedEvent = {
        eventId,
        reviewId,
        bookExternalId: input.id,
        createdAt: now.toISOString(),
    };

    await db.transaction(async (tx) => {
        await tx.insert(reviews).values({
            id: reviewId,
            review: input.review,
            score: input.score,
            externalBookId: input.id,
            status: 'PENDING',
            createdAt: now,
            updatedAt: now,
        });

        await tx.insert(outboxEvents).values({
            id: eventId,
            reviewId,
            eventType: 'review.created',
            status: 'PENDING',
            payload: event,
            createdAt: now,
        });
    });

    return {
        id: reviewId,
        status: 'PENDING' as const,
    };
}
