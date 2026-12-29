"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.entitlementRouter = void 0;
exports.qaGrantsEnabled = qaGrantsEnabled;
const express_1 = require("express");
const auth_js_1 = require("../middleware/auth.js");
const pool_js_1 = require("../db/pool.js");
const response_js_1 = require("../utils/response.js");
const steamAuth_js_1 = require("../services/steamAuth.js");
const steamRepo_js_1 = require("../db/steamRepo.js");
const sentry_js_1 = require("../observability/sentry.js");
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
function qaGrantsEnabled() { return process.env.QA_ENTITLEMENT_GRANTS === '1'; }
exports.entitlementRouter = (0, express_1.Router)();
exports.entitlementRouter.use(auth_js_1.requireAuth);
exports.entitlementRouter.get('/', async (req, res) => {
    // P1-4: a stale steam grant is re-checked with Valve first, so a Steam refund reaches the phone copy.
    // Never blocks the list: any failure keeps the stored state.
    const cfg = (0, steamAuth_js_1.steamAuthEnabled)() ? (0, steamAuth_js_1.steamConfig)() : null;
    if (cfg) {
        try {
            await (0, steamAuth_js_1.recheckSteamUnlock)(req.user.id, cfg, steamRepo_js_1.steamRepo);
        }
        catch (err) {
            (0, sentry_js_1.captureError)(err, { where: 'entitlements.steamRecheck' });
        }
    }
    const { rows } = await (0, pool_js_1.query)('SELECT product_id, source, granted_at FROM entitlements WHERE user_id = $1 AND revoked_at IS NULL ORDER BY granted_at', [req.user.id]);
    (0, response_js_1.sendSuccess)(res, { entitlements: rows.map(r => ({ productId: r.product_id, source: r.source, grantedAt: r.granted_at })) });
});
exports.entitlementRouter.post('/qa-grant', async (req, res) => {
    if (!qaGrantsEnabled()) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
        return;
    }
    const { productId, revoke } = (req.body ?? {});
    if (typeof productId !== 'string' || !PRODUCT_RE.test(productId)) {
        response_js_1.Errors.validation(res, 'productId');
        return;
    }
    if (revoke === true) {
        await (0, pool_js_1.query)('UPDATE entitlements SET revoked_at = NOW() WHERE user_id = $1 AND product_id = $2', [req.user.id, productId]);
    }
    else {
        await (0, pool_js_1.query)(`INSERT INTO entitlements (user_id, product_id, source) VALUES ($1, $2, 'qa')
       ON CONFLICT (user_id, product_id) DO UPDATE SET revoked_at = NULL`, [req.user.id, productId]);
    }
    (0, response_js_1.sendSuccess)(res, { productId, owned: revoke !== true });
});
exports.entitlementRouter.post('/verify', (_req, res) => {
    res.status(501).json({ success: false, error: { code: 'STORE_NOT_CONNECTED', message: 'Purchases are not available yet.' } });
});
//# sourceMappingURL=entitlements.js.map