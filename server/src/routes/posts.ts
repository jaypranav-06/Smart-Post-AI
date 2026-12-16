import { Router } from 'express';
import { checkPostTone, getBestTimes, createPost, generatePosts, getPosts, getStats, deletePost } from '../controllers/postController';
import { requireAuth } from '../middleware/auth';
import { validateIdParam } from '../middleware/validateId';

const router = Router();

// Malformed ids answer 404 instead of reaching the database
router.param('id', validateIdParam);

router.use(requireAuth);

router.post('/', createPost);
router.post('/generate', generatePosts);
router.post('/tone', checkPostTone);
router.get('/stats', getStats);
router.get('/best-times', getBestTimes);
router.get('/', getPosts);
router.delete('/:id', deletePost);

export default router;
