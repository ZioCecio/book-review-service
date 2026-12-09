import {
    mysqlTable,
    varchar,
    text,
    int,
    timestamp,
    json,
    datetime,
    index,
} from 'drizzle-orm/mysql-core';

export const books = mysqlTable('books', {
    id: varchar('id', { length: 36 })
        .primaryKey()
        .$defaultFn(() => crypto.randomUUID()),
    externalId: varchar('external_id', { length: 20 }).notNull().unique(),
    title: varchar('title', { length: 500 }).notNull(),
    authors: json('authors'),
    coverId: int('cover_id'),
    coverUrl: text('cover_url'),
    metadata: json('metadata'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const reviews = mysqlTable(
    'reviews',
    {
        id: varchar('id', { length: 36 })
            .primaryKey()
            .$defaultFn(() => crypto.randomUUID()),
        bookId: varchar('book_id', { length: 36 }),
        externalBookId: varchar('external_book_id', { length: 20 }).notNull(),
        review: text('review').notNull(),
        score: int('score').notNull(),
        status: varchar('status', { length: 20 }).notNull(),
        errorCode: varchar('error_code', { length: 100 }),
        errorMessage: text('error_message'),
        createdAt: timestamp('created_at').defaultNow().notNull(),
        updatedAt: timestamp('updated_at').defaultNow().notNull(),
    },
    (table) => [index('reviews_status_idx').on(table.status)],
);

export const outboxEvents = mysqlTable('outbox_events', {
    id: varchar('id', { length: 36 })
        .primaryKey()
        .$defaultFn(() => crypto.randomUUID()),
    reviewId: varchar('review_id', { length: 36 }).notNull(),
    eventType: varchar('event_type', { length: 100 }).notNull(),
    status: varchar('status', { length: 20 }).notNull(),
    payload: json('payload').default({}).notNull(),
    lockedBy: text('locked_by'),
    attempts: int('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at'),
    lockedUntil: timestamp('locked_until'),
    publishedAt: timestamp('published_at'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const processedEvents = mysqlTable('processed_events', {
    eventId: varchar('event_id', { length: 36 }).primaryKey(),
    processedAt: datetime('processed_at').notNull(),
});
