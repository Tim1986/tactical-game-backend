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
export declare const STEAM_PRODUCT_ID = "full_unlock";
/** Auto-created Steam accounts get steam_<steamid> + this suffix (reserved TLD, never deliverable). */
export declare const STEAM_PLACEHOLDER_EMAIL_SUFFIX = "@steam.edenmar.invalid";
/** Must match the identity string the client passes to getAuthSessionTicket / GetAuthTicketForWebApi. */
export declare const STEAM_TICKET_IDENTITY = "edenmar";
export declare function steamAuthEnabled(): boolean;
/**
 * appId = the paid game. demoAppId (STEAM_DEMO_APP_ID, optional) = the free demo, a separate Steam app.
 * A demo ticket SIGNS IN (and can link) but NEVER grants or revokes full_unlock: only appId ownership does.
 */
export interface SteamConfig {
    appId: string;
    publisherKey: string;
    demoAppId?: string;
}
export declare function steamConfig(): SteamConfig | null;
export type FetchLike = (url: string, init?: {
    signal?: AbortSignal;
}) => Promise<{
    ok: boolean;
    status: number;
    json(): Promise<unknown>;
}>;
export declare class SteamVerifyError extends Error {
    readonly kind: 'rejected' | 'unavailable';
    constructor(message: string, kind: 'rejected' | 'unavailable');
}
export interface VerifiedTicket {
    steamId: string;
    ownerSteamId: string;
    vacBanned: boolean;
    publisherBanned: boolean;
    /** True when the ticket was issued for the demo app: sign-in only, never an unlock. */
    demo: boolean;
}
/**
 * Tickets are app-specific. Try the paid app first; if Valve rejects it and a demo app is configured,
 * try the demo app (an outage is never retried as demo).
 */
export declare function verifyTicket(ticketHex: string, cfg: SteamConfig, fetchImpl?: FetchLike): Promise<VerifiedTicket>;
/** True only when this steamid owns the PAID app itself (never the demo) (a family-shared borrower does not count). */
export declare function checkOwnsApp(steamId: string, cfg: SteamConfig, fetchImpl?: FetchLike): Promise<boolean>;
export interface SteamAccount {
    id: string;
    username: string;
    email: string;
    elo: number;
    accountLevel: number;
    tokenVersion: number;
}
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
    staleSteamUnlock(userId: string, maxAgeMs: number): Promise<{
        steamId: string;
    } | null>;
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
export declare const STEAM_RECHECK_MS: number;
export declare class SteamLinkError extends Error {
    readonly code: 'STEAM_ALREADY_LINKED' | 'ACCOUNT_HAS_OTHER_STEAM' | 'NOT_STEAM_ONLY' | 'STEAM_MISMATCH';
    constructor(code: 'STEAM_ALREADY_LINKED' | 'ACCOUNT_HAS_OTHER_STEAM' | 'NOT_STEAM_ONLY' | 'STEAM_MISMATCH', message: string);
}
export interface SteamLinkResult {
    steamId: string;
    merged: boolean;
    ownsGame: boolean | null;
}
/** Link the Steam account in the ticket to an already signed-in Edenmar user. */
export declare function linkSteam(userId: string, ticketHex: string, cfg: SteamConfig, repo: SteamRepo, fetchImpl?: FetchLike): Promise<SteamLinkResult>;
/**
 * P1-4: re-check a steam-sourced unlock against Valve when it is older than STEAM_RECHECK_MS, so a Steam refund
 * also locks the phone copy. Needs only the steamid (no ticket). Lost ownership revokes; an outage changes nothing.
 * Returns 'revoked' | 'confirmed' | 'skipped'.
 */
export declare function recheckSteamUnlock(userId: string, cfg: SteamConfig, repo: SteamRepo, fetchImpl?: FetchLike, maxAgeMs?: number): Promise<'revoked' | 'confirmed' | 'skipped'>;
export interface SteamSignInResult {
    account: SteamAccount;
    created: boolean;
    ownsGame: boolean | null;
}
export declare function signInWithSteam(ticketHex: string, cfg: SteamConfig, repo: SteamRepo, fetchImpl?: FetchLike): Promise<SteamSignInResult>;
/**
 * P1-5: a Steam-only account (placeholder email) proves it is the caller with a FRESH ticket for the steamid it is
 * linked to; used in place of the password for account deletion. Throws SteamLinkError NOT_STEAM_ONLY (the account
 * has a real password: use it) or STEAM_MISMATCH (ticket is for another Steam account), SteamVerifyError on a bad ticket.
 */
export declare function verifySteamOwnerForDelete(userId: string, ticketHex: string, cfg: SteamConfig, repo: SteamRepo, fetchImpl?: FetchLike): Promise<string>;
/** Support unlink (STEAM_AUTH.md "Support: unlink"). steamid must be the 17-digit SteamID64. */
export declare function supportUnlinkSteam(steamId: string, repo: SteamRepo): Promise<string | null>;
//# sourceMappingURL=steamAuth.d.ts.map