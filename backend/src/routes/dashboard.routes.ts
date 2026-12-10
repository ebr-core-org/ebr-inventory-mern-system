import { Router } from 'express';
import { dashboard } from '../controllers/dashboard.controller';
import { requireAuth, resolveCostCenter } from '../middleware/auth';

const router = Router();

// Every signed-in user; the controller leaves out what their permissions don't cover.
router.get('/', requireAuth, resolveCostCenter, dashboard);

export = router;
