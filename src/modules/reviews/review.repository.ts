import { eq } from 'drizzle-orm';
import db from '../../infrastructure/database/connection';
import {
    books,
    outboxEvents,
    reviews,
} from '../../infrastructure/database/schema';
import type { ReviewCreatedEvent } from '../../shared/events/review-created.event';
import type { CreateReviewInput, UpdateReviewInput } from './review.schema';

export async function getReviewById(reviewId: string) {
    const [result] = await db
        .select({
            review: reviews,
            book: books,
        })
        .from(reviews)
        .leftJoin(books, eq(reviews.bookId, books.id))
        .where(eq(reviews.id, reviewId))
        .limit(1);

    if (!result) {
        return null;
    }

    const { review, book } = result;

    return {
        id: review.id,
        review: review.review,
        score: review.score,
        status: review.status,
        book: book
            ? {
                  id: book.id,
                  externalId: book.externalId,
                  title: book.title,
                  authors: book.authors,
                  coverId: book.coverId,
                  coverUrl: book.coverUrl,
                  metadata: book.metadata,
              }
            : null,
        error:
            review.status === 'FAILED'
                ? {
                      code: review.errorCode,
                      message: review.errorMessage,
                  }
                : null,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
    };
}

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

export async function updateReview(reviewId: string, input: UpdateReviewInput) {
    const [existingReview] = await db
        .select({ id: reviews.id })
        .from(reviews)
        .where(eq(reviews.id, reviewId))
        .limit(1);

    if (!existingReview) {
        return null;
    }

    await db
        .update(reviews)
        .set({
            ...input,
            updatedAt: new Date(),
        })
        .where(eq(reviews.id, reviewId));

    const [updatedReview] = await db
        .select()
        .from(reviews)
        .where(eq(reviews.id, reviewId))
        .limit(1);

    return updatedReview;
}

export async function deleteReview(reviewId: string): Promise<boolean> {
    const result = await db.delete(reviews).where(eq(reviews.id, reviewId));

    return result[0].affectedRows > 0;
}
