import { eq } from 'drizzle-orm';

import db from '../../infrastructure/database/connection';

import {
    books,
    reviews,
    processedEvents,
} from '../../infrastructure/database/schema';

import { getWorkById } from '../../infrastructure/external/openlibrary/openlibrary.client';

import { OpenLibraryNotFoundError } from '../../infrastructure/external/openlibrary/openlibrary.errors';

import type { ReviewCreatedEvent } from '../../shared/events/review-created.event';

function isDuplicateEntryError(error: unknown): boolean {
    return (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'ER_DUP_ENTRY'
    );
}

export async function processReviewCreatedEvent(
    event: ReviewCreatedEvent,
): Promise<void> {
    // 1. Check whether this event has already been processed.
    const [existingEvent] = await db
        .select()
        .from(processedEvents)
        .where(eq(processedEvents.eventId, event.eventId))
        .limit(1);

    if (existingEvent) {
        console.log(`Event ${event.eventId} already processed`);
        return;
    }

    // 2. Fetch the book from Open Library.
    // This happens OUTSIDE the database transaction.
    let work;

    try {
        work = await getWorkById(event.bookExternalId);
    } catch (error) {
        if (error instanceof OpenLibraryNotFoundError) {
            await markReviewAsFailed(event, error);
            return;
        }

        // Network errors, timeouts, HTTP 5xx, etc.
        // Propagate the error so RabbitMQ can retry.
        throw error;
    }

    // 3. Persist everything atomically.
    try {
        await db.transaction(async (tx) => {
            // Insert the processed event first.
            // Its primary key prevents concurrent processing
            // of the same event.
            await tx.insert(processedEvents).values({
                eventId: event.eventId,
                processedAt: new Date(),
            });

            // Check whether the review still exists.
            const [review] = await tx
                .select({ id: reviews.id })
                .from(reviews)
                .where(eq(reviews.id, event.reviewId))
                .limit(1)
                .for('update');

            // The review may have been deleted while the event
            // was waiting in RabbitMQ. Record the event and stop.
            if (!review) {
                return;
            }

            const now = new Date();

            const coverId = work.covers?.[0] ?? null;

            const coverUrl = coverId
                ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`
                : null;

            const authors =
                work.authors?.map((author) => author.author.key) ?? [];

            // Insert the book or update its metadata if it exists.
            const bookId = crypto.randomUUID();
            await tx
                .insert(books)
                .values({
                    id: bookId,
                    externalId: event.bookExternalId,
                    title: work.title,
                    authors,
                    coverId,
                    coverUrl,
                    metadata: work,
                    createdAt: now,
                    updatedAt: now,
                })
                .onDuplicateKeyUpdate({
                    set: {
                        title: work.title,
                        authors,
                        coverId,
                        coverUrl,
                        metadata: work,
                        updatedAt: now,
                    },
                });

            const [book] = await tx
                .select({ id: books.id })
                .from(books)
                .where(eq(books.externalId, event.bookExternalId))
                .limit(1);

            if (!book) {
                throw new Error(
                    `Could not retrieve book ${event.bookExternalId} after upsert`,
                );
            }

            // Update the review.
            await tx
                .update(reviews)
                .set({
                    bookId: book.id,
                    status: 'READY',
                    errorCode: null,
                    errorMessage: null,
                    updatedAt: now,
                })
                .where(eq(reviews.id, event.reviewId));
        });
    } catch (error) {
        if (isDuplicateEntryError(error)) {
            // Another worker processed this event first.
            console.log(
                `Event ${event.eventId} was processed by another worker`,
            );
            return;
        }

        throw error;
    }
}

async function markReviewAsFailed(
    event: ReviewCreatedEvent,
    error: OpenLibraryNotFoundError,
): Promise<void> {
    try {
        await db.transaction(async (tx) => {
            await tx.insert(processedEvents).values({
                eventId: event.eventId,
                processedAt: new Date(),
            });

            await tx
                .update(reviews)
                .set({
                    status: 'FAILED',
                    errorCode: 'BOOK_NOT_FOUND',
                    errorMessage: error.message,
                    updatedAt: new Date(),
                })
                .where(eq(reviews.id, event.reviewId));
        });
    } catch (transactionError) {
        if (isDuplicateEntryError(transactionError)) {
            // Another worker already handled this event.
            return;
        }

        throw transactionError;
    }
}
