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
exports.userRouter = void 0;
const express_1 = require("express");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const zod_1 = require("zod");
const username_js_1 = require("../utils/username.js");
const userService = __importStar(require("../services/userService.js"));
const auth_js_1 = require("../middleware/auth.js");
const response_js_1 = require("../utils/response.js");
const steamAuth_js_1 = require("../services/steamAuth.js");
const steamRepo_js_1 = require("../db/steamRepo.js");
const uuidParams_js_1 = require("../middleware/uuidParams.js");
exports.userRouter = (0, express_1.Router)();
(0, uuidParams_js_1.guardUuidParams)(exports.userRouter, 'id'); // AUD-A29: bad ids answer 400, not a pg 500
// All user routes require authentication
exports.userRouter.use(auth_js_1.requireAuth);
// Account deletion re-verifies the password, so throttle it like an auth route
// to prevent brute-forcing via this endpoint.
const deleteAccountLimiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts, please try again later' } },
});
// P1-5: a Steam-only account has no usable password, so it confirms with a FRESH Steam ticket instead.
const DeleteMeSchema = zod_1.z.union([
    zod_1.z.object({ password: zod_1.z.string().min(1, 'Password is required') }),
    zod_1.z.object({ steamTicket: zod_1.z.string().regex(/^[0-9a-fA-F]{16,4096}$/, 'Invalid ticket') }),
]);
const UpdateMeSchema = zod_1.z.object({
    username: zod_1.z
        .string()
        .min(3, 'Username must be at least 3 characters')
        .max(20, 'Username must be at most 20 characters')
        .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores')
        .refine((n) => !(0, username_js_1.isReservedUsername)(n), 'That username is not available')
        .optional(),
});
// ---------------------------------------------------------------
// GET /users/me
// ---------------------------------------------------------------
exports.userRouter.get('/me', async (req, res) => {
    const user = await userService.getMe(req.user.id);
    if (!user) {
        response_js_1.Errors.notFound(res, 'User');
        return;
    }
    (0, response_js_1.sendSuccess)(res, user);
});
// ---------------------------------------------------------------
// PUT /users/me
// ---------------------------------------------------------------
exports.userRouter.put('/me', async (req, res) => {
    const parsed = UpdateMeSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid update data', parsed.error.flatten());
        return;
    }
    if (!parsed.data.username) {
        response_js_1.Errors.validation(res, 'At least one field must be provided');
        return;
    }
    try {
        await userService.updateUsername(req.user.id, parsed.data.username);
        const updated = await userService.getMe(req.user.id);
        (0, response_js_1.sendSuccess)(res, updated);
    }
    catch (err) {
        if (err instanceof userService.UsernameConflictError) {
            response_js_1.Errors.conflict(res, err.message);
            return;
        }
        throw err;
    }
});
// ---------------------------------------------------------------
// DELETE /users/me  — permanently delete the authenticated account
// Body: { password }. Re-auth required.
// ---------------------------------------------------------------
exports.userRouter.delete('/me', deleteAccountLimiter, async (req, res) => {
    const parsed = DeleteMeSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Password is required', parsed.error.flatten());
        return;
    }
    if ('steamTicket' in parsed.data) {
        if (!(0, steamAuth_js_1.steamAuthEnabled)()) {
            (0, response_js_1.sendError)(res, 404, 'NOT_FOUND', 'Not found');
            return;
        }
        const cfg = (0, steamAuth_js_1.steamConfig)();
        if (!cfg) {
            (0, response_js_1.sendError)(res, 503, 'STEAM_NOT_CONFIGURED', 'Steam sign-in is not available.');
            return;
        }
        try {
            await (0, steamAuth_js_1.verifySteamOwnerForDelete)(req.user.id, parsed.data.steamTicket, cfg, steamRepo_js_1.steamRepo);
            await userService.deleteAccountVerified(req.user.id);
            (0, response_js_1.sendSuccess)(res, { message: 'Account deleted' });
        }
        catch (err) {
            if (err instanceof steamAuth_js_1.SteamLinkError) {
                (0, response_js_1.sendError)(res, err.code === 'NOT_STEAM_ONLY' ? 409 : 403, err.code, err.message);
                return;
            }
            if (err instanceof steamAuth_js_1.SteamVerifyError) {
                if (err.kind === 'rejected')
                    (0, response_js_1.sendError)(res, 401, 'STEAM_TICKET_REJECTED', 'Steam sign-in failed.');
                else
                    (0, response_js_1.sendError)(res, 503, 'STEAM_UNAVAILABLE', 'Steam is not responding. Try again.');
                return;
            }
            if (err instanceof userService.AccountDeletionAuthError) {
                (0, response_js_1.sendError)(res, 401, 'UNAUTHORIZED', 'Account not found');
                return;
            }
            throw err;
        }
        return;
    }
    try {
        await userService.deleteAccount(req.user.id, parsed.data.password);
        (0, response_js_1.sendSuccess)(res, { message: 'Account deleted' });
    }
    catch (err) {
        if (err instanceof userService.AccountDeletionAuthError) {
            (0, response_js_1.sendError)(res, 401, 'INVALID_PASSWORD', 'Password is incorrect');
            return;
        }
        throw err;
    }
});
// ---------------------------------------------------------------
// GET /users/:id/profile  (public)
// ---------------------------------------------------------------
exports.userRouter.get('/:id/profile', async (req, res) => {
    const profile = await userService.getPublicProfile(req.params.id);
    if (!profile) {
        response_js_1.Errors.notFound(res, 'User');
        return;
    }
    (0, response_js_1.sendSuccess)(res, profile);
});
//# sourceMappingURL=users.js.map