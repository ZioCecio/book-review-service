import { Router } from 'express';
import { createReviewController } from '../controllers/review.controllers';

const router = Router();

router.post('/', createReviewController);

export default router;
