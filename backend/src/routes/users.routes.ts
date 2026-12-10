import { Router } from 'express';
import { listUsers, createUser, updateUser } from '../controllers/users.controller';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

router.use(requireAuth, requireRole('admin'));
router.get('/', listUsers);
router.post('/', createUser);
router.patch('/:id', updateUser);

export = router;
