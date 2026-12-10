import { Router } from 'express';
import { checkReportNo, createReceivingReport, createBatchOut, updateSlipDate } from '../controllers/receiving.controller';
import { requireAuth, requireRole, requirePermission, resolveCostCenter } from '../middleware/auth';

const router = Router();

// Anyone who can add transactions can enter a receiving report or a Batch Out slip.
router.use(requireAuth, requirePermission('addTransactions'), resolveCostCenter);
router.get('/check', checkReportNo);
router.post('/', createReceivingReport);
router.post('/out', createBatchOut);
// Admins move a whole slip (and every transaction on it) to another date.
router.patch('/by-transaction/:transactionId/date', requireRole('admin'), updateSlipDate);

export = router;
