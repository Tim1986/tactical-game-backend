/**
 * Campaign progress on the account (AUD-A22). 404 unless CAMPAIGN_PROGRESS_SYNC=1 (default OFF).
 *
 * GET /progress   the merged document for this account (empty document when none yet)
 * PUT /progress   body = the client's document; the server MERGES it into what it holds (never replaces)
 *                 and returns the merged result, which the client merges back into its local store.
 */
export declare function progressSyncEnabled(): boolean;
/** The app-wide parser allows 100kb; this route caps its own body lower. */
export declare const PROGRESS_MAX_BYTES: number;
export declare const progressRouter: import("express-serve-static-core").Router;
//# sourceMappingURL=progress.d.ts.map