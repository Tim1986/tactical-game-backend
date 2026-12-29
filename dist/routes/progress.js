"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.progressRouter = exports.PROGRESS_MAX_BYTES = void 0;
exports.progressSyncEnabled = progressSyncEnabled;
const express_1 = require("express");
const auth_js_1 = require("../middleware/auth.js");
const pool_js_1 = require("../db/pool.js");
const response_js_1 = require("../utils/response.js");
const campaignProgress_js_1 = require("../services/campaignProgress.js");
/**
 * Campaign progress on the account (AUD-A22). 404 unless CAMPAIGN_PROGRESS_SYNC=1 (default OFF).
 *
 * GET /progress   the merged document for this account (empty document when none yet)
 * PUT /progress   body = the client's document; the server MERGES it into what it holds (never replaces)
 *                 and returns the merged result, which the client merges back into its local store.
 */
function progressSyncEnabled() { return process.env.CAMPAIGN_PROGRESS_SYNC === '1'; }
/** The app-wide parser allows 100kb; this route caps its own body lower. */
exports.PROGRESS_MAX_BYTES = 32 * 1024;
exports.progressRouter = (0, express_1.Router)();
exports.progressRouter.use((req, res, next) => {
    if (!progressSyncEnabled()) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
        return;
    }
    next();
});
exports.progressRouter.use(auth_js_1.requireAuth);
exports.progressRouter.get('/', async (req, res) => {
    const { rows } = await (0, pool_js_1.query)('SELECT data FROM campaign_progress WHERE user_id = $1', [req.user.id]);
    (0, response_js_1.sendSuccess)(res, { progress: rows[0] ? (0, campaignProgress_js_1.readStored)(rows[0].data) : (0, campaignProgress_js_1.emptyProgress)() });
});
exports.progressRouter.put('/', async (req, res) => {
    if (Buffer.byteLength(JSON.stringify(req.body ?? {})) > exports.PROGRESS_MAX_BYTES) {
        res.status(413).json({ success: false, error: { code: 'PAYLOAD_TOO_LARGE', message: 'Progress document too large' } });
        return;
    }
    const incoming = (0, campaignProgress_js_1.parseProgress)((req.body ?? {}).progress);
    if (!incoming) {
        response_js_1.Errors.validation(res, 'progress');
        return;
    }
    const merged = await (0, pool_js_1.withTransaction)(async (c) => {
        // Row lock so two devices pushing at once both land (the second merges onto the first).
        await c.query(`INSERT INTO campaign_progress (user_id, data) VALUES ($1, '{}'::jsonb) ON CONFLICT (user_id) DO NOTHING`, [req.user.id]);
        const { rows } = await c.query('SELECT data FROM campaign_progress WHERE user_id = $1 FOR UPDATE', [req.user.id]);
        const out = (0, campaignProgress_js_1.mergeProgress)((0, campaignProgress_js_1.readStored)(rows[0]?.data), incoming);
        await c.query('UPDATE campaign_progress SET data = $2, updated_at = NOW() WHERE user_id = $1', [req.user.id, JSON.stringify(out)]);
        return out;
    });
    (0, response_js_1.sendSuccess)(res, { progress: merged });
});
//# sourceMappingURL=progress.js.map