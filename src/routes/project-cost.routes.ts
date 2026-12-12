import { Router } from 'express';
import { auth } from '../middlewares/auth';
import { authorize } from '../middlewares/authorize';
import { authenticatedRateLimit } from '../middlewares/rate-limit';
import { projectCostController } from '../controllers/project-cost.controller';

const router = Router({ mergeParams: true });

router.use(auth, authorize('super_admin'), authenticatedRateLimit);

router.get('/categories', projectCostController.listCategories);
router.get('/', projectCostController.list);
router.post('/', projectCostController.create);
router.patch('/:costId', projectCostController.update);
router.delete('/:costId', projectCostController.remove);

export { router as projectCostRoutes };
