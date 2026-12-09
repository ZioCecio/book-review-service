import 'dotenv/config';

import { startReviewConsumer } from '../../modules/reviews/review.consumer';

async function main() {
    const stop = await startReviewConsumer();

    const shutdown = async () => {
        console.log('Received shutdown signal');

        await stop();

        process.exit(0);
    };

    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
}

main().catch((error) => {
    console.error('Could not start review consumer:', error);
    process.exit(1);
});
