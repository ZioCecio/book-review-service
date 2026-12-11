import 'dotenv/config';

import { startReviewConsumer } from '../../modules/reviews/review.consumer';

function main() {
    const stop = startReviewConsumer();

    const shutdown = async () => {
        console.log('Received shutdown signal');

        await stop();

        process.exit(0);
    };

    process.once('SIGINT', () => void shutdown());
    process.once('SIGTERM', () => void shutdown());
}

main();
