export class OpenLibraryUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'OpenLibraryUnavailableError';
    }
}

export class OpenLibraryInvalidResponseError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'OpenLibraryInvalidResponseError';
    }
}

export class OpenLibraryNotFoundError extends Error {
    constructor(bookId: string) {
        super(`Book ${bookId} was not found`);
        this.name = 'OpenLibraryNotFoundError';
    }
}
