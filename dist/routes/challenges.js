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
exports.challengeRouter = void 0;
exports.createChallengeIssueLimiter = createChallengeIssueLimiter;
const express_1 = require("express");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const zod_1 = require("zod");
const challengeService = __importStar(require("../services/challengeService.js"));
const auth_js_1 = require("../middleware/auth.js");
const response_js_1 = require("../utils/response.js");
const uuidParams_js_1 = require("../middleware/uuidParams.js");
exports.challengeRouter = (0, express_1.Router)();
(0, uuidParams_js_1.guardUuidParams)(exports.challengeRouter, 'id'); // AUD-A29: bad ids answer 400, not a pg 500
exports.challengeRouter.use(auth_js_1.requireAuth);
const inviteLimiter = (0, express_rate_limit_1.default)({ windowMs: 24 * 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown' });
const IssueChallengeSchema = zod_1.z.object({
    opponentUsername: zod_1.z.string().min(3).max(20).optional(),
    opponentId: zod_1.z.string().uuid().optional(),
    teamId: zod_1.z.string().uuid(),
}).refine((b) => (b.opponentUsername === undefined) !== (b.opponentId === undefined), {
    message: 'Send exactly one of opponentUsername or opponentId',
});
const AcceptChallengeSchema = zod_1.z.object({
    teamId: zod_1.z.string().uuid(),
});
// GET /challenges — get pending received + recent sent challenges + open sent invites
exports.challengeRouter.get('/', async (req, res) => {
    const { received, sent, sentInvites } = await challengeService.getChallenges(req.user.id);
    (0, response_js_1.sendSuccess)(res, {
        challenges: received.map((c) => ({
            id: c.id,
            fromUserId: c.challenger_id,
            fromUsername: c.challenger_username,
            teamId: c.challenger_team_id,
            status: c.status,
            createdAt: c.created_at,
            expiresAt: c.expires_at,
        })),
        sent: sent.map((c) => ({
            id: c.id,
            toUserId: c.opponent_id,
            toUsername: c.opponent_username,
            teamId: c.challenger_team_id,
            status: c.status,
            matchId: c.match_id,
            createdAt: c.created_at,
        })),
        sentInvites: sentInvites.map((inv) => ({
            token: inv.token,
            status: inv.status,
            matchId: inv.match_id,
            expiresAt: inv.expires_at,
            createdAt: inv.created_at,
        })),
    });
});
/**
 * S3: per-user limit on issuing challenges (issue, cancel, issue would
 * otherwise repeat CHALLENGE_RECEIVED pushes). Built per app, like the
 * friends limiters. Applies to POST / only.
 */
function createChallengeIssueLimiter() {
    const perHour = (0, express_rate_limit_1.default)({
        windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
        message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' } },
        keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
    });
    return (req, res, next) => (req.method === 'POST' && (req.path === '/' || req.path === '') ? perHour(req, res, next) : next());
}
// POST /challenges — issue a challenge
exports.challengeRouter.post('/', async (req, res) => {
    const parsed = IssueChallengeSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid challenge data', parsed.error.flatten());
        return;
    }
    try {
        const result = await challengeService.issueChallenge(req.user.id, parsed.data.teamId, parsed.data.opponentUsername, parsed.data.opponentId);
        (0, response_js_1.sendSuccess)(res, result);
    }
    catch (err) {
        if (err instanceof challengeService.ChallengeError) {
            response_js_1.Errors.conflict(res, err.message);
            return;
        }
        throw err;
    }
});
// POST /challenges/:id/accept
exports.challengeRouter.post('/:id/accept', async (req, res) => {
    const parsed = AcceptChallengeSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Team ID required', parsed.error.flatten());
        return;
    }
    try {
        const result = await challengeService.acceptChallenge(req.params.id, req.user.id, parsed.data.teamId);
        (0, response_js_1.sendSuccess)(res, result);
    }
    catch (err) {
        if (err instanceof challengeService.ChallengeNotFoundError) {
            response_js_1.Errors.notFound(res, 'Challenge');
            return;
        }
        if (err instanceof challengeService.ChallengeAccessError) {
            response_js_1.Errors.forbidden(res);
            return;
        }
        if (err instanceof challengeService.ChallengeError) {
            response_js_1.Errors.conflict(res, err.message);
            return;
        }
        throw err;
    }
});
// POST /challenges/:id/decline
exports.challengeRouter.post('/:id/decline', async (req, res) => {
    try {
        await challengeService.declineChallenge(req.params.id, req.user.id);
        (0, response_js_1.sendSuccess)(res, { message: 'Challenge declined' });
    }
    catch (err) {
        if (err instanceof challengeService.ChallengeNotFoundError) {
            response_js_1.Errors.notFound(res, 'Challenge');
            return;
        }
        if (err instanceof challengeService.ChallengeAccessError) {
            response_js_1.Errors.forbidden(res);
            return;
        }
        if (err instanceof challengeService.ChallengeError) {
            response_js_1.Errors.conflict(res, err.message);
            return;
        }
        throw err;
    }
});
// DELETE /challenges/:id — the challenger cancels a pending challenge
exports.challengeRouter.delete('/:id', async (req, res) => {
    if (!zod_1.z.string().uuid().safeParse(req.params.id).success) {
        response_js_1.Errors.validation(res, 'Invalid challenge id');
        return;
    }
    try {
        await challengeService.cancelChallenge(req.params.id, req.user.id);
        (0, response_js_1.sendSuccess)(res, { message: 'Challenge cancelled' });
    }
    catch (err) {
        if (err instanceof challengeService.ChallengeNotFoundError) {
            response_js_1.Errors.notFound(res, 'Challenge');
            return;
        }
        if (err instanceof challengeService.ChallengeError) {
            response_js_1.Errors.conflict(res, err.message);
            return;
        }
        throw err;
    }
});
// ── Invite (open-token) routes ────────────────────────────────────────────────
const InviteCreateSchema = zod_1.z.object({ teamId: zod_1.z.string().uuid() });
const InviteClaimSchema = zod_1.z.object({ teamId: zod_1.z.string().uuid() });
// POST /challenges/invite — create an open challenge invite link
exports.challengeRouter.post('/invite', inviteLimiter, async (req, res) => {
    const parsed = InviteCreateSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'teamId required', parsed.error.flatten());
        return;
    }
    try {
        const result = await challengeService.createInvite(req.user.id, parsed.data.teamId);
        (0, response_js_1.sendSuccess)(res, result);
    }
    catch (err) {
        if (err instanceof challengeService.InviteError) {
            response_js_1.Errors.conflict(res, err.message);
            return;
        }
        throw err;
    }
});
// GET /challenges/invite/:token — public metadata (challenger username + status)
exports.challengeRouter.get('/invite/:token', async (req, res) => {
    try {
        const info = await challengeService.getInviteInfo(req.params.token);
        (0, response_js_1.sendSuccess)(res, info);
    }
    catch (err) {
        if (err instanceof challengeService.InviteNotFoundError) {
            response_js_1.Errors.notFound(res, 'Invite');
            return;
        }
        throw err;
    }
});
// POST /challenges/invite/:token/claim — authenticated; first claimer wins
exports.challengeRouter.post('/invite/:token/claim', async (req, res) => {
    const parsed = InviteClaimSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'teamId required', parsed.error.flatten());
        return;
    }
    try {
        const result = await challengeService.claimInvite(req.params.token, req.user.id, parsed.data.teamId);
        (0, response_js_1.sendSuccess)(res, result);
    }
    catch (err) {
        if (err instanceof challengeService.InviteNotFoundError) {
            response_js_1.Errors.notFound(res, 'Invite');
            return;
        }
        if (err instanceof challengeService.InviteError) {
            response_js_1.Errors.conflict(res, err.message);
            return;
        }
        throw err;
    }
});
//# sourceMappingURL=challenges.js.map