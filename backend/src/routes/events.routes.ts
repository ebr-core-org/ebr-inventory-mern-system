import { Router } from 'express';
import { streamEvents } from '../controllers/events.controller';
import { requireAuth, resolveCostCenter } from '../middleware/auth';

const router = Router();

// Everyone signed in; each event only goes to the roles and cost center allowed to see it (events.service.js).
router.get('/', requireAuth, resolveCostCenter, streamEvents);

export = router;
