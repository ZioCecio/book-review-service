import type { Request, Response } from 'express';

import { searchBooksSchema } from '../../modules/books/book.schema';
import { searchBooksService } from '../../modules/books/book.service';
import z from 'zod';
import {
    OpenLibraryInvalidResponseError,
    OpenLibraryUnavailableError,
} from '../../infrastructure/external/openlibrary/openlibrary.errors';

export async function searchBooksController(req: Request, res: Response) {
    const validation = searchBooksSchema.safeParse(req.query);

    if (!validation.success) {
        return res.status(400).json({
            error: 'VALIDATION_ERROR',
            message: 'Invalid search parameters',
            details: z.treeifyError(validation.error),
        });
    }

    try {
        const result = await searchBooksService(validation.data);

        return res.status(200).json(result);
    } catch (error) {
        if (error instanceof OpenLibraryUnavailableError) {
            console.error(error);
            return res.status(503).json({
                error: 'BOOK_SERVICE_UNAVAILABLE',
                message: 'The book search service is temporarily unavailable',
            });
        }

        if (error instanceof OpenLibraryInvalidResponseError) {
            return res.status(502).json({
                error: 'INVALID_BOOK_SERVICE_RESPONSE',
                message:
                    'The external book service returned an invalid response',
            });
        }

        console.error('Book search failed:', error);

        return res.status(500).json({
            error: 'INTERNAL_SERVER_ERROR',
            message: 'Could not search books',
        });
    }
}
