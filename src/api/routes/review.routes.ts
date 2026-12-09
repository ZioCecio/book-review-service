import { Router } from 'express';
import {
    createReviewController,
    getReviewByIdController,
} from '../controllers/review.controllers';

const router = Router();

router.get('/:id', getReviewByIdController);
router.post('/', createReviewController);

export default router;
