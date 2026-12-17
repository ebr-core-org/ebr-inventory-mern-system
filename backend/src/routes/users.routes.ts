import { Router } from 'express';
import { listUsers, createUser, updateUser, unlockUser } from '../controllers/users.controller';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

router.use(requireAuth, requireRole('admin'));
router.get('/', listUsers);
router.post('/', createUser);
router.patch('/:id', updateUser);
router.post('/:id/unlock', unlockUser);

export = router;
