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
/** Must match the identity string the client passes to getAuthSessionTicket / GetAuthTicketForWebApi. */
export const STEAM_TICKET_IDENTITY = 'edenmar';
const API_BASE = 'https://partner.steam-api.com';
const TIMEOUT_MS = 5000;

export function steamAuthEnabled(): boolean { return process.env.STEAM_AUTH_ENABLED === '1'; }

export interface SteamConfig { appId: string; publisherKey: string }
export function steamConfig(): SteamConfig | null {
  const appId = process.env.STEAM_APP_ID?.trim();
  const publisherKey = process.env.STEAM_PUBLISHER_KEY?.trim();
  if (!appId || !/^\d+$/.test(appId) || !publisherKey) return null;
  return { appId, publisherKey };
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

export interface VerifiedTicket { steamId: string; ownerSteamId: string; vacBanned: boolean; publisherBanned: boolean }

const STEAMID_RE = /^\d{17}$/;

export async function verifyTicket(ticketHex: string, cfg: SteamConfig, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<VerifiedTicket> {
  const url = `${API_BASE}/ISteamUserAuth/AuthenticateUserTicket/v1/?key=${encodeURIComponent(cfg.publisherKey)}`
    + `&appid=${cfg.appId}&ticket=${ticketHex}&identity=${STEAM_TICKET_IDENTITY}`;
  const body = await getJson(fetchImpl, url) as { response?: { params?: Record<string, unknown>; error?: unknown } };
  const p = body?.response?.params;
  if (!p || p.result !== 'OK' || typeof p.steamid !== 'string' || !STEAMID_RE.test(p.steamid)) {
    throw new SteamVerifyError('Steam ticket rejected', 'rejected');
  }
  const owner = typeof p.ownersteamid === 'string' && STEAMID_RE.test(p.ownersteamid) ? p.ownersteamid : p.steamid;
  return { steamId: p.steamid, ownerSteamId: owner, vacBanned: p.vacbanned === true, publisherBanned: p.publisherbanned === true };
}

/** True only when this steamid owns the app itself (a family-shared borrower does not count). */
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
  /** Grant (or un-revoke) full_unlock with source 'steam'. Idempotent. */
  grantSteamUnlock(userId: string, appId: string, steamId: string): Promise<void>;
  /** Revoke only a steam-sourced grant (refund). Never touches apple/google/qa/gift rows. */
  revokeSteamUnlock(userId: string): Promise<void>;
  /** Steam link already held by this Edenmar user, if any. */
  steamIdForUser(userId: string): Promise<string | null>;
  /** True when the account is an auto-created Steam_ account (placeholder email) with no matches played. */
  isDisposableSteamAccount(userId: string): Promise<boolean>;
  /** Moves the steam_accounts row and all live entitlements from one user to another (one transaction). */
  moveSteamLink(steamId: string, fromUserId: string, toUserId: string): Promise<void>;
  insertLink(steamId: string, userId: string): Promise<void>;
}

export class SteamLinkError extends Error {
  constructor(readonly code: 'STEAM_ALREADY_LINKED' | 'ACCOUNT_HAS_OTHER_STEAM', message: string) { super(message); this.name = 'SteamLinkError'; }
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
      await repo.insertLink(t.steamId, userId);
    }
  }
  let ownsGame: boolean | null = null;
  try { ownsGame = await checkOwnsApp(t.steamId, cfg, fetchImpl); } catch { ownsGame = null; }
  if (ownsGame === true) await repo.grantSteamUnlock(userId, cfg.appId, t.steamId);
  else if (ownsGame === false) await repo.revokeSteamUnlock(userId);
  return { steamId: t.steamId, merged, ownsGame };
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
  let ownsGame: boolean | null = null;
  try { ownsGame = await checkOwnsApp(t.steamId, cfg, fetchImpl); } catch { ownsGame = null; }
  if (ownsGame === true) await repo.grantSteamUnlock(account.id, cfg.appId, t.steamId);
  else if (ownsGame === false) await repo.revokeSteamUnlock(account.id);
  return { account, created, ownsGame };
}
