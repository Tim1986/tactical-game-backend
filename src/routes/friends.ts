import { Router, Request, Response, RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import * as friends from '../services/friendService.js';
import { requireAuth } from '../middleware/auth.js';
import { sendSuccess, sendError, Errors } from '../utils/response.js';

/** Control characters (incl. newlines/tabs) are stripped; trimmed; empty -> null. */
export function cleanLabel(v: string | null): string | null {
  if (v === null) return null;
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, '').trim();
  return s.length === 0 ? null : s;
}
const label = (max: number) => z.union([z.string().max(1000), z.null()]).optional()
  .transform((v) => (v === undefined ? undefined : cleanLabel(v)))
  .refine((v) => v === undefined || v === null || [...v].length <= max, { message: `At most ${max} characters` });

const USERNAME = z.string().min(3).max(20).regex(/^[a-zA-Z0-9_]+$/);
const SendSchema = z.union([
  z.object({ username: USERNAME }).strict(),
  z.object({ userId: z.string().uuid() }).strict(),
  z.object({ linkToken: z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/) }).strict(),
]);
const LabelsSchema = z.object({ nickname: label(24), note: label(120) }).strict();
const BlockSchema = z.object({ userId: z.string().uuid() }).strict();
const SettingsSchema = z.object({
  showOnline: z.boolean().optional(),
  allowFriendRequests: z.boolean().optional(),
  challengePolicy: z.enum(['everyone', 'friends']).optional(),
}).strict();
const Uuid = z.string().uuid();
const LinkSchema = z.object({ rotate: z.boolean().optional() }).strict();

const RATE_BODY = { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' } };
function userLimiter(windowMs: number, max: number): RequestHandler {
  return rateLimit({
    windowMs, max, standardHeaders: true, legacyHeaders: false, message: RATE_BODY,
    keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
  });
}

function fail(res: Response, err: unknown): void {
  if (err instanceof friends.FriendError) { sendError(res, err.status, err.code, err.message); return; }
  throw err;
}

function uuidParam(req: Request, res: Response, name: string): string | null {
  const p = Uuid.safeParse(req.params[name]);
  if (!p.success) { Errors.validation(res, `Invalid ${name}`); return null; }
  return p.data;
}

/**
 * Friends router (FRIENDS_DESIGN.md section 5). Built per app so each app
 * instance gets fresh per-user limiter stores. All write limiters key on the
 * user id, not the IP.
 */
export function createFriendRouter(): Router {
  const r = Router();
  r.use(requireAuth);
  const sendPerMinute = userLimiter(60_000, 5);
  // N2: the 20/day cap counts only requests that went through, so typos do
  // not burn it; a looser 60/day cap on every attempt still bounds lookups.
  const sendPerDay = rateLimit({
    windowMs: 24 * 3_600_000, max: friends.LIMITS.requestsPerDay, standardHeaders: true, legacyHeaders: false,
    message: RATE_BODY, skipFailedRequests: true, keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
  });
  const lookupPerDay = userLimiter(24 * 3_600_000, 60);
  const write = userLimiter(60_000, 30);

  r.get('/', async (req, res) => { sendSuccess(res, await friends.listFriends(req.user!.id)); });
  r.get('/summary', async (req, res) => { sendSuccess(res, await friends.summary(req.user!.id)); });

  r.post('/requests', sendPerMinute, lookupPerDay, sendPerDay, async (req, res) => {
    const p = SendSchema.safeParse(req.body);
    if (!p.success) { Errors.validation(res, 'Send exactly one of username, userId or linkToken', p.error.flatten()); return; }
    try { sendSuccess(res, await friends.sendRequest(req.user!.id, p.data)); } catch (e) { fail(res, e); }
  });
  r.post('/requests/:id/accept', write, async (req, res) => {
    const id = uuidParam(req, res, 'id'); if (!id) return;
    try { sendSuccess(res, { status: 'accepted', ...(await friends.acceptRequest(id, req.user!.id)) }); } catch (e) { fail(res, e); }
  });
  r.post('/requests/:id/decline', write, async (req, res) => {
    const id = uuidParam(req, res, 'id'); if (!id) return;
    try { await friends.declineRequest(id, req.user!.id); sendSuccess(res, { status: 'declined' }); } catch (e) { fail(res, e); }
  });
  r.delete('/requests/:id', write, async (req, res) => {
    const id = uuidParam(req, res, 'id'); if (!id) return;
    try { await friends.cancelRequest(id, req.user!.id); sendSuccess(res, { status: 'cancelled' }); } catch (e) { fail(res, e); }
  });

  r.get('/recent-opponents', async (req, res) => {
    sendSuccess(res, { opponents: await friends.recentOpponents(req.user!.id) });
  });
  // N3: the 10/day cap is for rotating; plain "Share my friend link" gets 60/day.
  const rotatePerDay = userLimiter(24 * 3_600_000, 10);
  const sharePerDay = userLimiter(24 * 3_600_000, 60);
  const linkLimiter: RequestHandler = (req, res, next) =>
    (req.body?.rotate === true ? rotatePerDay : sharePerDay)(req, res, next);
  r.post('/link', linkLimiter, async (req, res) => {
    const p = LinkSchema.safeParse(req.body ?? {});
    if (!p.success) { Errors.validation(res, 'Invalid body', p.error.flatten()); return; }
    try { sendSuccess(res, await friends.friendLink(req.user!.id, p.data.rotate === true)); } catch (e) { fail(res, e); }
  });

  r.get('/blocks', async (req, res) => { sendSuccess(res, { blocks: await friends.listBlocks(req.user!.id) }); });
  r.post('/blocks', write, async (req, res) => {
    const p = BlockSchema.safeParse(req.body);
    if (!p.success) { Errors.validation(res, 'userId required', p.error.flatten()); return; }
    try { await friends.block(req.user!.id, p.data.userId); sendSuccess(res, { blocked: true }); } catch (e) { fail(res, e); }
  });
  r.delete('/blocks/:userId', write, async (req, res) => {
    const id = uuidParam(req, res, 'userId'); if (!id) return;
    try { await friends.unblock(req.user!.id, id); sendSuccess(res, { blocked: false }); } catch (e) { fail(res, e); }
  });

  r.get('/settings', async (req, res) => {
    try { sendSuccess(res, await friends.getSettings(req.user!.id)); } catch (e) { fail(res, e); }
  });
  r.put('/settings', write, async (req, res) => {
    const p = SettingsSchema.safeParse(req.body);
    if (!p.success) { Errors.validation(res, 'Invalid settings', p.error.flatten()); return; }
    try { sendSuccess(res, await friends.updateSettings(req.user!.id, p.data)); } catch (e) { fail(res, e); }
  });

  // Keep /:userId routes last so /blocks, /settings, /summary match first.
  r.put('/:userId', write, async (req, res) => {
    const id = uuidParam(req, res, 'userId'); if (!id) return;
    const p = LabelsSchema.safeParse(req.body);
    if (!p.success) { Errors.validation(res, 'Nickname up to 24, note up to 120 characters', p.error.flatten()); return; }
    try { sendSuccess(res, await friends.editLabels(req.user!.id, id, p.data)); } catch (e) { fail(res, e); }
  });
  r.delete('/:userId', write, async (req, res) => {
    const id = uuidParam(req, res, 'userId'); if (!id) return;
    try { await friends.removeFriend(req.user!.id, id); sendSuccess(res, { removed: true }); } catch (e) { fail(res, e); }
  });
  return r;
}
