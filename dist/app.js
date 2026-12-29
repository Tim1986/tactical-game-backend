"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DESKTOP_APP_ORIGIN = void 0;
exports.createApp = createApp;
const express_1 = __importDefault(require("express"));
require("./middleware/asyncErrors.js");
const helmet_1 = __importDefault(require("helmet"));
const cors_1 = __importDefault(require("cors"));
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const index_js_1 = require("./config/index.js");
const auth_js_1 = require("./routes/auth.js");
const users_js_1 = require("./routes/users.js");
const units_js_1 = require("./routes/units.js");
const teams_js_1 = require("./routes/teams.js");
const matches_js_1 = require("./routes/matches.js");
const matchmaking_js_1 = require("./routes/matchmaking.js");
const challenges_js_1 = require("./routes/challenges.js");
const auth_js_2 = require("./middleware/auth.js");
const achievements_js_1 = require("./routes/achievements.js");
const puzzles_js_1 = require("./routes/puzzles.js");
const leaderboard_js_1 = require("./routes/leaderboard.js");
const friends_js_1 = require("./routes/friends.js");
const version_js_1 = require("./routes/version.js");
const entitlements_js_1 = require("./routes/entitlements.js");
const skins_js_1 = require("./routes/skins.js");
const progress_js_1 = require("./routes/progress.js");
const usageEvents_js_1 = require("./routes/usageEvents.js");
const web_js_1 = require("./routes/web.js");
const errorHandler_js_1 = require("./middleware/errorHandler.js");
const versionCheck_js_1 = require("./middleware/versionCheck.js");
const response_js_1 = require("./utils/response.js");
const pool_js_1 = require("./db/pool.js");
/** Origin of the Steam desktop build (mobile/desktop/main.js serves the web export from app://edenmar). */
exports.DESKTOP_APP_ORIGIN = 'app://edenmar';
function createApp() {
    const app = (0, express_1.default)();
    // UNVERIFIED (audit WEB 3, 2026-12-04): 1 hop is right for app traffic that hits
    // *.up.railway.app directly. Site traffic is Cloudflare → Railway → app, where req.ip
    // may be a shared Cloudflare edge address. Not changed without seeing req.ip /
    // X-Forwarded-For in prod logs; see mobile DECISIONS_FOR_REVIEW.md (WEB-TRUST-PROXY).
    app.set('trust proxy', 1);
    // CSP tuned for the marketing site: same-origin scripts, same-origin + Google Fonts
    // styles, self + data images. The /l/ smart-link route overrides this per response
    // with its own nonce'd policy.
    app.use((0, helmet_1.default)({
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
    }));
    // CORS allowlist: only browser-based clients (web) are restricted by this; native iOS/Android apps are unaffected.
    // DESKTOP_APP_ORIGIN: the Steam desktop build (Electron) loads the game from its own privileged `app://edenmar` scheme,
    // so its requests carry exactly that Origin. Only an Electron app we ship can produce it (a web page cannot claim a
    // custom-scheme origin), and 'null' (file://, sandboxed iframes, data: URLs) stays refused. Non-browser clients ignore
    // CORS either way: this list only decides which BROWSER pages may read our answers.
    const corsOrigins = ['http://localhost:8081', index_js_1.config.web.origin, exports.DESKTOP_APP_ORIGIN].filter(Boolean);
    app.use((0, cors_1.default)({ origin: corsOrigins, methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'X-App-Version'] }));
    const authLimiter = (0, express_rate_limit_1.default)({ windowMs: index_js_1.config.rateLimit.auth.windowMs, max: index_js_1.config.rateLimit.auth.max, standardHeaders: true, legacyHeaders: false, message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } } });
    const apiLimiter = (0, express_rate_limit_1.default)({ windowMs: index_js_1.config.rateLimit.api.windowMs, max: index_js_1.config.rateLimit.api.max, standardHeaders: true, legacyHeaders: false, message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } } });
    // Coarse per-IP limiter before body parsing so malformed bodies are rate limited too (audit S3).
    app.use((0, express_rate_limit_1.default)({ windowMs: 60_000, max: 600, standardHeaders: true, legacyHeaders: false, message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } } }));
    app.use(express_1.default.json({ limit: '100kb' }));
    // Audit WEB 1: /health touches the DB (SELECT 1, 2 s cap) so an uptime monitor sees a dead Postgres.
    app.get('/health', async (_req, res) => {
        const db = await (0, pool_js_1.pingDatabase)(2000);
        const body = { status: db ? 'ok' : 'degraded', db: db ? 'ok' : 'down', timestamp: new Date().toISOString() };
        if (db)
            (0, response_js_1.sendSuccess)(res, body);
        else
            res.status(503).json({ success: false, data: body, error: { code: 'DB_UNAVAILABLE', message: 'Database unreachable' } });
    });
    // Public website: dynamic routes (smart links, support, config, association files)
    // first, then static assets from backend/web (serves index.html at '/').
    app.use('/', web_js_1.webRouter);
    app.use(express_1.default.static(web_js_1.WEB_ROOT, { extensions: ['html'], maxAge: '1h' }));
    // AUDIT RC124 #7: the strict limiter guards only credential guessing. Session
    // housekeeping (refresh, logout, push-token register/unregister) runs on every
    // launch and account switch and gets the general API limit instead, so a few
    // account switches cannot lock out login.
    const AUTH_HOUSEKEEPING = new Set(['/refresh', '/logout', '/logout-all', '/push-token']);
    app.use('/auth', (req, res, next) => (AUTH_HOUSEKEEPING.has(req.path) ? apiLimiter : authLimiter)(req, res, next), auth_js_1.authRouter);
    app.use('/users', apiLimiter, users_js_1.userRouter);
    app.use('/units', apiLimiter, units_js_1.unitRouter);
    app.use('/teams', apiLimiter, teams_js_1.teamRouter);
    app.use('/matches', apiLimiter, versionCheck_js_1.requireAppVersion, matches_js_1.matchRouter);
    app.use('/matchmaking', apiLimiter, versionCheck_js_1.requireAppVersion, matchmaking_js_1.matchmakingRouter);
    // requireAuth first so the S3 issue limiter keys on the user (the router's own requireAuth re-runs harmlessly).
    app.use('/challenges', apiLimiter, versionCheck_js_1.requireAppVersion, auth_js_2.requireAuth, (0, challenges_js_1.createChallengeIssueLimiter)(), challenges_js_1.challengeRouter);
    app.use('/achievements', apiLimiter, achievements_js_1.achievementRouter);
    // No requireAppVersion: puzzle progress is a personal record, and an outdated
    // client must not silently lose a streak while waiting to update.
    app.use('/puzzles', apiLimiter, puzzles_js_1.puzzleRouter);
    app.use('/leaderboard', apiLimiter, leaderboard_js_1.leaderboardRouter);
    app.use('/entitlements', apiLimiter, entitlements_js_1.entitlementRouter);
    app.use('/skins', apiLimiter, skins_js_1.skinRouter);
    app.use('/progress', apiLimiter, progress_js_1.progressRouter);
    app.use('/events', usageEvents_js_1.usageEventsRouter);
    // Friends: no requireAppVersion (not gameplay; an old app should still see its list).
    app.use('/friends', apiLimiter, (0, friends_js_1.createFriendRouter)());
    app.use('/version', apiLimiter, version_js_1.versionRouter);
    // API paths get a JSON 404; everything else gets the branded web 404.
    const API_PREFIXES = ['/auth', '/users', '/units', '/teams', '/matches', '/matchmaking', '/challenges', '/achievements', '/leaderboard', '/version', '/puzzles', '/friends'];
    app.use((req, res, next) => {
        if (API_PREFIXES.some(p => req.path.startsWith(p)))
            return (0, errorHandler_js_1.notFoundHandler)(req, res);
        (0, web_js_1.webNotFound)(req, res);
    });
    app.use(errorHandler_js_1.errorHandler);
    return app;
}
//# sourceMappingURL=app.js.map