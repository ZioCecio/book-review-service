import {
    openLibraryDeletedSchema,
    openLibraryRedirectSchema,
    openLibrarySearchResponseSchema,
    openLibraryWorkSchema,
    type OpenLibraryWork,
} from './openlibrary.schema';
import {
    OpenLibraryInvalidResponseError,
    OpenLibraryNotFoundError,
    OpenLibraryUnavailableError,
} from './openlibrary.errors';

const BASE_URL = 'https://openlibrary.org';
const BASE_COVERS_URL = 'https://covers.openlibrary.org';
const TIMEOUT_MS = 10_000;

// Merged works redirect to the work they were merged into.
const MAX_WORK_REDIRECTS = 3;
const WORK_LOCATION_PATTERN = /^\/works\/(OL\d+W)$/;

const USER_AGENT =
    process.env.OPENLIBRARY_USER_AGENT ?? 'BookReviewService/1.0';

interface SearchBooksParams {
    search?: string;
    topic?: string;
    languages?: string[];
    page?: number;
    limit?: number;
}

export function getCoverUrl(
    coverId: number | undefined,
    size: 'S' | 'M' | 'L' = 'M',
): string | null {
    if (!coverId) {
        return null;
    }

    return `${BASE_COVERS_URL}/b/id/${coverId}-${size}.jpg`;
}

export async function searchBooks(params: SearchBooksParams) {
    const query = new URLSearchParams();

    const search = params.search?.trim();
    const topic = params.topic?.trim();

    if (!search && !topic) {
        throw new Error('A search term or a topic is required');
    }

    if (search) {
        query.set('q', search);
    }

    if (topic) {
        query.set('subject', topic);
    }

    // Repeated "language" parameters are combined with OR by Open Library.
    for (const language of params.languages ?? []) {
        query.append('language', language);
    }

    const page = params.page ?? 1;
    const limit = params.limit ?? 20;

    if (!Number.isInteger(page) || page < 1) {
        throw new Error('Page must be a positive integer');
    }

    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new Error('Limit must be between 1 and 100');
    }

    query.set('page', String(page));
    query.set('limit', String(limit));

    query.set(
        'fields',
        'key,title,author_name,first_publish_year,cover_i,edition_count',
    );

    let response: Response;

    try {
        response = await fetch(`${BASE_URL}/search.json?${query.toString()}`, {
            headers: {
                Accept: 'application/json',
                'User-Agent': USER_AGENT,
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
    } catch (error) {
        throw new OpenLibraryUnavailableError(
            error instanceof Error ? error.message : 'Network error',
        );
    }

    if (!response.ok) {
        throw new OpenLibraryUnavailableError(
            `Open Library returned HTTP ${response.status}`,
        );
    }

    let body: unknown;

    try {
        body = await response.json();
    } catch {
        throw new OpenLibraryInvalidResponseError(
            'Open Library returned invalid JSON',
        );
    }

    const result = openLibrarySearchResponseSchema.safeParse(body);

    if (!result.success) {
        throw new OpenLibraryInvalidResponseError(
            'Unexpected Open Library search response',
        );
    }

    return {
        total: result.data.numFound,
        page,
        limit,
        results: result.data.docs,
    };
}

/**
 * Fetches a work. Follows the redirect when the work was merged into
 * another one, so the returned work's key may differ from bookId.
 */
export async function getWorkById(
    bookId: string,
    redirectsLeft = MAX_WORK_REDIRECTS,
): Promise<OpenLibraryWork> {
    const response = await fetch(`${BASE_URL}/works/${bookId}.json`, {
        headers: {
            Accept: 'application/json',
            'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (response.status === 404) {
        throw new OpenLibraryNotFoundError(bookId);
    }

    if (!response.ok) {
        throw new OpenLibraryUnavailableError(
            `Open Library returned HTTP ${response.status}`,
        );
    }

    let rawData: unknown;

    try {
        rawData = await response.json();
    } catch {
        throw new OpenLibraryInvalidResponseError(
            `Open Library returned invalid JSON for work ${bookId}`,
        );
    }

    const redirect = openLibraryRedirectSchema.safeParse(rawData);

    if (redirect.success) {
        const targetId = WORK_LOCATION_PATTERN.exec(
            redirect.data.location,
        )?.[1];

        if (!targetId || targetId === bookId || redirectsLeft <= 0) {
            throw new OpenLibraryInvalidResponseError(
                `Could not follow the Open Library redirect for work ${bookId}`,
            );
        }

        return getWorkById(targetId, redirectsLeft - 1);
    }

    if (openLibraryDeletedSchema.safeParse(rawData).success) {
        throw new OpenLibraryNotFoundError(bookId);
    }

    const result = openLibraryWorkSchema.safeParse(rawData);

    if (!result.success) {
        throw new OpenLibraryInvalidResponseError(
            `Unexpected Open Library response for work ${bookId}`,
        );
    }

    return result.data;
}
