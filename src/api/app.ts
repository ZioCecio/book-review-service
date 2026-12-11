import express from 'express';

import bookRoutes from './routes/book.routes';
import reviewRoutes from './routes/review.routes';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware';

/**
 * The Express application, without a listening socket, so it can be
 * imported by tests. The server is started in main.ts.
 */
const app = express();
app.use(express.json());

app.use('/book', bookRoutes);
app.use('/review', reviewRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
