"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cleanLabel = cleanLabel;
exports.createFriendRouter = createFriendRouter;
const express_1 = require("express");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const zod_1 = require("zod");
const friends = __importStar(require("../services/friendService.js"));
const auth_js_1 = require("../middleware/auth.js");
const response_js_1 = require("../utils/response.js");
/** Control characters (incl. newlines/tabs) are stripped; trimmed; empty -> null. */
function cleanLabel(v) {
    if (v === null)
        return null;
    // eslint-disable-next-line no-control-regex
    const s = v.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, '').trim();
    return s.length === 0 ? null : s;
}
const label = (max) => zod_1.z.union([zod_1.z.string().max(1000), zod_1.z.null()]).optional()
    .transform((v) => (v === undefined ? undefined : cleanLabel(v)))
    .refine((v) => v === undefined || v === null || [...v].length <= max, { message: `At most ${max} characters` });
const USERNAME = zod_1.z.string().min(3).max(20).regex(/^[a-zA-Z0-9_]+$/);
const SendSchema = zod_1.z.union([
    zod_1.z.object({ username: USERNAME }).strict(),
    zod_1.z.object({ userId: zod_1.z.string().uuid() }).strict(),
    zod_1.z.object({ linkToken: zod_1.z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/) }).strict(),
]);
const LabelsSchema = zod_1.z.object({ nickname: label(24), note: label(120) }).strict();
const BlockSchema = zod_1.z.object({ userId: zod_1.z.string().uuid() }).strict();
const SettingsSchema = zod_1.z.object({
    showOnline: zod_1.z.boolean().optional(),
    allowFriendRequests: zod_1.z.boolean().optional(),
    challengePolicy: zod_1.z.enum(['everyone', 'friends']).optional(),
}).strict();
const Uuid = zod_1.z.string().uuid();
const LinkSchema = zod_1.z.object({ rotate: zod_1.z.boolean().optional() }).strict();
const RATE_BODY = { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' } };
function userLimiter(windowMs, max) {
    return (0, express_rate_limit_1.default)({
        windowMs, max, standardHeaders: true, legacyHeaders: false, message: RATE_BODY,
        keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
    });
}
function fail(res, err) {
    if (err instanceof friends.FriendError) {
        (0, response_js_1.sendError)(res, err.status, err.code, err.message);
        return;
    }
    throw err;
}
function uuidParam(req, res, name) {
    const p = Uuid.safeParse(req.params[name]);
    if (!p.success) {
        response_js_1.Errors.validation(res, `Invalid ${name}`);
        return null;
    }
    return p.data;
}
/**
 * Friends router (FRIENDS_DESIGN.md section 5). Built per app so each app
 * instance gets fresh per-user limiter stores. All write limiters key on the
 * user id, not the IP.
 */
function createFriendRouter() {
    const r = (0, express_1.Router)();
    r.use(auth_js_1.requireAuth);
    const sendPerMinute = userLimiter(60_000, 5);
    // N2: the 20/day cap counts only requests that went through, so typos do
    // not burn it; a looser 60/day cap on every attempt still bounds lookups.
    const sendPerDay = (0, express_rate_limit_1.default)({
        windowMs: 24 * 3_600_000, max: friends.LIMITS.requestsPerDay, standardHeaders: true, legacyHeaders: false,
        message: RATE_BODY, skipFailedRequests: true, keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
    });
    const lookupPerDay = userLimiter(24 * 3_600_000, 60);
    const write = userLimiter(60_000, 30);
    r.get('/', async (req, res) => { (0, response_js_1.sendSuccess)(res, await friends.listFriends(req.user.id)); });
    r.get('/summary', async (req, res) => { (0, response_js_1.sendSuccess)(res, await friends.summary(req.user.id)); });
    r.post('/requests', sendPerMinute, lookupPerDay, sendPerDay, async (req, res) => {
        const p = SendSchema.safeParse(req.body);
        if (!p.success) {
            response_js_1.Errors.validation(res, 'Send exactly one of username, userId or linkToken', p.error.flatten());
            return;
        }
        try {
            (0, response_js_1.sendSuccess)(res, await friends.sendRequest(req.user.id, p.data));
        }
        catch (e) {
            fail(res, e);
        }
    });
    r.post('/requests/:id/accept', write, async (req, res) => {
        const id = uuidParam(req, res, 'id');
        if (!id)
            return;
        try {
            (0, response_js_1.sendSuccess)(res, { status: 'accepted', ...(await friends.acceptRequest(id, req.user.id)) });
        }
        catch (e) {
            fail(res, e);
        }
    });
    r.post('/requests/:id/decline', write, async (req, res) => {
        const id = uuidParam(req, res, 'id');
        if (!id)
            return;
        try {
            await friends.declineRequest(id, req.user.id);
            (0, response_js_1.sendSuccess)(res, { status: 'declined' });
        }
        catch (e) {
            fail(res, e);
        }
    });
    r.delete('/requests/:id', write, async (req, res) => {
        const id = uuidParam(req, res, 'id');
        if (!id)
            return;
        try {
            await friends.cancelRequest(id, req.user.id);
            (0, response_js_1.sendSuccess)(res, { status: 'cancelled' });
        }
        catch (e) {
            fail(res, e);
        }
    });
    r.get('/recent-opponents', async (req, res) => {
        (0, response_js_1.sendSuccess)(res, { opponents: await friends.recentOpponents(req.user.id) });
    });
    // N3: the 10/day cap is for rotating; plain "Share my friend link" gets 60/day.
    const rotatePerDay = userLimiter(24 * 3_600_000, 10);
    const sharePerDay = userLimiter(24 * 3_600_000, 60);
    const linkLimiter = (req, res, next) => (req.body?.rotate === true ? rotatePerDay : sharePerDay)(req, res, next);
    r.post('/link', linkLimiter, async (req, res) => {
        const p = LinkSchema.safeParse(req.body ?? {});
        if (!p.success) {
            response_js_1.Errors.validation(res, 'Invalid body', p.error.flatten());
            return;
        }
        try {
            (0, response_js_1.sendSuccess)(res, await friends.friendLink(req.user.id, p.data.rotate === true));
        }
        catch (e) {
            fail(res, e);
        }
    });
    r.get('/blocks', async (req, res) => { (0, response_js_1.sendSuccess)(res, { blocks: await friends.listBlocks(req.user.id) }); });
    r.post('/blocks', write, async (req, res) => {
        const p = BlockSchema.safeParse(req.body);
        if (!p.success) {
            response_js_1.Errors.validation(res, 'userId required', p.error.flatten());
            return;
        }
        try {
            await friends.block(req.user.id, p.data.userId);
            (0, response_js_1.sendSuccess)(res, { blocked: true });
        }
        catch (e) {
            fail(res, e);
        }
    });
    r.delete('/blocks/:userId', write, async (req, res) => {
        const id = uuidParam(req, res, 'userId');
        if (!id)
            return;
        try {
            await friends.unblock(req.user.id, id);
            (0, response_js_1.sendSuccess)(res, { blocked: false });
        }
        catch (e) {
            fail(res, e);
        }
    });
    r.get('/settings', async (req, res) => {
        try {
            (0, response_js_1.sendSuccess)(res, await friends.getSettings(req.user.id));
        }
        catch (e) {
            fail(res, e);
        }
    });
    r.put('/settings', write, async (req, res) => {
        const p = SettingsSchema.safeParse(req.body);
        if (!p.success) {
            response_js_1.Errors.validation(res, 'Invalid settings', p.error.flatten());
            return;
        }
        try {
            (0, response_js_1.sendSuccess)(res, await friends.updateSettings(req.user.id, p.data));
        }
        catch (e) {
            fail(res, e);
        }
    });
    // Keep /:userId routes last so /blocks, /settings, /summary match first.
    r.put('/:userId', write, async (req, res) => {
        const id = uuidParam(req, res, 'userId');
        if (!id)
            return;
        const p = LabelsSchema.safeParse(req.body);
        if (!p.success) {
            response_js_1.Errors.validation(res, 'Nickname up to 24, note up to 120 characters', p.error.flatten());
            return;
        }
        try {
            (0, response_js_1.sendSuccess)(res, await friends.editLabels(req.user.id, id, p.data));
        }
        catch (e) {
            fail(res, e);
        }
    });
    r.delete('/:userId', write, async (req, res) => {
        const id = uuidParam(req, res, 'userId');
        if (!id)
            return;
        try {
            await friends.removeFriend(req.user.id, id);
            (0, response_js_1.sendSuccess)(res, { removed: true });
        }
        catch (e) {
            fail(res, e);
        }
    });
    return r;
}
//# sourceMappingURL=friends.js.map