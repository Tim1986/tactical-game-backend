import { Router, Request, Response } from 'express';
import { z } from 'zod';
import * as matchmakingService from '../services/matchmakingService.js';
import { requireAuth } from '../middleware/auth.js';
import { sendSuccess, Errors } from '../utils/response.js';

export const matchmakingRouter = Router();
matchmakingRouter.use(requireAuth);

// M9: the queue's app_version comes from the X-App-Version header (what the
// gate sees); the body field is a fallback for clients that do not send it.
const EnterQueueSchema = z.object({ teamId: z.string().uuid('Invalid team ID'), appVersion: z.string().optional() });

matchmakingRouter.post('/queue', async (req: Request, res: Response): Promise<void> => {
  const parsed = EnterQueueSchema.safeParse(req.body);
  if (!parsed.success) { Errors.validation(res, 'Invalid queue data', parsed.error.flatten()); return; }
  try {
    const result = await matchmakingService.enterQueue(req.user!.id, parsed.data.teamId, req.get('X-App-Version') ?? parsed.data.appVersion);
    sendSuccess(res, { message: 'Entered matchmaking queue', position: result.position }, 201);
  } catch (err) {
    if (err instanceof matchmakingService.AlreadyInQueueError) { Errors.conflict(res, err.message); return; }
    if (err instanceof matchmakingService.TeamNotFoundError) { Errors.notFound(res, 'Team'); return; }
    throw err;
  }
});

matchmakingRouter.delete('/queue', async (req: Request, res: Response): Promise<void> => {
  try {
    await matchmakingService.leaveQueue(req.user!.id);
    sendSuccess(res, { message: 'Left matchmaking queue' });
  } catch (err) {
    if (err instanceof matchmakingService.NotInQueueError) { Errors.notFound(res, 'Queue entry'); return; }
    throw err;
  }
});

matchmakingRouter.get('/queue', async (req: Request, res: Response): Promise<void> => {
  const status = await matchmakingService.getQueueStatus(req.user!.id);
  sendSuccess(res, status);
});

// M4: POST /challenge removed — the app uses /challenges (consent flow).
