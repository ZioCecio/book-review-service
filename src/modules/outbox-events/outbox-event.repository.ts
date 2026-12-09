import { and, asc, eq, lte, or, isNull } from 'drizzle-orm';

import { db } from '../../infrastructure/database/connection';
import { outboxEvents } from '../../infrastructure/database/schema';

const LOCK_DURATION_MS = 30_000;

export async function claimPendingEvents(publisherId: string, batchSize = 10) {
    const now = new Date();
    const lockedUntil = new Date(now.getTime() + LOCK_DURATION_MS);

    return db.transaction(async (tx) => {
        const events = await tx
            .select()
            .from(outboxEvents)
            .where(
                or(
                    and(
                        eq(outboxEvents.status, 'PENDING'),
                        or(
                            isNull(outboxEvents.nextAttemptAt),
                            lte(outboxEvents.nextAttemptAt, now),
                        ),
                    ),
                    and(
                        eq(outboxEvents.status, 'PROCESSING'),
                        lte(outboxEvents.lockedUntil, now),
                    ),
                ),
            )
            .orderBy(asc(outboxEvents.createdAt))
            .limit(batchSize)
            .for('update', { skipLocked: true });

        if (events.length === 0) {
            return [];
        }

        for (const event of events) {
            await tx
                .update(outboxEvents)
                .set({
                    status: 'PROCESSING',
                    lockedBy: publisherId,
                    lockedUntil,
                    attempts: event.attempts + 1,
                })
                .where(eq(outboxEvents.id, event.id));
        }

        return events.map((event) => ({
            ...event,
            attempts: event.attempts + 1,
        }));
    });
}

export async function markAsPublished(eventId: string, publisherId: string) {
    await db
        .update(outboxEvents)
        .set({
            status: 'PUBLISHED',
            publishedAt: new Date(),
            lockedBy: null,
            lockedUntil: null,
            lastError: null,
        })
        .where(
            and(
                eq(outboxEvents.id, eventId),
                eq(outboxEvents.status, 'PROCESSING'),
                eq(outboxEvents.lockedBy, publisherId),
            ),
        );
}

export async function markAsFailed(
    eventId: string,
    publisherId: string,
    error: string,
    attempts: number,
) {
    // Exponential backoff, capped at five minutes.
    const delayMs = Math.min(
        1000 * 2 ** Math.max(attempts - 1, 0),
        5 * 60 * 1000,
    );

    await db
        .update(outboxEvents)
        .set({
            status: 'PENDING',
            nextAttemptAt: new Date(Date.now() + delayMs),
            lockedBy: null,
            lockedUntil: null,
            lastError: error.slice(0, 1000),
        })
        .where(
            and(
                eq(outboxEvents.id, eventId),
                eq(outboxEvents.status, 'PROCESSING'),
                eq(outboxEvents.lockedBy, publisherId),
            ),
        );
}
