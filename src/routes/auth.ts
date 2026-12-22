import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { isReservedUsername } from '../utils/username.js';
import * as authService from '../services/authService.js';
import { requireAuth } from '../middleware/auth.js';
import jwt from 'jsonwebtoken';
import type { AccessTokenPayload } from '../types/index.js';
import { sendSuccess, sendError, Errors } from '../utils/response.js';
import { config } from '../config/index.js';
import { steamAuthEnabled, steamConfig, signInWithSteam, linkSteam, SteamVerifyError, SteamLinkError } from '../services/steamAuth.js';
import bcrypt from 'bcryptjs';
import { STEAM_PLACEHOLDER_EMAIL_SUFFIX } from '../services/steamAuth.js';
import { steamRepo } from '../db/steamRepo.js';
import { Expo } from 'expo-server-sdk';

export const authRouter = Router();

// ---------------------------------------------------------------
// Input schemas (Zod validates all incoming data)
// ---------------------------------------------------------------

const RegisterSchema = z.object({
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(20, 'Username must be at most 20 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores')
    .refine((n) => !isReservedUsername(n), 'That username is not available'),
  email: z.string().email('Invalid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});

const LoginSchema = z.object({
  usernameOrEmail: z.string().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
});

const RefreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

// AUD-A29: only Expo push tokens are ever sent (notificationService filters with
// Expo.isExpoPushToken), so reject anything else at the door instead of storing junk.
const PushTokenSchema = z.object({
  token: z.string().min(1, 'Token is required').max(255).refine((t) => Expo.isExpoPushToken(t), 'Not an Expo push token'),
  platform: z.enum(['ios', 'android']),
});

const ForgotPasswordSchema = z.object({
  email: z.string().email('Invalid email address'),
});

const ResetPasswordSchema = z.object({
  email: z.string().email('Invalid email address'),
  code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits'),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});

// ---------------------------------------------------------------
// POST /auth/register
// ---------------------------------------------------------------
authRouter.post('/register', async (req: Request, res: Response): Promise<void> => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    Errors.validation(res, 'Invalid registration data', parsed.error.flatten());
    return;
  }

  try {
    const result = await authService.register(parsed.data);
    sendSuccess(res, result, 201);
  } catch (err) {
    if (err instanceof authService.ConflictError) {
      Errors.conflict(res, err.message);
      return;
    }
    throw err;
  }
});

// ---------------------------------------------------------------
// POST /auth/login
// ---------------------------------------------------------------
authRouter.post('/login', async (req: Request, res: Response): Promise<void> => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    Errors.validation(res, 'Invalid login data', parsed.error.flatten());
    return;
  }

  try {
    const result = await authService.login(parsed.data);
    sendSuccess(res, result);
  } catch (err) {
    if (err instanceof authService.AuthError) {
      sendError(res, 401, 'INVALID_CREDENTIALS', err.message);
      return;
    }
    throw err;
  }
});

// ---------------------------------------------------------------
// POST /auth/refresh
// ---------------------------------------------------------------
authRouter.post('/refresh', async (req: Request, res: Response): Promise<void> => {
  const parsed = RefreshSchema.safeParse(req.body);
  if (!parsed.success) {
    Errors.validation(res, 'Refresh token is required');
    return;
  }

  try {
    const tokens = await authService.refresh(parsed.data.refreshToken);
    sendSuccess(res, { tokens });
  } catch (err) {
    if (err instanceof authService.AuthError) {
      Errors.unauthorized(res);
      return;
    }
    throw err;
  }
});

// ---------------------------------------------------------------
// POST /auth/forgot-password
// Always 200 — never reveals whether the email has an account.
// ---------------------------------------------------------------
authRouter.post('/forgot-password', async (req: Request, res: Response): Promise<void> => {
  const parsed = ForgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    Errors.validation(res, 'Invalid email address');
    return;
  }
  await authService.requestPasswordReset(parsed.data.email);
  sendSuccess(res, { message: 'If that email has an account, a reset code is on its way.' });
});

// ---------------------------------------------------------------
// POST /auth/reset-password
// ---------------------------------------------------------------
authRouter.post('/reset-password', async (req: Request, res: Response): Promise<void> => {
  const parsed = ResetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    Errors.validation(res, 'Invalid reset data', parsed.error.flatten());
    return;
  }
  try {
    const { email, code, newPassword } = parsed.data;
    await authService.resetPassword(email, code, newPassword);
    sendSuccess(res, { message: 'Password updated. You can now log in.' });
  } catch (err) {
    if (err instanceof authService.AuthError) {
      sendError(res, 400, 'INVALID_RESET_CODE', err.message);
      return;
    }
    throw err;
  }
});

// ---------------------------------------------------------------
// POST /auth/dev-login  (development only — no password required)
// ---------------------------------------------------------------
authRouter.post('/dev-login', async (req: Request, res: Response): Promise<void> => {
  if (!config.isDevelopment) {
    Errors.notFound(res);
    return;
  }
  const result = await authService.devLogin();
  sendSuccess(res, result);
});

// ---------------------------------------------------------------
// POST /auth/logout  (single device)
// ---------------------------------------------------------------
authRouter.post('/logout', requireAuth, async (req: Request, res: Response): Promise<void> => {
  // Access token is short-lived; client must discard both tokens.
  // Server-side we just acknowledge.
  await authService.logout(req.user!.id);
  sendSuccess(res, { message: 'Logged out' });
});

// ---------------------------------------------------------------
// POST /auth/logout-all  (invalidates all refresh tokens)
// ---------------------------------------------------------------
authRouter.post('/logout-all', requireAuth, async (req: Request, res: Response): Promise<void> => {
  await authService.logoutAll(req.user!.id);
  sendSuccess(res, { message: 'Logged out from all devices' });
});

// ---------------------------------------------------------------
// DELETE /auth/push-token  (logout: stop pushes to this device; no auth, the token is the key)
// ---------------------------------------------------------------
authRouter.delete('/push-token', async (req: Request, res: Response): Promise<void> => {
  const token = req.body?.token;
  if (typeof token !== 'string' || token.length === 0 || token.length > 500) {
    Errors.validation(res, 'Invalid push token', {});
    return;
  }
  // Audit 9: auth is optional here (logout may run after the session is gone);
  // when a valid bearer or an issuedAt is sent, a re-registered token is spared.
  let userId: string | undefined;
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      userId = (jwt.verify(header.slice(7), config.jwt.accessSecret) as AccessTokenPayload).sub;
    } catch { /* expired or bad: fall back to token-only */ }
  }
  const rawIssued = req.body?.issuedAt;
  const issuedAt = typeof rawIssued === 'number' || typeof rawIssued === 'string' ? new Date(rawIssued) : undefined;
  await authService.deactivatePushToken(token, { userId, issuedAt });
  sendSuccess(res, { message: 'Push token removed' });
});

// ---------------------------------------------------------------
// POST /auth/push-token  (register device push token)
// ---------------------------------------------------------------
authRouter.post('/push-token', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const parsed = PushTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    Errors.validation(res, 'Invalid push token data', parsed.error.flatten());
    return;
  }

  await authService.savePushToken(req.user!.id, parsed.data.token, parsed.data.platform);
  sendSuccess(res, { message: 'Push token registered' });
});

// ---------------------------------------------------------------
// POST /auth/steam  (STEAM_AUTH.md) — 404 unless STEAM_AUTH_ENABLED=1
// body: { ticket: hex string from steamworks.js getAuthSessionTicket }
// ---------------------------------------------------------------
const SteamSchema = z.object({ ticket: z.string().regex(/^[0-9a-fA-F]{16,4096}$/, 'Invalid ticket') });

authRouter.post('/steam', async (req: Request, res: Response): Promise<void> => {
  if (!steamAuthEnabled()) { sendError(res, 404, 'NOT_FOUND', 'Not found'); return; }
  const cfg = steamConfig();
  if (!cfg) { sendError(res, 503, 'STEAM_NOT_CONFIGURED', 'Steam sign-in is not available.'); return; }
  const parsed = SteamSchema.safeParse(req.body);
  if (!parsed.success) { Errors.validation(res, 'Invalid Steam ticket', parsed.error.flatten()); return; }
  try {
    const { account, created, ownsGame } = await signInWithSteam(parsed.data.ticket, cfg, steamRepo);
    const tokens = authService.issueTokenPair({ id: account.id, username: account.username, tokenVersion: account.tokenVersion });
    sendSuccess(res, {
      user: { id: account.id, username: account.username, email: account.email, elo: account.elo, accountLevel: account.accountLevel },
      tokens, created, ownsGame,
    }, created ? 201 : 200);
  } catch (err) {
    if (err instanceof SteamVerifyError) {
      if (err.kind === 'rejected') sendError(res, 401, 'STEAM_TICKET_REJECTED', 'Steam sign-in failed.');
      else sendError(res, 503, 'STEAM_UNAVAILABLE', 'Steam is not responding. Try again.');
      return;
    }
    throw err;
  }
});

// ---------------------------------------------------------------
// POST /auth/steam/link  (signed in) body { ticket } — links that Steam account to this user
// ---------------------------------------------------------------
authRouter.post('/steam/link', requireAuth, async (req: Request, res: Response): Promise<void> => {
  if (!steamAuthEnabled()) { sendError(res, 404, 'NOT_FOUND', 'Not found'); return; }
  const cfg = steamConfig();
  if (!cfg) { sendError(res, 503, 'STEAM_NOT_CONFIGURED', 'Steam sign-in is not available.'); return; }
  const parsed = SteamSchema.safeParse(req.body);
  if (!parsed.success) { Errors.validation(res, 'Invalid Steam ticket', parsed.error.flatten()); return; }
  try {
    sendSuccess(res, await linkSteam(req.user!.id, parsed.data.ticket, cfg, steamRepo));
  } catch (err) {
    if (err instanceof SteamLinkError) { sendError(res, 409, err.code, err.message); return; }
    if (err instanceof SteamVerifyError) {
      if (err.kind === 'rejected') sendError(res, 401, 'STEAM_TICKET_REJECTED', 'Steam sign-in failed.');
      else sendError(res, 503, 'STEAM_UNAVAILABLE', 'Steam is not responding. Try again.');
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
const SteamCredentialsSchema = z.object({ email: RegisterSchema.shape.email, password: RegisterSchema.shape.password });

authRouter.post('/steam/credentials', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const parsed = SteamCredentialsSchema.safeParse(req.body);
  if (!parsed.success) { Errors.validation(res, 'Invalid email or password', parsed.error.flatten()); return; }
  const email = parsed.data.email.trim().toLowerCase();
  if (email.endsWith(STEAM_PLACEHOLDER_EMAIL_SUFFIX)) { Errors.validation(res, 'Invalid email address'); return; }
  try {
    const hash = await bcrypt.hash(parsed.data.password, 12);
    const ok = await steamRepo.setCredentials(req.user!.id, email, hash);
    if (!ok) { sendError(res, 409, 'NOT_STEAM_ONLY', 'This account already has an email and password.'); return; }
    sendSuccess(res, { email });
  } catch (err) {
    if (err instanceof authService.ConflictError) { Errors.conflict(res, err.message); return; }
    throw err;
  }
});
