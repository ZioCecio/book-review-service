import express from 'express';
import 'dotenv/config';

import reviewRoutes from './routes/review.routes';

const port = process.env.API_PORT;

const app = express();
app.use(express.json());

app.use('/reviews', reviewRoutes);

app.listen(port, () => {
    console.log(`Process listening on port ${port}`);
});
