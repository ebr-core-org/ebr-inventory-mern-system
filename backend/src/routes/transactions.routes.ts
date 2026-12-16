import { Router } from 'express';
import {
  listTransactions,
  listBis,
  listBrr,
  getTransaction,
  createTransaction,
  listReservations,
  reservationCounts,
  releaseReservation,
  cancelReservation,
  rollbackTransaction,
  updateTransaction,
  adjustPreview,
  adjustToCount,
} from '../controllers/transactions.controller';
import { requireAuth, requireRole, requirePermission, resolveCostCenter } from '../middleware/auth';

const router = Router();
// viewTransactions only reads the Transactions page (the list and one entry); the rest needs addTransactions.
const canAdd = requirePermission('addTransactions');

router.use(requireAuth, requirePermission('addTransactions', 'viewTransactions'), resolveCostCenter);
router.get('/', listTransactions);
router.post('/', canAdd, createTransaction);
// Before /:id, so "bis" and "brr" aren't read as transaction IDs.
router.get('/bis', listBis);
router.get('/brr', listBrr);
// Before /:id, so "reservations" isn't read as a transaction ID.
router.get('/reservations', canAdd, listReservations);
router.get('/reservations/count', canAdd, reservationCounts);
// Adjust to Count (physical count), admins only.
router.get('/adjust/preview', requireRole('admin'), adjustPreview);
router.post('/adjust', requireRole('admin'), adjustToCount);
router.get('/:id', getTransaction);
router.post('/:id/release', canAdd, releaseReservation);
router.post('/:id/rollback', requirePermission('rollbackTransactions'), rollbackTransaction);
router.patch('/:id', requirePermission('editTransactions'), updateTransaction);
router.delete('/:id', canAdd, cancelReservation);

export = router;
