import 'dotenv/config';
import { startOutboxPublisher } from '../../modules/outbox-events/outbox-event.publisher';

async function main() {
    const stop = await startOutboxPublisher();

    const shutdown = async () => {
        console.log('Shutting down outbox publisher...');

        await stop();

        process.exit(0);
    };

    process.once('SIGINT', () => void shutdown());
    process.once('SIGTERM', () => void shutdown());
}

main().catch((error) => {
    console.error('Could not start outbox publisher:', error);
    process.exit(1);
});
