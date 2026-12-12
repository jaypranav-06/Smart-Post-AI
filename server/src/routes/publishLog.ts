import { Router } from 'express';
import { listPublishLog } from '../controllers/publishLogController';
import { requireAuth } from '../middleware/auth';

const router = Router();

router.get('/', requireAuth, listPublishLog);

export default router;
