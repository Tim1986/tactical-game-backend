import express from 'express';
import './middleware/asyncErrors.js';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { config } from './config/index.js';
import { authRouter } from './routes/auth.js';
import { userRouter } from './routes/users.js';
import { unitRouter } from './routes/units.js';
import { teamRouter } from './routes/teams.js';
import { matchRouter } from './routes/matches.js';
import { matchmakingRouter } from './routes/matchmaking.js';
import { challengeRouter, createChallengeIssueLimiter } from './routes/challenges.js';
import { requireAuth } from './middleware/auth.js';
import { achievementRouter } from './routes/achievements.js';
import { puzzleRouter } from './routes/puzzles.js';
import { leaderboardRouter } from './routes/leaderboard.js';
import { createFriendRouter } from './routes/friends.js';
import { versionRouter } from './routes/version.js';
import { entitlementRouter } from './routes/entitlements.js';
import { skinRouter } from './routes/skins.js';
import { progressRouter } from './routes/progress.js';
import { usageEventsRouter } from './routes/usageEvents.js';
import { webRouter, WEB_ROOT, webNotFound } from './routes/web.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { requireAppVersion } from './middleware/versionCheck.js';
import { sendSuccess } from './utils/response.js';
import { pingDatabase } from './db/pool.js';

/** Origin of the Steam desktop build (mobile/desktop/main.js serves the web export from app://edenmar). */
export const DESKTOP_APP_ORIGIN = 'app://edenmar';

export function createApp(): express.Application {
  const app = express();
  // UNVERIFIED (audit WEB 3, 2026-12-04): 1 hop is right for app traffic that hits
  // *.up.railway.app directly. Site traffic is Cloudflare → Railway → app, where req.ip
  // may be a shared Cloudflare edge address. Not changed without seeing req.ip /
  // X-Forwarded-For in prod logs; see mobile DECISIONS_FOR_REVIEW.md (WEB-TRUST-PROXY).
  app.set('trust proxy', 1);
  // CSP tuned for the marketing site: same-origin scripts, same-origin + Google Fonts
  // styles, self + data images. The /l/ smart-link route overrides this per response
  // with its own nonce'd policy.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          baseUri: ["'none'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      // Allow the app icon to be embedded in link previews on other origins.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  // CORS allowlist: only browser-based clients (web) are restricted by this; native iOS/Android apps are unaffected.
  // DESKTOP_APP_ORIGIN: the Steam desktop build (Electron) loads the game from its own privileged `app://edenmar` scheme,
  // so its requests carry exactly that Origin. Only an Electron app we ship can produce it (a web page cannot claim a
  // custom-scheme origin), and 'null' (file://, sandboxed iframes, data: URLs) stays refused. Non-browser clients ignore
  // CORS either way: this list only decides which BROWSER pages may read our answers.
  const corsOrigins = ['http://localhost:8081', config.web.origin, DESKTOP_APP_ORIGIN].filter(Boolean);
  app.use(cors({ origin: corsOrigins, methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'X-App-Version'] }));
  const authLimiter = rateLimit({ windowMs: config.rateLimit.auth.windowMs, max: config.rateLimit.auth.max, standardHeaders: true, legacyHeaders: false, message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } } });
  const apiLimiter = rateLimit({ windowMs: config.rateLimit.api.windowMs, max: config.rateLimit.api.max, standardHeaders: true, legacyHeaders: false, message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } } });
  // Coarse per-IP limiter before body parsing so malformed bodies are rate limited too (audit S3).
  app.use(rateLimit({ windowMs: 60_000, max: 600, standardHeaders: true, legacyHeaders: false, message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } } }));
  app.use(express.json({ limit: '100kb' }));
  // Audit WEB 1: /health touches the DB (SELECT 1, 2 s cap) so an uptime monitor sees a dead Postgres.
  app.get('/health', async (_req: express.Request, res: express.Response) => {
    const db = await pingDatabase(2000);
    const body = { status: db ? 'ok' : 'degraded', db: db ? 'ok' : 'down', timestamp: new Date().toISOString() };
    if (db) sendSuccess(res, body);
    else res.status(503).json({ success: false, data: body, error: { code: 'DB_UNAVAILABLE', message: 'Database unreachable' } });
  });

  // Public website: dynamic routes (smart links, support, config, association files)
  // first, then static assets from backend/web (serves index.html at '/').
  app.use('/', webRouter);
  app.use(express.static(WEB_ROOT, { extensions: ['html'], maxAge: '1h' }));

  // AUDIT RC124 #7: the strict limiter guards only credential guessing. Session
  // housekeeping (refresh, logout, push-token register/unregister) runs on every
  // launch and account switch and gets the general API limit instead, so a few
  // account switches cannot lock out login.
  const AUTH_HOUSEKEEPING = new Set(['/refresh', '/logout', '/logout-all', '/push-token']);
  app.use('/auth', (req: express.Request, res: express.Response, next: express.NextFunction) =>
    (AUTH_HOUSEKEEPING.has(req.path) ? apiLimiter : authLimiter)(req, res, next), authRouter);
  app.use('/users', apiLimiter, userRouter);
  app.use('/units', apiLimiter, unitRouter);
  app.use('/teams', apiLimiter, teamRouter);
  app.use('/matches', apiLimiter, requireAppVersion, matchRouter);
  app.use('/matchmaking', apiLimiter, requireAppVersion, matchmakingRouter);
  // requireAuth first so the S3 issue limiter keys on the user (the router's own requireAuth re-runs harmlessly).
  app.use('/challenges', apiLimiter, requireAppVersion, requireAuth, createChallengeIssueLimiter(), challengeRouter);
  app.use('/achievements', apiLimiter, achievementRouter);
  // No requireAppVersion: puzzle progress is a personal record, and an outdated
  // client must not silently lose a streak while waiting to update.
  app.use('/puzzles', apiLimiter, puzzleRouter);
  app.use('/leaderboard', apiLimiter, leaderboardRouter);
  app.use('/entitlements', apiLimiter, entitlementRouter);
  app.use('/skins', apiLimiter, skinRouter);
  app.use('/progress', apiLimiter, progressRouter);
  app.use('/events', usageEventsRouter);
  // Friends: no requireAppVersion (not gameplay; an old app should still see its list).
  app.use('/friends', apiLimiter, createFriendRouter());
  app.use('/version', apiLimiter, versionRouter);
  // API paths get a JSON 404; everything else gets the branded web 404.
  const API_PREFIXES = ['/auth', '/users', '/units', '/teams', '/matches', '/matchmaking', '/challenges', '/achievements', '/leaderboard', '/version', '/puzzles', '/friends'];
  app.use((req, res, next) => {
    if (API_PREFIXES.some(p => req.path.startsWith(p))) return notFoundHandler(req, res);
    webNotFound(req, res);
  });
  app.use(errorHandler);
  return app;
}
