import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { isReservedUsername } from '../utils/username.js';
import * as userService from '../services/userService.js';
import { requireAuth } from '../middleware/auth.js';
import { sendSuccess, sendError, Errors } from '../utils/response.js';
import { steamAuthEnabled, steamConfig, verifySteamOwnerForDelete, SteamVerifyError, SteamLinkError } from '../services/steamAuth.js';
import { steamRepo } from '../db/steamRepo.js';
import { guardUuidParams } from '../middleware/uuidParams.js';

export const userRouter = Router();
guardUuidParams(userRouter, 'id'); // AUD-A29: bad ids answer 400, not a pg 500

// All user routes require authentication
userRouter.use(requireAuth);

// Account deletion re-verifies the password, so throttle it like an auth route
// to prevent brute-forcing via this endpoint.
const deleteAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts, please try again later' } },
});

// P1-5: a Steam-only account has no usable password, so it confirms with a FRESH Steam ticket instead.
const DeleteMeSchema = z.union([
  z.object({ password: z.string().min(1, 'Password is required') }),
  z.object({ steamTicket: z.string().regex(/^[0-9a-fA-F]{16,4096}$/, 'Invalid ticket') }),
]);

const UpdateMeSchema = z.object({
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(20, 'Username must be at most 20 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores')
    .refine((n) => !isReservedUsername(n), 'That username is not available')
    .optional(),
});

// ---------------------------------------------------------------
// GET /users/me
// ---------------------------------------------------------------
userRouter.get('/me', async (req: Request, res: Response): Promise<void> => {
  const user = await userService.getMe(req.user!.id);
  if (!user) {
    Errors.notFound(res, 'User');
    return;
  }
  sendSuccess(res, user);
});

// ---------------------------------------------------------------
// PUT /users/me
// ---------------------------------------------------------------
userRouter.put('/me', async (req: Request, res: Response): Promise<void> => {
  const parsed = UpdateMeSchema.safeParse(req.body);
  if (!parsed.success) {
    Errors.validation(res, 'Invalid update data', parsed.error.flatten());
    return;
  }

  if (!parsed.data.username) {
    Errors.validation(res, 'At least one field must be provided');
    return;
  }

  try {
    await userService.updateUsername(req.user!.id, parsed.data.username);
    const updated = await userService.getMe(req.user!.id);
    sendSuccess(res, updated);
  } catch (err) {
    if (err instanceof userService.UsernameConflictError) {
      Errors.conflict(res, err.message);
      return;
    }
    throw err;
  }
});

// ---------------------------------------------------------------
// DELETE /users/me  — permanently delete the authenticated account
// Body: { password }. Re-auth required.
// ---------------------------------------------------------------
userRouter.delete('/me', deleteAccountLimiter, async (req: Request, res: Response): Promise<void> => {
  const parsed = DeleteMeSchema.safeParse(req.body);
  if (!parsed.success) {
    Errors.validation(res, 'Password is required', parsed.error.flatten());
    return;
  }

  if ('steamTicket' in parsed.data) {
    if (!steamAuthEnabled()) { sendError(res, 404, 'NOT_FOUND', 'Not found'); return; }
    const cfg = steamConfig();
    if (!cfg) { sendError(res, 503, 'STEAM_NOT_CONFIGURED', 'Steam sign-in is not available.'); return; }
    try {
      await verifySteamOwnerForDelete(req.user!.id, parsed.data.steamTicket, cfg, steamRepo);
      await userService.deleteAccountVerified(req.user!.id);
      sendSuccess(res, { message: 'Account deleted' });
    } catch (err) {
      if (err instanceof SteamLinkError) { sendError(res, err.code === 'NOT_STEAM_ONLY' ? 409 : 403, err.code, err.message); return; }
      if (err instanceof SteamVerifyError) {
        if (err.kind === 'rejected') sendError(res, 401, 'STEAM_TICKET_REJECTED', 'Steam sign-in failed.');
        else sendError(res, 503, 'STEAM_UNAVAILABLE', 'Steam is not responding. Try again.');
        return;
      }
      if (err instanceof userService.AccountDeletionAuthError) { sendError(res, 401, 'UNAUTHORIZED', 'Account not found'); return; }
      throw err;
    }
    return;
  }

  try {
    await userService.deleteAccount(req.user!.id, parsed.data.password);
    sendSuccess(res, { message: 'Account deleted' });
  } catch (err) {
    if (err instanceof userService.AccountDeletionAuthError) {
      sendError(res, 401, 'INVALID_PASSWORD', 'Password is incorrect');
      return;
    }
    throw err;
  }
});

// ---------------------------------------------------------------
// GET /users/:id/profile  (public)
// ---------------------------------------------------------------
userRouter.get('/:id/profile', async (req: Request, res: Response): Promise<void> => {
  const profile = await userService.getPublicProfile(req.params.id);
  if (!profile) {
    Errors.notFound(res, 'User');
    return;
  }
  sendSuccess(res, profile);
});
