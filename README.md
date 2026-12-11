# Book review service

A small HTTP service to search books and submit reviews. Reviews are accepted
immediately and enriched asynchronously with book data (title, authors, cover
image and metadata) from [Open Library](https://openlibrary.org/developers/api).

Written in TypeScript on Node.js, with Express, MariaDB and RabbitMQ.

## Running it

The only requirement is Docker.

```bash
docker compose up --build
```

This starts MariaDB and RabbitMQ, applies the database migrations, and starts
the API on <http://localhost:3000> together with its two background workers.
No `.env` file is needed; every setting has a default.

Try it:

```bash
# Search for a book and pick an id
curl "http://localhost:3000/book/search?q=dune"

# Submit a review; the response contains the review id
curl -i -X POST http://localhost:3000/review \
  -H "Content-Type: application/json" \
  -d '{"id": "OL893414W", "review": "A classic.", "score": 9}'

# Fetch it: 202 while it is being processed, 200 once enriched
curl -i http://localhost:3000/review/<review-id>
```

To stop everything and delete the data: `docker compose down -v`.

## Endpoints

| Method and path | Description |
|---|---|
| `GET /book/search?q={keywords}` | Search books on Open Library |
| `POST /review` | Submit a review for asynchronous processing |
| `GET /review/{id}` | Get a review and its processing status |
| `PUT /review/{id}` | Update the score and/or the text of a review |
| `DELETE /review/{id}` | Delete a review |

Errors are always JSON, in the form `{"error": "CODE", "message": "..."}`,
with a `details` field for validation errors.

### `GET /book/search`

| Parameter | Description |
|---|---|
| `q` | Keywords. Required unless `topic` is given |
| `topic` | Restrict results to a subject, e.g. `science fiction` |
| `languages` | Comma-separated three-letter codes, e.g. `eng,ita`; matches any of them |
| `page` | Page number, default `1` |
| `limit` | Results per page, 1 to 100, default `20` |

```json
{
  "total": 48685,
  "page": 1,
  "limit": 20,
  "results": [
    {
      "id": "OL893414W",
      "title": "Dune",
      "authors": ["Frank Herbert"],
      "firstPublishYear": 1965,
      "coverUrl": "https://covers.openlibrary.org/b/id/11481354-M.jpg"
    }
  ]
}
```

The `id` is what `POST /review` expects.

### `POST /review`

```json
{ "id": "OL893414W", "review": "A classic.", "score": 9 }
```

- `id`: an Open Library work id (`OL` + digits + `W`)
- `review`: 1 to 5000 characters
- `score`: an integer from 1 to 10

Responds `202 Accepted` with a `Location: /review/{id}` header and:

```json
{ "id": "4e617269-6526-4654-9760-a5615acd100c", "status": "PENDING" }
```

### `GET /review/{id}`

- `202` while the review is still being processed (`status` is `PENDING`)
- `200` once processing has finished: `status` is `READY` and `book` holds the
  enriched data, or `status` is `FAILED` and `error` says why
- `404` if the review does not exist

```json
{
  "id": "4e617269-6526-4654-9760-a5615acd100c",
  "review": "A classic.",
  "score": 9,
  "status": "READY",
  "book": {
    "id": "a7810f1f-814d-470d-a2cc-99dd1072ee68",
    "externalId": "OL893414W",
    "title": "Dune",
    "authors": ["/authors/OL79034A"],
    "coverId": 11481354,
    "coverUrl": "https://covers.openlibrary.org/b/id/11481354-M.jpg",
    "metadata": { "...": "the full Open Library work record" }
  },
  "error": null,
  "createdAt": "2026-12-11T10:46:45.000Z",
  "updatedAt": "2026-12-11T10:46:47.000Z"
}
```

Possible `error.code` values on a failed review:

| Code | Meaning |
|---|---|
| `BOOK_NOT_FOUND` | The book id does not exist on Open Library |
| `INVALID_BOOK_DATA` | Open Library returned data the service could not use |
| `PROCESSING_FAILED` | Processing kept failing after all retries |

### `PUT /review/{id}`

Body with `score`, `review`, or both. Responds `200` with the same
representation as `GET /review/{id}`.

### `DELETE /review/{id}`

Responds `204`, or `404` if the review does not exist.

## How it works

```
            POST /review
                 │
                 ▼
┌─────┐   one transaction    ┌──────────────────────────┐
│ API │ ───────────────────► │ MariaDB                  │
└─────┘                      │  reviews (PENDING)       │
                             │  outbox_events (PENDING) │
                             └────────────┬─────────────┘
                                          │ polled every second
                                          ▼
                                 ┌─────────────────┐
                                 │ Outbox worker   │
                                 └────────┬────────┘
                                          │ publish (confirmed)
                                          ▼
                                 ┌─────────────────┐   retry with delay
                                 │ RabbitMQ        │ ◄──────────────┐
                                 │ review.created  │                │
                                 └────────┬────────┘                │
                                          ▼                         │
┌──────────────┐   fetch work    ┌─────────────────┐   on failure   │
│ Open Library │ ◄────────────── │ Review worker   │ ───────────────┘
└──────────────┘                 └────────┬────────┘
                                          │ one transaction
                                          ▼
                             books (upsert), review → READY
```

The service runs as three processes built from the same code base:

- **API** (`src/api`): validates requests and reads and writes reviews.
- **Outbox worker** (`src/workers/outbox-events`): publishes pending events
  to RabbitMQ.
- **Review worker** (`src/workers/review`): consumes events, fetches the book
  from Open Library and stores the enriched data.

## Design choices

**Transactional outbox.** `POST /review` must save the review and trigger its
processing. Writing to the database and publishing to RabbitMQ are two
separate systems, so doing both directly can leave a saved review that is
never processed. Instead, the API writes the review and an outbox row in one
database transaction, and a separate worker publishes the row. Events are
claimed with `SELECT ... FOR UPDATE SKIP LOCKED` and a lease, so several
outbox workers can run side by side, and a crashed worker's events are picked
up again when the lease expires.

**Idempotent consumer.** The outbox guarantees at-least-once delivery, so the
same event can arrive twice. The review worker records each processed event
id in `processed_events`, in the same transaction that updates the review, so
a duplicate is detected and skipped.

**Retries and dead-lettering.** A transient failure (Open Library or the
database unavailable) sends the message to a delay queue and is retried after
5 seconds, 30 seconds, 2 minutes and 10 minutes. After that the review is
marked `FAILED` and the message is parked in `review.created.dead` for
inspection. Malformed messages go there directly. Delays use one queue per
tier because RabbitMQ only expires messages at the head of a queue. Retries
return through the default exchange rather than the events exchange, so they
reach only the queue that failed and are not re-broadcast to other
subscribers.

**Book existence is checked asynchronously.** `POST /review` validates the
format of the book id, the score and the text, but does not call Open Library.
A review for a book that does not exist is accepted and then becomes `FAILED`
with `BOOK_NOT_FOUND`. This keeps the endpoint fast and available when Open
Library is slow or down, which was a real concern given its reliability, at
the cost of reporting a wrong id on `GET` instead of on `POST`.

**The call to Open Library is outside the database transaction**, so a slow
external request never holds database locks.

**Merged works are followed.** Open Library answers with a redirect record
for works that were merged into another one. The worker follows it and stores
the book under its canonical id, so both ids share one book.

**Why these tools.** TypeScript with strict type-checking and Zod validates
every boundary (requests, events, Open Library responses) and derives the
types from the same schemas. Express keeps the HTTP layer small. Drizzle
gives typed queries and plain SQL migrations without hiding the SQL, which
matters for the locking queries. MariaDB and RabbitMQ are the services
provided with the assignment.

## Tests

```bash
npm install
npm test
```

The tests need no database, RabbitMQ or network access:

- **Unit tests** (`tests/unit`): validation schemas, the Open Library client
  with `fetch` stubbed, and the worker's message handling (acknowledging,
  retry tiers, dead-lettering) with a fake channel.
- **API tests** (`tests/api`): every endpoint through HTTP, with the database
  layer stubbed: status codes, response shapes and error handling.

Other checks:

```bash
npm run lint        # ESLint with type-aware TypeScript rules
npm run typecheck   # strict TypeScript, sources and tests
npm run fmt         # Prettier
```

The same checks, plus the build and the Docker image build, run on every
push through GitHub Actions (`.github/workflows/ci.yml`).

## Local development

To run the processes on the host with reload on change, start only the
support services in Docker:

```bash
cp .env.example .env
docker compose up -d db rabbitmq
npm install
npm run db:migrate

npm run dev:api      # each in its own terminal
npm run dev:outbox
npm run dev:worker
```

The RabbitMQ management UI is at <http://localhost:15672>, with the user and
password from `.env`.

After changing `src/infrastructure/database/schema`, generate a migration with
`npx drizzle-kit generate`.

## Project layout

```
src/
  api/                  Express app, routes, controllers, error handling
  modules/
    books/              Search validation and mapping
    reviews/            Review storage, event consumer and processor
    outbox-events/      Outbox storage and publisher
  infrastructure/
    database/           Connection, schema, migration runner
    external/           Open Library client
    messaging/          RabbitMQ connection and queue topology
  shared/events/        Event schemas shared by publisher and consumer
  workers/              Entry points of the two background workers
drizzle/                SQL migrations
tests/                  Unit and API tests
```

## Known limitations

- The asynchronous path (outbox worker, review worker, database) is covered
  by manual end-to-end runs but not yet by automated integration tests.
- Authors are stored as Open Library author keys rather than names.
- Nothing consumes the dead-letter queue, and a `FAILED` review cannot be
  re-triggered.
- Published outbox rows and processed event ids are never purged.
- There is no authentication.
