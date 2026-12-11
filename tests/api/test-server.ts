import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import app from '../../src/api/app';

/**
 * Starts the Express app on a random free port for the duration of a
 * test file and returns helpers to call it.
 */
export function createTestServer() {
    let server: Server | undefined;
    let baseUrl = '';

    return {
        async start() {
            await new Promise<void>((resolve, reject) => {
                server = app.listen(0, '127.0.0.1', (error) =>
                    error ? reject(error) : resolve(),
                );
            });

            const { port } = server!.address() as AddressInfo;
            baseUrl = `http://127.0.0.1:${port}`;
        },

        async stop() {
            await new Promise<void>((resolve, reject) => {
                if (!server) {
                    return resolve();
                }

                server.close((error) => (error ? reject(error) : resolve()));
            });
        },

        request(path: string, init?: RequestInit) {
            return fetch(`${baseUrl}${path}`, init);
        },

        /** Sends a JSON body with the matching Content-Type header. */
        send(method: string, path: string, body: unknown) {
            return fetch(`${baseUrl}${path}`, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: typeof body === 'string' ? body : JSON.stringify(body),
            });
        },
    };
}
