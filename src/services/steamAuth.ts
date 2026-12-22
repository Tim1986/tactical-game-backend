/**
 * Steam sign-in + Steam purchase -> full_unlock (STEAM_AUTH.md).
 *
 * Flow: the Electron client calls steamworks.js getAuthSessionTicket(), hex-encodes it and POSTs it to
 * /auth/steam. We verify it with Valve (ISteamUserAuth/AuthenticateUserTicket), find-or-create the
 * Edenmar account linked to that steamid, sync the full_unlock entitlement from Valve's ownership
 * record (ISteamUser/CheckAppOwnership), and return the normal token pair.
 *
 * Fail closed: the route is 404 unless STEAM_AUTH_ENABLED=1, and 503 if STEAM_APP_ID or
 * STEAM_PUBLISHER_KEY is missing. Valve is never trusted on a non-"OK" or malformed answer.
 */

export const STEAM_PRODUCT_ID = 'full_unlock';
/** Auto-created Steam accounts get steam_<steamid> + this suffix (reserved TLD, never deliverable). */
export const STEAM_PLACEHOLDER_EMAIL_SUFFIX = '@steam.edenmar.invalid';
/** Must match the identity string the client passes to getAuthSessionTicket / GetAuthTicketForWebApi. */
export const STEAM_TICKET_IDENTITY = 'edenmar';
const API_BASE = 'https://partner.steam-api.com';
const TIMEOUT_MS = 5000;

export function steamAuthEnabled(): boolean { return process.env.STEAM_AUTH_ENABLED === '1'; }

/**
 * appId = the paid game. demoAppId (STEAM_DEMO_APP_ID, optional) = the free demo, a separate Steam app.
 * A demo ticket SIGNS IN (and can link) but NEVER grants or revokes full_unlock: only appId ownership does.
 */
export interface SteamConfig { appId: string; publisherKey: string; demoAppId?: string }
export function steamConfig(): SteamConfig | null {
  const appId = process.env.STEAM_APP_ID?.trim();
  const publisherKey = process.env.STEAM_PUBLISHER_KEY?.trim();
  if (!appId || !/^\d+$/.test(appId) || !publisherKey) return null;
  const demo = process.env.STEAM_DEMO_APP_ID?.trim();
  const demoAppId = demo && /^\d+$/.test(demo) && demo !== appId ? demo : undefined;
  return demoAppId ? { appId, publisherKey, demoAppId } : { appId, publisherKey };
}



export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class SteamVerifyError extends Error {
  constructor(message: string, readonly kind: 'rejected' | 'unavailable') { super(message); this.name = 'SteamVerifyError'; }
}

async function getJson(fetchImpl: FetchLike, url: string): Promise<unknown> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { signal: ctl.signal });
    if (res.status === 403) throw new SteamVerifyError('Steam rejected the publisher key', 'unavailable');
    if (!res.ok) throw new SteamVerifyError(`Steam HTTP ${res.status}`, 'unavailable');
    return await res.json();
  } catch (err) {
    if (err instanceof SteamVerifyError) throw err;
    throw new SteamVerifyError('Steam unreachable', 'unavailable');
  } finally { clearTimeout(timer); }
}

export interface VerifiedTicket {
  steamId: string; ownerSteamId: string; vacBanned: boolean; publisherBanned: boolean;
  /** True when the ticket was issued for the demo app: sign-in only, never an unlock. */
  demo: boolean;
}

const STEAMID_RE = /^\d{17}$/;

/**
 * Tickets are app-specific. Try the paid app first; if Valve rejects it and a demo app is configured,
 * try the demo app (an outage is never retried as demo).
 */
export async function verifyTicket(ticketHex: string, cfg: SteamConfig, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<VerifiedTicket> {
  try {
    return await verifyTicketFor(ticketHex, cfg.appId, false, cfg, fetchImpl);
  } catch (err) {
    if (!cfg.demoAppId || !(err instanceof SteamVerifyError) || err.kind !== 'rejected') throw err;
    return verifyTicketFor(ticketHex, cfg.demoAppId, true, cfg, fetchImpl);
  }
}

async function verifyTicketFor(ticketHex: string, appId: string, demo: boolean, cfg: SteamConfig, fetchImpl: FetchLike): Promise<VerifiedTicket> {
  const url = `${API_BASE}/ISteamUserAuth/AuthenticateUserTicket/v1/?key=${encodeURIComponent(cfg.publisherKey)}`
    + `&appid=${appId}&ticket=${ticketHex}&identity=${STEAM_TICKET_IDENTITY}`;
  const body = await getJson(fetchImpl, url) as { response?: { params?: Record<string, unknown>; error?: unknown } };
  const p = body?.response?.params;
  if (!p || p.result !== 'OK' || typeof p.steamid !== 'string' || !STEAMID_RE.test(p.steamid)) {
    throw new SteamVerifyError('Steam ticket rejected', 'rejected');
  }
  const owner = typeof p.ownersteamid === 'string' && STEAMID_RE.test(p.ownersteamid) ? p.ownersteamid : p.steamid;
  return { steamId: p.steamid, ownerSteamId: owner, vacBanned: p.vacbanned === true, publisherBanned: p.publisherbanned === true, demo };
}

/** True only when this steamid owns the PAID app itself (never the demo) (a family-shared borrower does not count). */
export async function checkOwnsApp(steamId: string, cfg: SteamConfig, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<boolean> {
  const url = `${API_BASE}/ISteamUser/CheckAppOwnership/v4/?key=${encodeURIComponent(cfg.publisherKey)}&steamid=${steamId}&appid=${cfg.appId}`;
  const body = await getJson(fetchImpl, url) as { appownership?: { ownsapp?: unknown; ownersteamid?: unknown; result?: unknown } };
  const o = body?.appownership;
  if (!o || (o.result !== undefined && o.result !== 'OK')) throw new SteamVerifyError('Steam ownership check failed', 'unavailable');
  return o.ownsapp === true && (o.ownersteamid === undefined || o.ownersteamid === steamId);
}

// ---- repository seam (real impl in src/db/steamRepo.ts; tests mock this) -------------------
export interface SteamAccount { id: string; username: string; email: string; elo: number; accountLevel: number; tokenVersion: number }
export interface SteamRepo {
  findBySteamId(steamId: string): Promise<SteamAccount | null>;
  /** Creates the user + default team + steam_accounts link. Returns the existing account if a race already linked it. */
  createForSteamId(steamId: string): Promise<SteamAccount>;
  touchLink(steamId: string): Promise<void>;
  /**
   * Grant full_unlock with source 'steam' and stamp checked_at. Idempotent. A live apple/google/qa/gift row is
   * left alone; a REVOKED row of another source is taken over as a new steam grant (source becomes 'steam'),
   * never revived under its old source.
   */
  grantSteamUnlock(userId: string, appId: string, steamId: string): Promise<void>;
  /** Revoke only a steam-sourced grant (refund). Never touches apple/google/qa/gift rows. */
  revokeSteamUnlock(userId: string): Promise<void>;
  /** Steam link already held by this Edenmar user, if any. */
  steamIdForUser(userId: string): Promise<string | null>;
  /** True when the account is an auto-created Steam_ account (placeholder email) with no matches played. */
  isDisposableSteamAccount(userId: string): Promise<boolean>;
  /** Moves the steam_accounts row and all live entitlements from one user to another (one transaction). */
  moveSteamLink(steamId: string, fromUserId: string, toUserId: string): Promise<void>;
  /** May reject with a Postgres unique violation (code 23505) when a concurrent request linked first. */
  insertLink(steamId: string, userId: string): Promise<void>;
  /** The live steam-sourced full_unlock row for this user if its last Valve check is older than maxAgeMs (or never). */
  staleSteamUnlock(userId: string, maxAgeMs: number): Promise<{ steamId: string } | null>;
  /** Record a successful ownership re-check (checked_at = now). */
  markSteamChecked(userId: string): Promise<void>;
  /** True when the account still has the placeholder email (no usable email + password yet). */
  isSteamOnlyAccount(userId: string): Promise<boolean>;
  /** Sets email + password hash on a Steam-only account. false = not Steam-only (nothing changed). Throws ConflictError on a taken email. */
  setCredentials(userId: string, email: string, passwordHash: string): Promise<boolean>;
  /** Support: removes the steamid link. Returns the user it was on, or null. */
  unlinkSteam(steamId: string): Promise<string | null>;
}

/** Re-check steam-sourced unlocks this often (P1-4: a refund must reach the phone without reopening Steam). */
export const STEAM_RECHECK_MS = 24 * 60 * 60 * 1000;

const isUniqueViolation = (err: unknown): err is { code: string; constraint?: string } =>
  typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';

export class SteamLinkError extends Error {
  constructor(readonly code: 'STEAM_ALREADY_LINKED' | 'ACCOUNT_HAS_OTHER_STEAM' | 'NOT_STEAM_ONLY' | 'STEAM_MISMATCH', message: string) { super(message); this.name = 'SteamLinkError'; }
}

export interface SteamLinkResult { steamId: string; merged: boolean; ownsGame: boolean | null }

/** Link the Steam account in the ticket to an already signed-in Edenmar user. */
export async function linkSteam(userId: string, ticketHex: string, cfg: SteamConfig, repo: SteamRepo, fetchImpl?: FetchLike): Promise<SteamLinkResult> {
  const t = await verifyTicket(ticketHex, cfg, fetchImpl);
  if (t.publisherBanned) throw new SteamVerifyError('Steam account banned for this game', 'rejected');
  const mine = await repo.steamIdForUser(userId);
  if (mine && mine !== t.steamId) throw new SteamLinkError('ACCOUNT_HAS_OTHER_STEAM', 'This account is already linked to a different Steam account.');
  let merged = false;
  if (!mine) {
    const other = await repo.findBySteamId(t.steamId);
    if (other && other.id !== userId) {
      if (!(await repo.isDisposableSteamAccount(other.id))) {
        throw new SteamLinkError('STEAM_ALREADY_LINKED', 'That Steam account is already linked to another Edenmar account.');
      }
      await repo.moveSteamLink(t.steamId, other.id, userId);
      merged = true;
    } else if (!other) {
      try {
        await repo.insertLink(t.steamId, userId);
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        // Lost a race with a concurrent link/sign-in: report it as a conflict, not a 500.
        const winner = await repo.findBySteamId(t.steamId);
        if (winner?.id !== userId) {
          if (winner) throw new SteamLinkError('STEAM_ALREADY_LINKED', 'That Steam account is already linked to another Edenmar account.');
          throw new SteamLinkError('ACCOUNT_HAS_OTHER_STEAM', 'This account is already linked to a different Steam account.');
        }
      }
    }
  }
  const ownsGame = await syncUnlock(userId, t, cfg, repo, fetchImpl);
  return { steamId: t.steamId, merged, ownsGame };
}

/** Ownership -> full_unlock. Demo tickets never touch the unlock (ownsGame null). Outage: null, nothing changes. */
async function syncUnlock(userId: string, t: VerifiedTicket, cfg: SteamConfig, repo: SteamRepo, fetchImpl?: FetchLike): Promise<boolean | null> {
  if (t.demo) return null;
  let ownsGame: boolean | null = null;
  try { ownsGame = await checkOwnsApp(t.steamId, cfg, fetchImpl); } catch { ownsGame = null; }
  if (ownsGame === true) await repo.grantSteamUnlock(userId, cfg.appId, t.steamId);
  else if (ownsGame === false) await repo.revokeSteamUnlock(userId);
  return ownsGame;
}

/**
 * P1-4: re-check a steam-sourced unlock against Valve when it is older than STEAM_RECHECK_MS, so a Steam refund
 * also locks the phone copy. Needs only the steamid (no ticket). Lost ownership revokes; an outage changes nothing.
 * Returns 'revoked' | 'confirmed' | 'skipped'.
 */
export async function recheckSteamUnlock(userId: string, cfg: SteamConfig, repo: SteamRepo, fetchImpl?: FetchLike, maxAgeMs = STEAM_RECHECK_MS): Promise<'revoked' | 'confirmed' | 'skipped'> {
  const stale = await repo.staleSteamUnlock(userId, maxAgeMs);
  if (!stale) return 'skipped';
  let owns: boolean;
  try { owns = await checkOwnsApp(stale.steamId, cfg, fetchImpl); } catch { return 'skipped'; }
  if (owns) { await repo.markSteamChecked(userId); return 'confirmed'; }
  await repo.revokeSteamUnlock(userId);
  return 'revoked';
}

export interface SteamSignInResult { account: SteamAccount; created: boolean; ownsGame: boolean | null }

export async function signInWithSteam(ticketHex: string, cfg: SteamConfig, repo: SteamRepo, fetchImpl?: FetchLike): Promise<SteamSignInResult> {
  const t = await verifyTicket(ticketHex, cfg, fetchImpl);
  if (t.publisherBanned) throw new SteamVerifyError('Steam account banned for this game', 'rejected');
  let account = await repo.findBySteamId(t.steamId);
  const created = !account;
  if (!account) account = await repo.createForSteamId(t.steamId);
  else await repo.touchLink(t.steamId);

  // Entitlement sync. An ownership-check outage must not block sign-in: ownsGame=null, nothing changes.
  const ownsGame = await syncUnlock(account.id, t, cfg, repo, fetchImpl);
  return { account, created, ownsGame };
}

/**
 * P1-5: a Steam-only account (placeholder email) proves it is the caller with a FRESH ticket for the steamid it is
 * linked to; used in place of the password for account deletion. Throws SteamLinkError NOT_STEAM_ONLY (the account
 * has a real password: use it) or STEAM_MISMATCH (ticket is for another Steam account), SteamVerifyError on a bad ticket.
 */
export async function verifySteamOwnerForDelete(userId: string, ticketHex: string, cfg: SteamConfig, repo: SteamRepo, fetchImpl?: FetchLike): Promise<string> {
  if (!(await repo.isSteamOnlyAccount(userId))) throw new SteamLinkError('NOT_STEAM_ONLY', 'This account has a password. Use it to delete the account.');
  const t = await verifyTicket(ticketHex, cfg, fetchImpl);
  const mine = await repo.steamIdForUser(userId);
  if (!mine || mine !== t.steamId) throw new SteamLinkError('STEAM_MISMATCH', 'That Steam account is not linked to this account.');
  return t.steamId;
}

/** Support unlink (STEAM_AUTH.md "Support: unlink"). steamid must be the 17-digit SteamID64. */
export async function supportUnlinkSteam(steamId: string, repo: SteamRepo): Promise<string | null> {
  if (!/^\d{17}$/.test(steamId)) throw new Error('steamid must be 17 digits');
  return repo.unlinkSteam(steamId);
}
