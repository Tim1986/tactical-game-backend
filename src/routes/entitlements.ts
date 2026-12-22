import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { query } from '../db/pool.js';
import { sendSuccess, Errors } from '../utils/response.js';
import { steamAuthEnabled, steamConfig, recheckSteamUnlock } from '../services/steamAuth.js';
import { steamRepo } from '../db/steamRepo.js';
import { captureError } from '../observability/sentry.js';

/**
 * Store-agnostic ownership record (mobile docs/agents/PURCHASES.md).
 *
 * GET  /entitlements           what this account owns (restore = call this again after sign-in)
 * POST /entitlements/qa-grant  QA-only grant/revoke; 404 unless QA_ENTITLEMENT_GRANTS=1 on the server
 * POST /entitlements/verify    placeholder for store receipt verification; 501 until a store is connected
 *
 * Product ids are validated by shape only: the catalogue lives in the app and prices in the stores.
 */
const PRODUCT_RE = /^[a-z0-9_.]{1,64}$/;

export function qaGrantsEnabled(): boolean { return process.env.QA_ENTITLEMENT_GRANTS === '1'; }

export const entitlementRouter = Router();
entitlementRouter.use(requireAuth);

entitlementRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  // P1-4: a stale steam grant is re-checked with Valve first, so a Steam refund reaches the phone copy.
  // Never blocks the list: any failure keeps the stored state.
  const cfg = steamAuthEnabled() ? steamConfig() : null;
  if (cfg) {
    try { await recheckSteamUnlock(req.user!.id, cfg, steamRepo); }
    catch (err) { captureError(err, { where: 'entitlements.steamRecheck' }); }
  }
  const { rows } = await query<{ product_id: string; source: string; granted_at: string }>(
    'SELECT product_id, source, granted_at FROM entitlements WHERE user_id = $1 AND revoked_at IS NULL ORDER BY granted_at',
    [req.user!.id],
  );
  sendSuccess(res, { entitlements: rows.map(r => ({ productId: r.product_id, source: r.source, grantedAt: r.granted_at })) });
});

entitlementRouter.post('/qa-grant', async (req: Request, res: Response): Promise<void> => {
  if (!qaGrantsEnabled()) { res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }); return; }
  const { productId, revoke } = (req.body ?? {}) as { productId?: unknown; revoke?: unknown };
  if (typeof productId !== 'string' || !PRODUCT_RE.test(productId)) { Errors.validation(res, 'productId'); return; }
  if (revoke === true) {
    await query('UPDATE entitlements SET revoked_at = NOW() WHERE user_id = $1 AND product_id = $2', [req.user!.id, productId]);
  } else {
    await query(
      `INSERT INTO entitlements (user_id, product_id, source) VALUES ($1, $2, 'qa')
       ON CONFLICT (user_id, product_id) DO UPDATE SET revoked_at = NULL`,
      [req.user!.id, productId],
    );
  }
  sendSuccess(res, { productId, owned: revoke !== true });
});

entitlementRouter.post('/verify', (_req: Request, res: Response): void => {
  res.status(501).json({ success: false, error: { code: 'STORE_NOT_CONNECTED', message: 'Purchases are not available yet.' } });
});
