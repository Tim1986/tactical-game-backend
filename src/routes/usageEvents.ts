import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { query } from '../db/pool.js';
import { sendSuccess, Errors } from '../utils/response.js';

/**
 * POST /events — anonymous usage counters from the app (mobile docs/agents/USAGE_COUNTERS.md).
 *
 * Deliberately anonymous: the route never reads the Authorization header, never stores the IP,
 * and only accepts event names on the allowlist below with small flat props. Unknown events are
 * dropped (not rejected) so an older server keeps accepting a newer app's batches.
 */
export const USAGE_EVENTS = [
  'first_open', 'app_open', 'tutorial_step', 'first_match', 'match_finished',
  'campaign_level_start', 'campaign_level_clear', 'puzzle_played', 'team_saved',
  'units_opened', 'paywall_reached', 'rating_prompt_shown', 'rating_prompt_answered',
  'reminder_optin', 'counters_opt_out',
] as const;
const ALLOWED = new Set<string>(USAGE_EVENTS);
export const MAX_BATCH = 50;
const MAX_PROPS = 8;
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;

type Prop = string | number | boolean;
function cleanProps(p: unknown): Record<string, Prop> | null {
  if (p === undefined || p === null) return {};
  if (typeof p !== 'object' || Array.isArray(p)) return null;
  const out: Record<string, Prop> = {};
  const entries = Object.entries(p as Record<string, unknown>);
  if (entries.length > MAX_PROPS) return null;
  for (const [k, v] of entries) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(k)) return null;
    if (typeof v === 'string') { if (v.length > 64) return null; out[k] = v; }
    else if (typeof v === 'number') { if (!Number.isFinite(v)) return null; out[k] = v; }
    else if (typeof v === 'boolean') out[k] = v;
    else return null;
  }
  return out;
}

export const usageEventsRouter = Router();
usageEventsRouter.use(rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false }));

usageEventsRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  const body = req.body as { installId?: unknown; appVersion?: unknown; platform?: unknown; events?: unknown };
  if (typeof body?.installId !== 'string' || !ID_RE.test(body.installId)) { Errors.validation(res, 'installId'); return; }
  if (!Array.isArray(body.events) || body.events.length === 0 || body.events.length > MAX_BATCH) { Errors.validation(res, 'events'); return; }
  const appVersion = typeof body.appVersion === 'string' ? body.appVersion.slice(0, 24) : null;
  const platform = typeof body.platform === 'string' ? body.platform.slice(0, 12) : null;
  const now = Date.now();
  const rows: Array<[string, string, string, string | null, string | null, string]> = [];
  for (const e of body.events as Array<{ name?: unknown; at?: unknown; props?: unknown }>) {
    if (!e || typeof e.name !== 'string' || !ALLOWED.has(e.name)) continue;
    const props = cleanProps(e.props);
    if (!props) continue;
    // Clamp the client clock: nothing from the future, nothing older than 30 days.
    const at = typeof e.at === 'number' && e.at <= now + 60_000 && e.at >= now - 30 * 86_400_000 ? e.at : now;
    rows.push([body.installId, e.name, JSON.stringify(props), appVersion, platform, new Date(at).toISOString()]);
  }
  if (rows.length > 0) {
    const values = rows.map((_, i) => {
      const b = i * 6;
      return `($${b + 1}, $${b + 2}, $${b + 3}::jsonb, $${b + 4}, $${b + 5}, $${b + 6})`;
    }).join(', ');
    await query(`INSERT INTO usage_events (install_id, event, props, app_version, platform, occurred_at) VALUES ${values}`, rows.flat());
  }
  sendSuccess(res, { accepted: rows.length });
});
