import { Router } from 'express';
import {
    createReviewController,
    deleteReviewController,
    getReviewByIdController,
    updateReviewController,
} from '../controllers/review.controllers';

const router = Router();

router.get('/:id', getReviewByIdController);
router.post('/', createReviewController);
router.put('/:id', updateReviewController);
router.delete('/:id', deleteReviewController);

export default router;
