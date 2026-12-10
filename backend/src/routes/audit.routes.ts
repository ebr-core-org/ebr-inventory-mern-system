import { Router } from 'express';
import { listAuditLog, listAuditFacets } from '../controllers/audit.controller';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

// Read-only: there is no way to change or delete audit log entries.
router.use(requireAuth, requireRole('admin'));
router.get('/', listAuditLog);
router.get('/facets', listAuditFacets);

export = router;
