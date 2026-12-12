import { Router } from 'express';
import { auth } from '../middlewares/auth';
import { authorize } from '../middlewares/authorize';
import { authenticatedRateLimit } from '../middlewares/rate-limit';
import { projectFinancialOverviewController } from '../controllers/project-financial-overview.controller';

const router = Router({ mergeParams: true });

router.use(auth, authorize('super_admin'), authenticatedRateLimit);

router.get('/export', projectFinancialOverviewController.exportXlsx);
router.get('/', projectFinancialOverviewController.get);

export { router as projectFinancialOverviewRoutes };
