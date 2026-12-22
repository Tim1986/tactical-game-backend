import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { query, withTransaction } from '../db/pool.js';
import { sendSuccess, Errors } from '../utils/response.js';
import { parseProgress, mergeProgress, readStored, emptyProgress } from '../services/campaignProgress.js';

/**
 * Campaign progress on the account (AUD-A22). 404 unless CAMPAIGN_PROGRESS_SYNC=1 (default OFF).
 *
 * GET /progress   the merged document for this account (empty document when none yet)
 * PUT /progress   body = the client's document; the server MERGES it into what it holds (never replaces)
 *                 and returns the merged result, which the client merges back into its local store.
 */
export function progressSyncEnabled(): boolean { return process.env.CAMPAIGN_PROGRESS_SYNC === '1'; }

/** The app-wide parser allows 100kb; this route caps its own body lower. */
export const PROGRESS_MAX_BYTES = 32 * 1024;

export const progressRouter = Router();
progressRouter.use((req, res, next) => {
  if (!progressSyncEnabled()) { res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }); return; }
  next();
});
progressRouter.use(requireAuth);

progressRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  const { rows } = await query<{ data: unknown }>('SELECT data FROM campaign_progress WHERE user_id = $1', [req.user!.id]);
  sendSuccess(res, { progress: rows[0] ? readStored(rows[0].data) : emptyProgress() });
});

progressRouter.put('/', async (req: Request, res: Response): Promise<void> => {
  if (Buffer.byteLength(JSON.stringify(req.body ?? {})) > PROGRESS_MAX_BYTES) {
    res.status(413).json({ success: false, error: { code: 'PAYLOAD_TOO_LARGE', message: 'Progress document too large' } }); return;
  }
  const incoming = parseProgress((req.body ?? {}).progress);
  if (!incoming) { Errors.validation(res, 'progress'); return; }
  const merged = await withTransaction(async (c) => {
    // Row lock so two devices pushing at once both land (the second merges onto the first).
    await c.query(
      `INSERT INTO campaign_progress (user_id, data) VALUES ($1, '{}'::jsonb) ON CONFLICT (user_id) DO NOTHING`,
      [req.user!.id]);
    const { rows } = await c.query<{ data: unknown }>('SELECT data FROM campaign_progress WHERE user_id = $1 FOR UPDATE', [req.user!.id]);
    const out = mergeProgress(readStored(rows[0]?.data), incoming);
    await c.query('UPDATE campaign_progress SET data = $2, updated_at = NOW() WHERE user_id = $1', [req.user!.id, JSON.stringify(out)]);
    return out;
  });
  sendSuccess(res, { progress: merged });
});
