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
exports.authRouter = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const username_js_1 = require("../utils/username.js");
const authService = __importStar(require("../services/authService.js"));
const auth_js_1 = require("../middleware/auth.js");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const response_js_1 = require("../utils/response.js");
const index_js_1 = require("../config/index.js");
const steamAuth_js_1 = require("../services/steamAuth.js");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const steamAuth_js_2 = require("../services/steamAuth.js");
const steamRepo_js_1 = require("../db/steamRepo.js");
const expo_server_sdk_1 = require("expo-server-sdk");
exports.authRouter = (0, express_1.Router)();
// ---------------------------------------------------------------
// Input schemas (Zod validates all incoming data)
// ---------------------------------------------------------------
const RegisterSchema = zod_1.z.object({
    username: zod_1.z
        .string()
        .min(3, 'Username must be at least 3 characters')
        .max(20, 'Username must be at most 20 characters')
        .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores')
        .refine((n) => !(0, username_js_1.isReservedUsername)(n), 'That username is not available'),
    email: zod_1.z.string().email('Invalid email address'),
    password: zod_1.z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password must be at most 128 characters'),
});
const LoginSchema = zod_1.z.object({
    usernameOrEmail: zod_1.z.string().min(1, 'Username or email is required'),
    password: zod_1.z.string().min(1, 'Password is required'),
});
const RefreshSchema = zod_1.z.object({
    refreshToken: zod_1.z.string().min(1, 'Refresh token is required'),
});
// AUD-A29: only Expo push tokens are ever sent (notificationService filters with
// Expo.isExpoPushToken), so reject anything else at the door instead of storing junk.
const PushTokenSchema = zod_1.z.object({
    token: zod_1.z.string().min(1, 'Token is required').max(255).refine((t) => expo_server_sdk_1.Expo.isExpoPushToken(t), 'Not an Expo push token'),
    platform: zod_1.z.enum(['ios', 'android']),
});
const ForgotPasswordSchema = zod_1.z.object({
    email: zod_1.z.string().email('Invalid email address'),
});
const ResetPasswordSchema = zod_1.z.object({
    email: zod_1.z.string().email('Invalid email address'),
    code: zod_1.z.string().regex(/^\d{6}$/, 'Code must be 6 digits'),
    newPassword: zod_1.z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password must be at most 128 characters'),
});
// ---------------------------------------------------------------
// POST /auth/register
// ---------------------------------------------------------------
exports.authRouter.post('/register', async (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid registration data', parsed.error.flatten());
        return;
    }
    try {
        const result = await authService.register(parsed.data);
        (0, response_js_1.sendSuccess)(res, result, 201);
    }
    catch (err) {
        if (err instanceof authService.ConflictError) {
            response_js_1.Errors.conflict(res, err.message);
            return;
        }
        throw err;
    }
});
// ---------------------------------------------------------------
// POST /auth/login
// ---------------------------------------------------------------
exports.authRouter.post('/login', async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid login data', parsed.error.flatten());
        return;
    }
    try {
        const result = await authService.login(parsed.data);
        (0, response_js_1.sendSuccess)(res, result);
    }
    catch (err) {
        if (err instanceof authService.AuthError) {
            (0, response_js_1.sendError)(res, 401, 'INVALID_CREDENTIALS', err.message);
            return;
        }
        throw err;
    }
});
// ---------------------------------------------------------------
// POST /auth/refresh
// ---------------------------------------------------------------
exports.authRouter.post('/refresh', async (req, res) => {
    const parsed = RefreshSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Refresh token is required');
        return;
    }
    try {
        const tokens = await authService.refresh(parsed.data.refreshToken);
        (0, response_js_1.sendSuccess)(res, { tokens });
    }
    catch (err) {
        if (err instanceof authService.AuthError) {
            response_js_1.Errors.unauthorized(res);
            return;
        }
        throw err;
    }
});
// ---------------------------------------------------------------
// POST /auth/forgot-password
// Always 200 — never reveals whether the email has an account.
// ---------------------------------------------------------------
exports.authRouter.post('/forgot-password', async (req, res) => {
    const parsed = ForgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid email address');
        return;
    }
    await authService.requestPasswordReset(parsed.data.email);
    (0, response_js_1.sendSuccess)(res, { message: 'If that email has an account, a reset code is on its way.' });
});
// ---------------------------------------------------------------
// POST /auth/reset-password
// ---------------------------------------------------------------
exports.authRouter.post('/reset-password', async (req, res) => {
    const parsed = ResetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid reset data', parsed.error.flatten());
        return;
    }
    try {
        const { email, code, newPassword } = parsed.data;
        await authService.resetPassword(email, code, newPassword);
        (0, response_js_1.sendSuccess)(res, { message: 'Password updated. You can now log in.' });
    }
    catch (err) {
        if (err instanceof authService.AuthError) {
            (0, response_js_1.sendError)(res, 400, 'INVALID_RESET_CODE', err.message);
            return;
        }
        throw err;
    }
});
// ---------------------------------------------------------------
// POST /auth/dev-login  (development only — no password required)
// ---------------------------------------------------------------
exports.authRouter.post('/dev-login', async (req, res) => {
    if (!index_js_1.config.isDevelopment) {
        response_js_1.Errors.notFound(res);
        return;
    }
    const result = await authService.devLogin();
    (0, response_js_1.sendSuccess)(res, result);
});
// ---------------------------------------------------------------
// POST /auth/logout  (single device)
// ---------------------------------------------------------------
exports.authRouter.post('/logout', auth_js_1.requireAuth, async (req, res) => {
    // Access token is short-lived; client must discard both tokens.
    // Server-side we just acknowledge.
    await authService.logout(req.user.id);
    (0, response_js_1.sendSuccess)(res, { message: 'Logged out' });
});
// ---------------------------------------------------------------
// POST /auth/logout-all  (invalidates all refresh tokens)
// ---------------------------------------------------------------
exports.authRouter.post('/logout-all', auth_js_1.requireAuth, async (req, res) => {
    await authService.logoutAll(req.user.id);
    (0, response_js_1.sendSuccess)(res, { message: 'Logged out from all devices' });
});
// ---------------------------------------------------------------
// DELETE /auth/push-token  (logout: stop pushes to this device; no auth, the token is the key)
// ---------------------------------------------------------------
exports.authRouter.delete('/push-token', async (req, res) => {
    const token = req.body?.token;
    if (typeof token !== 'string' || token.length === 0 || token.length > 500) {
        response_js_1.Errors.validation(res, 'Invalid push token', {});
        return;
    }
    // Audit 9: auth is optional here (logout may run after the session is gone);
    // when a valid bearer or an issuedAt is sent, a re-registered token is spared.
    let userId;
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
        try {
            userId = jsonwebtoken_1.default.verify(header.slice(7), index_js_1.config.jwt.accessSecret).sub;
        }
        catch { /* expired or bad: fall back to token-only */ }
    }
    const rawIssued = req.body?.issuedAt;
    const issuedAt = typeof rawIssued === 'number' || typeof rawIssued === 'string' ? new Date(rawIssued) : undefined;
    await authService.deactivatePushToken(token, { userId, issuedAt });
    (0, response_js_1.sendSuccess)(res, { message: 'Push token removed' });
});
// ---------------------------------------------------------------
// POST /auth/push-token  (register device push token)
// ---------------------------------------------------------------
exports.authRouter.post('/push-token', auth_js_1.requireAuth, async (req, res) => {
    const parsed = PushTokenSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid push token data', parsed.error.flatten());
        return;
    }
    await authService.savePushToken(req.user.id, parsed.data.token, parsed.data.platform);
    (0, response_js_1.sendSuccess)(res, { message: 'Push token registered' });
});
// ---------------------------------------------------------------
// POST /auth/steam  (STEAM_AUTH.md) — 404 unless STEAM_AUTH_ENABLED=1
// body: { ticket: hex string from steamworks.js getAuthSessionTicket }
// ---------------------------------------------------------------
const SteamSchema = zod_1.z.object({ ticket: zod_1.z.string().regex(/^[0-9a-fA-F]{16,4096}$/, 'Invalid ticket') });
exports.authRouter.post('/steam', async (req, res) => {
    if (!(0, steamAuth_js_1.steamAuthEnabled)()) {
        (0, response_js_1.sendError)(res, 404, 'NOT_FOUND', 'Not found');
        return;
    }
    const cfg = (0, steamAuth_js_1.steamConfig)();
    if (!cfg) {
        (0, response_js_1.sendError)(res, 503, 'STEAM_NOT_CONFIGURED', 'Steam sign-in is not available.');
        return;
    }
    const parsed = SteamSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid Steam ticket', parsed.error.flatten());
        return;
    }
    try {
        const { account, created, ownsGame } = await (0, steamAuth_js_1.signInWithSteam)(parsed.data.ticket, cfg, steamRepo_js_1.steamRepo);
        const tokens = authService.issueTokenPair({ id: account.id, username: account.username, tokenVersion: account.tokenVersion });
        (0, response_js_1.sendSuccess)(res, {
            user: { id: account.id, username: account.username, email: account.email, elo: account.elo, accountLevel: account.accountLevel },
            tokens, created, ownsGame,
        }, created ? 201 : 200);
    }
    catch (err) {
        if (err instanceof steamAuth_js_1.SteamVerifyError) {
            if (err.kind === 'rejected')
                (0, response_js_1.sendError)(res, 401, 'STEAM_TICKET_REJECTED', 'Steam sign-in failed.');
            else
                (0, response_js_1.sendError)(res, 503, 'STEAM_UNAVAILABLE', 'Steam is not responding. Try again.');
            return;
        }
        throw err;
    }
});
// ---------------------------------------------------------------
// POST /auth/steam/link  (signed in) body { ticket } — links that Steam account to this user
// ---------------------------------------------------------------
exports.authRouter.post('/steam/link', auth_js_1.requireAuth, async (req, res) => {
    if (!(0, steamAuth_js_1.steamAuthEnabled)()) {
        (0, response_js_1.sendError)(res, 404, 'NOT_FOUND', 'Not found');
        return;
    }
    const cfg = (0, steamAuth_js_1.steamConfig)();
    if (!cfg) {
        (0, response_js_1.sendError)(res, 503, 'STEAM_NOT_CONFIGURED', 'Steam sign-in is not available.');
        return;
    }
    const parsed = SteamSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid Steam ticket', parsed.error.flatten());
        return;
    }
    try {
        (0, response_js_1.sendSuccess)(res, await (0, steamAuth_js_1.linkSteam)(req.user.id, parsed.data.ticket, cfg, steamRepo_js_1.steamRepo));
    }
    catch (err) {
        if (err instanceof steamAuth_js_1.SteamLinkError) {
            (0, response_js_1.sendError)(res, 409, err.code, err.message);
            return;
        }
        if (err instanceof steamAuth_js_1.SteamVerifyError) {
            if (err.kind === 'rejected')
                (0, response_js_1.sendError)(res, 401, 'STEAM_TICKET_REJECTED', 'Steam sign-in failed.');
            else
                (0, response_js_1.sendError)(res, 503, 'STEAM_UNAVAILABLE', 'Steam is not responding. Try again.');
            return;
        }
        throw err;
    }
});
// ---------------------------------------------------------------
// POST /auth/steam/credentials  (signed in, Steam-only account) body { email, password }
// P1-5: gives an auto-created Steam account a real email + password so it can sign in on a phone (and use
// password reset). Works whether or not Steam auth is enabled: it is an ordinary account change. The session stays.
// 409 NOT_STEAM_ONLY when the account already has a real email; 409 CONFLICT when the email is taken.
// ---------------------------------------------------------------
const SteamCredentialsSchema = zod_1.z.object({ email: RegisterSchema.shape.email, password: RegisterSchema.shape.password });
exports.authRouter.post('/steam/credentials', auth_js_1.requireAuth, async (req, res) => {
    const parsed = SteamCredentialsSchema.safeParse(req.body);
    if (!parsed.success) {
        response_js_1.Errors.validation(res, 'Invalid email or password', parsed.error.flatten());
        return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    if (email.endsWith(steamAuth_js_2.STEAM_PLACEHOLDER_EMAIL_SUFFIX)) {
        response_js_1.Errors.validation(res, 'Invalid email address');
        return;
    }
    try {
        const hash = await bcryptjs_1.default.hash(parsed.data.password, 12);
        const ok = await steamRepo_js_1.steamRepo.setCredentials(req.user.id, email, hash);
        if (!ok) {
            (0, response_js_1.sendError)(res, 409, 'NOT_STEAM_ONLY', 'This account already has an email and password.');
            return;
        }
        (0, response_js_1.sendSuccess)(res, { email });
    }
    catch (err) {
        if (err instanceof authService.ConflictError) {
            response_js_1.Errors.conflict(res, err.message);
            return;
        }
        throw err;
    }
});
//# sourceMappingURL=auth.js.map