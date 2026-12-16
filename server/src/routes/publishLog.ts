import { Router } from 'express';
import { listPublishLog } from '../controllers/publishLogController';
import { requireAuth } from '../middleware/auth';

const router = Router();

// Publish log route
// The web address for the Published tab. A login is needed.
router.get('/', requireAuth, listPublishLog);

export default router;
