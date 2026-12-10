import { Router } from 'express';
import { createTransfer } from '../controllers/transfers.controller';
import { requireAuth, requirePermission } from '../middleware/auth';

const router = Router();

// Anyone who can add transactions and has two or more cost centers (admins: all). The body names
// both cost centers, so there's no X-Cost-Center (resolveCostCenter); the controller checks access.
router.use(requireAuth, requirePermission('addTransactions'));
router.post('/', createTransfer);

export = router;
