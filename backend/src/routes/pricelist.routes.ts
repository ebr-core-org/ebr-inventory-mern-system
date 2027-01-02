import express from 'express';
import { getPricelistItem, listPricelist } from '../controllers/pricelist.controller';
import { requireAuth, requirePermission, resolveCostCenter } from '../middleware/auth';

const router = express.Router();

// Every request works on one cost center's prices (req.costCenter).
router.use(requireAuth, resolveCostCenter);
const canViewPricelist = requirePermission('viewPricelist');
router.get('/', canViewPricelist, listPricelist);
router.get('/:id', canViewPricelist, getPricelistItem);

export = router;
