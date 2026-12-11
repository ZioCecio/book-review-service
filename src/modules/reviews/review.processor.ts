import { eq } from 'drizzle-orm';

import db from '../../infrastructure/database/connection';

import {
    books,
    reviews,
    processedEvents,
} from '../../infrastructure/database/schema';

import { getWorkById } from '../../infrastructure/external/openlibrary/openlibrary.client';

import {
    OpenLibraryInvalidResponseError,
    OpenLibraryNotFoundError,
} from '../../infrastructure/external/openlibrary/openlibrary.errors';

import type { ReviewCreatedEvent } from '../../shared/events/review-created.event';

function isDuplicateEntryError(error: unknown): boolean {
    // Drizzle wraps driver errors in DrizzleQueryError, so the MySQL
    // error code may be on the error itself or anywhere in its cause chain.
    let current: unknown = error;

    for (let depth = 0; depth < 5; depth++) {
        if (typeof current !== 'object' || current === null) {
            return false;
        }

        if ('code' in current && current.code === 'ER_DUP_ENTRY') {
            return true;
        }

        current = 'cause' in current ? current.cause : undefined;
    }

    return false;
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
        // Permanent failures: retrying will never succeed.
        if (error instanceof OpenLibraryNotFoundError) {
            await markReviewAsFailed(event, 'BOOK_NOT_FOUND', error.message);
            return;
        }

        if (error instanceof OpenLibraryInvalidResponseError) {
            await markReviewAsFailed(event, 'INVALID_BOOK_DATA', error.message);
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

            // A merged work redirects to another one; store the book under
            // its canonical id so both ids share a single book row.
            const externalId =
                /^\/works\/(OL\d+W)$/.exec(work.key ?? '')?.[1] ??
                event.bookExternalId;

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
                    externalId,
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
                .where(eq(books.externalId, externalId))
                .limit(1);

            if (!book) {
                throw new Error(
                    `Could not retrieve book ${externalId} after upsert`,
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

export async function markReviewAsFailed(
    event: ReviewCreatedEvent,
    errorCode: string,
    errorMessage: string,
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
                    errorCode,
                    errorMessage: errorMessage.slice(0, 1000),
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
