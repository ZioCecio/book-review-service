import type { NextFunction, Request, Response } from 'express';

function getHttpStatus(error: unknown): number | null {
    if (typeof error !== 'object' || error === null) {
        return null;
    }

    const status =
        'status' in error && typeof error.status === 'number'
            ? error.status
            : null;

    return status !== null && status >= 400 && status < 600 ? status : null;
}

function getErrorType(error: unknown): string | null {
    return typeof error === 'object' &&
        error !== null &&
        'type' in error &&
        typeof error.type === 'string'
        ? error.type
        : null;
}

/**
 * Handles requests that did not match any route.
 */
export function notFoundHandler(_req: Request, res: Response) {
    return res.status(404).json({
        error: 'NOT_FOUND',
        message: 'Route not found',
    });
}

/**
 * Turns every unhandled error into a JSON response, including the ones
 * raised by express.json() before a controller runs.
 */
export function errorHandler(
    error: unknown,
    _req: Request,
    res: Response,
    next: NextFunction,
) {
    if (res.headersSent) {
        return next(error);
    }

    const type = getErrorType(error);

    if (type === 'entity.parse.failed') {
        return res.status(400).json({
            error: 'INVALID_JSON',
            message: 'Request body is not valid JSON',
        });
    }

    if (type === 'entity.too.large') {
        return res.status(413).json({
            error: 'PAYLOAD_TOO_LARGE',
            message: 'Request body is too large',
        });
    }

    const status = getHttpStatus(error);

    if (status !== null && status < 500) {
        return res.status(status).json({
            error: 'BAD_REQUEST',
            message: 'The request could not be processed',
        });
    }

    console.error('Unhandled error:', error);

    return res.status(500).json({
        error: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
    });
}
