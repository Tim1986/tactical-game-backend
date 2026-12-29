"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.usageEventsRouter = exports.MAX_BATCH = exports.USAGE_EVENTS = void 0;
const express_1 = require("express");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const pool_js_1 = require("../db/pool.js");
const response_js_1 = require("../utils/response.js");
/**
 * POST /events — anonymous usage counters from the app (mobile docs/agents/USAGE_COUNTERS.md).
 *
 * Deliberately anonymous: the route never reads the Authorization header, never stores the IP,
 * and only accepts event names on the allowlist below with small flat props. Unknown events are
 * dropped (not rejected) so an older server keeps accepting a newer app's batches.
 */
exports.USAGE_EVENTS = [
    'first_open', 'app_open', 'tutorial_step', 'first_match', 'match_finished',
    'campaign_level_start', 'campaign_level_clear', 'puzzle_played', 'team_saved',
    'units_opened', 'paywall_reached', 'rating_prompt_shown', 'rating_prompt_answered',
    'reminder_optin', 'counters_opt_out',
];
const ALLOWED = new Set(exports.USAGE_EVENTS);
exports.MAX_BATCH = 50;
const MAX_PROPS = 8;
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
function cleanProps(p) {
    if (p === undefined || p === null)
        return {};
    if (typeof p !== 'object' || Array.isArray(p))
        return null;
    const out = {};
    const entries = Object.entries(p);
    if (entries.length > MAX_PROPS)
        return null;
    for (const [k, v] of entries) {
        if (!/^[a-z][a-z0-9_]{0,31}$/.test(k))
            return null;
        if (typeof v === 'string') {
            if (v.length > 64)
                return null;
            out[k] = v;
        }
        else if (typeof v === 'number') {
            if (!Number.isFinite(v))
                return null;
            out[k] = v;
        }
        else if (typeof v === 'boolean')
            out[k] = v;
        else
            return null;
    }
    return out;
}
exports.usageEventsRouter = (0, express_1.Router)();
exports.usageEventsRouter.use((0, express_rate_limit_1.default)({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false }));
exports.usageEventsRouter.post('/', async (req, res) => {
    const body = req.body;
    if (typeof body?.installId !== 'string' || !ID_RE.test(body.installId)) {
        response_js_1.Errors.validation(res, 'installId');
        return;
    }
    if (!Array.isArray(body.events) || body.events.length === 0 || body.events.length > exports.MAX_BATCH) {
        response_js_1.Errors.validation(res, 'events');
        return;
    }
    const appVersion = typeof body.appVersion === 'string' ? body.appVersion.slice(0, 24) : null;
    const platform = typeof body.platform === 'string' ? body.platform.slice(0, 12) : null;
    const now = Date.now();
    const rows = [];
    for (const e of body.events) {
        if (!e || typeof e.name !== 'string' || !ALLOWED.has(e.name))
            continue;
        const props = cleanProps(e.props);
        if (!props)
            continue;
        // Clamp the client clock: nothing from the future, nothing older than 30 days.
        const at = typeof e.at === 'number' && e.at <= now + 60_000 && e.at >= now - 30 * 86_400_000 ? e.at : now;
        rows.push([body.installId, e.name, JSON.stringify(props), appVersion, platform, new Date(at).toISOString()]);
    }
    if (rows.length > 0) {
        const values = rows.map((_, i) => {
            const b = i * 6;
            return `($${b + 1}, $${b + 2}, $${b + 3}::jsonb, $${b + 4}, $${b + 5}, $${b + 6})`;
        }).join(', ');
        await (0, pool_js_1.query)(`INSERT INTO usage_events (install_id, event, props, app_version, platform, occurred_at) VALUES ${values}`, rows.flat());
    }
    (0, response_js_1.sendSuccess)(res, { accepted: rows.length });
});
//# sourceMappingURL=usageEvents.js.map