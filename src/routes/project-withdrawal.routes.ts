import { Router } from 'express';
import { auth } from '../middlewares/auth';
import { authorize } from '../middlewares/authorize';
import { authenticatedRateLimit } from '../middlewares/rate-limit';
import { projectWithdrawalController } from '../controllers/project-withdrawal.controller';

const router = Router({ mergeParams: true });

router.use(auth, authorize('super_admin'), authenticatedRateLimit);

router.get('/', projectWithdrawalController.list);
router.post('/', projectWithdrawalController.create);
router.patch('/:withdrawalId', projectWithdrawalController.update);
router.delete('/:withdrawalId', projectWithdrawalController.remove);

export { router as projectWithdrawalRoutes };
