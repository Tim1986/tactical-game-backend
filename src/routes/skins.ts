import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { sendSuccess } from '../utils/response.js';
import { getSkinEarning } from '../services/skinEarnService.js';

/**
 * GET /skins/earned  online-play skin progress for this account (MODEL-9):
 * { matchesPerSkin, countedMatches, perClass: { <classSlug>: { counted, earned, nextIn } } }.
 * The app maps `earned` to concrete skins (it knows which art exists).
 */
export const skinRouter = Router();
skinRouter.use(requireAuth);

skinRouter.get('/earned', async (req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await getSkinEarning(req.user!.id));
});
