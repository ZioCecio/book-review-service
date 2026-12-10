import { Router } from 'express';
import {
    createReviewController,
    getReviewByIdController,
    updateReviewController,
} from '../controllers/review.controllers';

const router = Router();

router.get('/:id', getReviewByIdController);
router.post('/', createReviewController);
router.put('/:id', updateReviewController);

export default router;
