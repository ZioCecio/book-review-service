import { describe, expect, it } from 'vitest';

import {
    createReviewSchema,
    reviewIdSchema,
    updateReviewSchema,
} from '../../src/modules/reviews/review.schema';
import { reviewCreatedEventSchema } from '../../src/shared/events/review-created.event';

describe('createReviewSchema', () => {
    const valid = { id: 'OL45804W', review: 'Great book', score: 8 };

    it('accepts a valid review and trims the text', () => {
        const result = createReviewSchema.parse({
            ...valid,
            review: '  Great book  ',
        });

        expect(result).toEqual(valid);
    });

    it.each(['45804', 'OL45804M', 'ol45804w', 'OL45804W/extra', ''])(
        'rejects the book id %j',
        (id) => {
            expect(createReviewSchema.safeParse({ ...valid, id }).success).toBe(
                false,
            );
        },
    );

    it.each([0, 11, 7.5, '8'])('rejects the score %j', (score) => {
        expect(createReviewSchema.safeParse({ ...valid, score }).success).toBe(
            false,
        );
    });

    it('accepts the score boundaries 1 and 10', () => {
        expect(
            createReviewSchema.safeParse({ ...valid, score: 1 }).success,
        ).toBe(true);
        expect(
            createReviewSchema.safeParse({ ...valid, score: 10 }).success,
        ).toBe(true);
    });

    it('rejects an empty or whitespace-only review', () => {
        expect(
            createReviewSchema.safeParse({ ...valid, review: '   ' }).success,
        ).toBe(false);
    });

    it('rejects a review longer than 5000 characters', () => {
        expect(
            createReviewSchema.safeParse({ ...valid, review: 'a'.repeat(5001) })
                .success,
        ).toBe(false);
        expect(
            createReviewSchema.safeParse({ ...valid, review: 'a'.repeat(5000) })
                .success,
        ).toBe(true);
    });
});

describe('updateReviewSchema', () => {
    it('accepts only a score', () => {
        expect(updateReviewSchema.parse({ score: 3 })).toEqual({ score: 3 });
    });

    it('accepts only a review', () => {
        expect(updateReviewSchema.parse({ review: ' Better ' })).toEqual({
            review: 'Better',
        });
    });

    it('rejects an empty body', () => {
        const result = updateReviewSchema.safeParse({});

        expect(result.success).toBe(false);
        expect(result.error?.issues[0]?.message).toBe(
            'At least one field must be provided',
        );
    });

    it('rejects invalid field values', () => {
        expect(updateReviewSchema.safeParse({ score: 11 }).success).toBe(false);
        expect(updateReviewSchema.safeParse({ review: '' }).success).toBe(
            false,
        );
    });
});

describe('reviewIdSchema', () => {
    it('accepts a uuid', () => {
        expect(
            reviewIdSchema.safeParse('3f2b1c9e-8a4d-4e6f-9b1a-2c3d4e5f6a7b')
                .success,
        ).toBe(true);
    });

    it.each(['not-a-uuid', '', '123', undefined, ['a', 'b']])(
        'rejects %j',
        (id) => {
            expect(reviewIdSchema.safeParse(id).success).toBe(false);
        },
    );
});

describe('reviewCreatedEventSchema', () => {
    const valid = {
        eventId: '3f2b1c9e-8a4d-4e6f-9b1a-2c3d4e5f6a7b',
        reviewId: '9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
        bookExternalId: 'OL45804W',
        createdAt: '2026-12-10T10:00:00.000Z',
    };

    it('accepts a valid event', () => {
        expect(reviewCreatedEventSchema.parse(valid)).toEqual(valid);
    });

    it.each([
        ['eventId', 'nope'],
        ['reviewId', 'nope'],
        ['bookExternalId', 'OL1M'],
        ['createdAt', 'yesterday'],
    ])('rejects an invalid %s', (field, value) => {
        expect(
            reviewCreatedEventSchema.safeParse({ ...valid, [field]: value })
                .success,
        ).toBe(false);
    });

    it('rejects a missing field', () => {
        const { reviewId: _reviewId, ...withoutReviewId } = valid;

        expect(
            reviewCreatedEventSchema.safeParse(withoutReviewId).success,
        ).toBe(false);
    });
});
