"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.SteamLinkError = exports.STEAM_RECHECK_MS = exports.SteamVerifyError = exports.STEAM_TICKET_IDENTITY = exports.STEAM_PLACEHOLDER_EMAIL_SUFFIX = exports.STEAM_PRODUCT_ID = void 0;
exports.steamAuthEnabled = steamAuthEnabled;
exports.steamConfig = steamConfig;
exports.verifyTicket = verifyTicket;
exports.checkOwnsApp = checkOwnsApp;
exports.linkSteam = linkSteam;
exports.recheckSteamUnlock = recheckSteamUnlock;
exports.signInWithSteam = signInWithSteam;
exports.verifySteamOwnerForDelete = verifySteamOwnerForDelete;
exports.supportUnlinkSteam = supportUnlinkSteam;
exports.STEAM_PRODUCT_ID = 'full_unlock';
/** Auto-created Steam accounts get steam_<steamid> + this suffix (reserved TLD, never deliverable). */
exports.STEAM_PLACEHOLDER_EMAIL_SUFFIX = '@steam.edenmar.invalid';
/** Must match the identity string the client passes to getAuthSessionTicket / GetAuthTicketForWebApi. */
exports.STEAM_TICKET_IDENTITY = 'edenmar';
const API_BASE = 'https://partner.steam-api.com';
const TIMEOUT_MS = 5000;
function steamAuthEnabled() { return process.env.STEAM_AUTH_ENABLED === '1'; }
function steamConfig() {
    const appId = process.env.STEAM_APP_ID?.trim();
    const publisherKey = process.env.STEAM_PUBLISHER_KEY?.trim();
    if (!appId || !/^\d+$/.test(appId) || !publisherKey)
        return null;
    const demo = process.env.STEAM_DEMO_APP_ID?.trim();
    const demoAppId = demo && /^\d+$/.test(demo) && demo !== appId ? demo : undefined;
    return demoAppId ? { appId, publisherKey, demoAppId } : { appId, publisherKey };
}
class SteamVerifyError extends Error {
    kind;
    constructor(message, kind) {
        super(message);
        this.kind = kind;
        this.name = 'SteamVerifyError';
    }
}
exports.SteamVerifyError = SteamVerifyError;
async function getJson(fetchImpl, url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
        const res = await fetchImpl(url, { signal: ctl.signal });
        if (res.status === 403)
            throw new SteamVerifyError('Steam rejected the publisher key', 'unavailable');
        if (!res.ok)
            throw new SteamVerifyError(`Steam HTTP ${res.status}`, 'unavailable');
        return await res.json();
    }
    catch (err) {
        if (err instanceof SteamVerifyError)
            throw err;
        throw new SteamVerifyError('Steam unreachable', 'unavailable');
    }
    finally {
        clearTimeout(timer);
    }
}
const STEAMID_RE = /^\d{17}$/;
/**
 * Tickets are app-specific. Try the paid app first; if Valve rejects it and a demo app is configured,
 * try the demo app (an outage is never retried as demo).
 */
async function verifyTicket(ticketHex, cfg, fetchImpl = fetch) {
    try {
        return await verifyTicketFor(ticketHex, cfg.appId, false, cfg, fetchImpl);
    }
    catch (err) {
        if (!cfg.demoAppId || !(err instanceof SteamVerifyError) || err.kind !== 'rejected')
            throw err;
        return verifyTicketFor(ticketHex, cfg.demoAppId, true, cfg, fetchImpl);
    }
}
async function verifyTicketFor(ticketHex, appId, demo, cfg, fetchImpl) {
    const url = `${API_BASE}/ISteamUserAuth/AuthenticateUserTicket/v1/?key=${encodeURIComponent(cfg.publisherKey)}`
        + `&appid=${appId}&ticket=${ticketHex}&identity=${exports.STEAM_TICKET_IDENTITY}`;
    const body = await getJson(fetchImpl, url);
    const p = body?.response?.params;
    if (!p || p.result !== 'OK' || typeof p.steamid !== 'string' || !STEAMID_RE.test(p.steamid)) {
        throw new SteamVerifyError('Steam ticket rejected', 'rejected');
    }
    const owner = typeof p.ownersteamid === 'string' && STEAMID_RE.test(p.ownersteamid) ? p.ownersteamid : p.steamid;
    return { steamId: p.steamid, ownerSteamId: owner, vacBanned: p.vacbanned === true, publisherBanned: p.publisherbanned === true, demo };
}
/** True only when this steamid owns the PAID app itself (never the demo) (a family-shared borrower does not count). */
async function checkOwnsApp(steamId, cfg, fetchImpl = fetch) {
    const url = `${API_BASE}/ISteamUser/CheckAppOwnership/v4/?key=${encodeURIComponent(cfg.publisherKey)}&steamid=${steamId}&appid=${cfg.appId}`;
    const body = await getJson(fetchImpl, url);
    const o = body?.appownership;
    if (!o || (o.result !== undefined && o.result !== 'OK'))
        throw new SteamVerifyError('Steam ownership check failed', 'unavailable');
    return o.ownsapp === true && (o.ownersteamid === undefined || o.ownersteamid === steamId);
}
/** Re-check steam-sourced unlocks this often (P1-4: a refund must reach the phone without reopening Steam). */
exports.STEAM_RECHECK_MS = 24 * 60 * 60 * 1000;
const isUniqueViolation = (err) => typeof err === 'object' && err !== null && err.code === '23505';
class SteamLinkError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = 'SteamLinkError';
    }
}
exports.SteamLinkError = SteamLinkError;
/** Link the Steam account in the ticket to an already signed-in Edenmar user. */
async function linkSteam(userId, ticketHex, cfg, repo, fetchImpl) {
    const t = await verifyTicket(ticketHex, cfg, fetchImpl);
    if (t.publisherBanned)
        throw new SteamVerifyError('Steam account banned for this game', 'rejected');
    const mine = await repo.steamIdForUser(userId);
    if (mine && mine !== t.steamId)
        throw new SteamLinkError('ACCOUNT_HAS_OTHER_STEAM', 'This account is already linked to a different Steam account.');
    let merged = false;
    if (!mine) {
        const other = await repo.findBySteamId(t.steamId);
        if (other && other.id !== userId) {
            if (!(await repo.isDisposableSteamAccount(other.id))) {
                throw new SteamLinkError('STEAM_ALREADY_LINKED', 'That Steam account is already linked to another Edenmar account.');
            }
            await repo.moveSteamLink(t.steamId, other.id, userId);
            merged = true;
        }
        else if (!other) {
            try {
                await repo.insertLink(t.steamId, userId);
            }
            catch (err) {
                if (!isUniqueViolation(err))
                    throw err;
                // Lost a race with a concurrent link/sign-in: report it as a conflict, not a 500.
                const winner = await repo.findBySteamId(t.steamId);
                if (winner?.id !== userId) {
                    if (winner)
                        throw new SteamLinkError('STEAM_ALREADY_LINKED', 'That Steam account is already linked to another Edenmar account.');
                    throw new SteamLinkError('ACCOUNT_HAS_OTHER_STEAM', 'This account is already linked to a different Steam account.');
                }
            }
        }
    }
    const ownsGame = await syncUnlock(userId, t, cfg, repo, fetchImpl);
    return { steamId: t.steamId, merged, ownsGame };
}
/** Ownership -> full_unlock. Demo tickets never touch the unlock (ownsGame null). Outage: null, nothing changes. */
async function syncUnlock(userId, t, cfg, repo, fetchImpl) {
    if (t.demo)
        return null;
    let ownsGame = null;
    try {
        ownsGame = await checkOwnsApp(t.steamId, cfg, fetchImpl);
    }
    catch {
        ownsGame = null;
    }
    if (ownsGame === true)
        await repo.grantSteamUnlock(userId, cfg.appId, t.steamId);
    else if (ownsGame === false)
        await repo.revokeSteamUnlock(userId);
    return ownsGame;
}
/**
 * P1-4: re-check a steam-sourced unlock against Valve when it is older than STEAM_RECHECK_MS, so a Steam refund
 * also locks the phone copy. Needs only the steamid (no ticket). Lost ownership revokes; an outage changes nothing.
 * Returns 'revoked' | 'confirmed' | 'skipped'.
 */
async function recheckSteamUnlock(userId, cfg, repo, fetchImpl, maxAgeMs = exports.STEAM_RECHECK_MS) {
    const stale = await repo.staleSteamUnlock(userId, maxAgeMs);
    if (!stale)
        return 'skipped';
    let owns;
    try {
        owns = await checkOwnsApp(stale.steamId, cfg, fetchImpl);
    }
    catch {
        return 'skipped';
    }
    if (owns) {
        await repo.markSteamChecked(userId);
        return 'confirmed';
    }
    await repo.revokeSteamUnlock(userId);
    return 'revoked';
}
async function signInWithSteam(ticketHex, cfg, repo, fetchImpl) {
    const t = await verifyTicket(ticketHex, cfg, fetchImpl);
    if (t.publisherBanned)
        throw new SteamVerifyError('Steam account banned for this game', 'rejected');
    let account = await repo.findBySteamId(t.steamId);
    const created = !account;
    if (!account)
        account = await repo.createForSteamId(t.steamId);
    else
        await repo.touchLink(t.steamId);
    // Entitlement sync. An ownership-check outage must not block sign-in: ownsGame=null, nothing changes.
    const ownsGame = await syncUnlock(account.id, t, cfg, repo, fetchImpl);
    return { account, created, ownsGame };
}
/**
 * P1-5: a Steam-only account (placeholder email) proves it is the caller with a FRESH ticket for the steamid it is
 * linked to; used in place of the password for account deletion. Throws SteamLinkError NOT_STEAM_ONLY (the account
 * has a real password: use it) or STEAM_MISMATCH (ticket is for another Steam account), SteamVerifyError on a bad ticket.
 */
async function verifySteamOwnerForDelete(userId, ticketHex, cfg, repo, fetchImpl) {
    if (!(await repo.isSteamOnlyAccount(userId)))
        throw new SteamLinkError('NOT_STEAM_ONLY', 'This account has a password. Use it to delete the account.');
    const t = await verifyTicket(ticketHex, cfg, fetchImpl);
    const mine = await repo.steamIdForUser(userId);
    if (!mine || mine !== t.steamId)
        throw new SteamLinkError('STEAM_MISMATCH', 'That Steam account is not linked to this account.');
    return t.steamId;
}
/** Support unlink (STEAM_AUTH.md "Support: unlink"). steamid must be the 17-digit SteamID64. */
async function supportUnlinkSteam(steamId, repo) {
    if (!/^\d{17}$/.test(steamId))
        throw new Error('steamid must be 17 digits');
    return repo.unlinkSteam(steamId);
}
//# sourceMappingURL=steamAuth.js.map