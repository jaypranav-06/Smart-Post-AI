import { Router } from 'express';
import { createScheduledPost, getScheduledPosts, updateScheduledPost, deleteScheduledPost } from '../controllers/scheduledPostController';
import { requireAuth } from '../middleware/auth';
import { validateIdParam } from '../middleware/validateId';

const router = Router();

// Malformed ids answer 404 instead of reaching the database
router.param('id', validateIdParam);

router.use(requireAuth);

router.post('/', createScheduledPost);
router.get('/', getScheduledPosts);
router.patch('/:id', updateScheduledPost);
router.delete('/:id', deleteScheduledPost);

export default router;
