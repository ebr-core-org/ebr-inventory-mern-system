import { Router } from 'express';
import {
  dailyReport,
  exportDailyReport,
  transactionReport,
  exportTransactionReport,
  reconcileReport,
  exportReconcileReport,
  exportStockcard,
  warehouseReport,
  exportWarehouseReport,
} from '../controllers/reports.controller';
import { requireAuth, requirePermission, resolveCostCenter } from '../middleware/auth';

const router = Router();

// Reports show stock and transaction dates; each report has its own permission.
router.use(requireAuth, resolveCostCenter);

const daily = requirePermission('viewDailyReport');
router.get('/daily', daily, dailyReport);
router.get('/daily/export', daily, exportDailyReport);
// All Warehouses Balance: each product's balance in every warehouse the user may open.
router.get('/warehouses', daily, warehouseReport);
router.get('/warehouses/export', daily, exportWarehouseReport);

const transactions = requirePermission('viewTransactionReport');
router.get('/transactions', transactions, transactionReport);
router.get('/transactions/export', transactions, exportTransactionReport);
// Stockcard: every item's transactions for a period, Excel only.
router.get('/stockcard/export', transactions, exportStockcard);

// Reconcile: one item's transactions (admins and accounting by default).
const reconcile = requirePermission('reconcile');
router.get('/reconcile/:itemId', reconcile, reconcileReport);
router.get('/reconcile/:itemId/export', reconcile, exportReconcileReport);

export = router;
