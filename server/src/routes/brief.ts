import { Router } from 'express';
import { createBrief, getBriefs, updateBrief, deleteBrief } from '../controllers/briefController';
import { requireAuth } from '../middleware/auth';
import { validateIdParam } from '../middleware/validateId';

const router = Router();

// Malformed ids answer 404 instead of reaching the database
router.param('id', validateIdParam);

// All brief routes require authentication
router.use(requireAuth);

router.post('/', createBrief);
router.get('/', getBriefs);
router.put('/:id', updateBrief);
router.delete('/:id', deleteBrief);

export default router;
