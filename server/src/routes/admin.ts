import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireAdmin } from '../middleware/admin';
import { getStats, getUsers, createUser, updateUser, deleteUser } from '../controllers/adminController';
import { validateIdParam } from '../middleware/validateId';

const router = Router();

// Malformed ids answer 404 instead of reaching the database
router.param('id', validateIdParam);

router.use(requireAuth, requireAdmin);

router.get('/stats', getStats);
router.get('/users', getUsers);
router.post('/users', createUser);
router.patch('/users/:id', updateUser);
router.delete('/users/:id', deleteUser);

export default router;
