"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.webRouter = exports.WEB_ROOT = void 0;
exports.fallbackUrl = fallbackUrl;
exports.webNotFound = webNotFound;
const express_1 = require("express");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_path_1 = __importDefault(require("node:path"));
const zod_1 = require("zod");
const index_js_1 = require("../config/index.js");
const response_js_1 = require("../utils/response.js");
const email_js_1 = require("../services/email.js");
const logger_js_1 = require("../utils/logger.js");
const launchSignup_js_1 = require("../services/launchSignup.js");
const sentry_js_1 = require("../observability/sentry.js");
// Compiles to CommonJS, so __dirname is available natively.
// backend/dist/routes/web.js -> backend/web  (and src/routes -> backend/web in dev)
exports.WEB_ROOT = node_path_1.default.resolve(__dirname, '../../web');
exports.webRouter = (0, express_1.Router)();
/** Escape a string for safe embedding inside an HTML attribute or text node. */
function esc(s) {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
// ── /site-config.js — env-driven front-end config ──────────────────────────
// Static HTML stays cacheable; the environment-specific bits live here.
exports.webRouter.get('/site-config.js', (_req, res) => {
    // Store URLs are pasted into env by hand — quietly strip any stray
    // whitespace so a typo ("id 123") doesn't ship a broken store link.
    const clean = (s) => (s || '').replace(/\s+/g, '');
    const cfg = {
        appStoreUrl: clean(index_js_1.config.web.appStoreUrl),
        playStoreUrl: clean(index_js_1.config.web.playStoreUrl),
        downloadUrl: clean(index_js_1.config.web.downloadFallbackUrl),
        supportEmail: (index_js_1.config.web.supportEmail || '').trim(),
        launchNewsEnabled: index_js_1.config.web.launchNewsEnabled === true,
    };
    res.type('application/javascript');
    // no-store: this is env-driven config — a cached copy (Cloudflare defaults
    // to hours at the edge) makes store-URL changes invisible for half a day.
    res.setHeader('Cache-Control', 'no-store');
    res.send(`window.SITE_CONFIG = ${JSON.stringify(cfg)};`);
});
// ── POST /api/support — support form → Resend ──────────────────────────────
const supportLimiter = (0, express_rate_limit_1.default)({
    windowMs: 60 * 60 * 1000,
    max: 8,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many messages. Please try again later or email us directly.' } },
});
const supportSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(1).max(120),
    email: zod_1.z.string().trim().email().max(200),
    topic: zod_1.z.string().trim().max(80).default('General question'),
    message: zod_1.z.string().trim().min(1).max(4000),
    // Honeypot: real users leave this blank; bots tend to fill every field.
    website: zod_1.z.string().max(0).optional(),
});
exports.webRouter.post('/api/support', supportLimiter, async (req, res) => {
    // A filled honeypot gets a fake success so the bot learns nothing (audit WEB 3).
    const body = (req.body ?? {});
    if (typeof body.website === 'string' && body.website.trim() !== '') {
        (0, response_js_1.sendSuccess)(res, { sent: true });
        return;
    }
    const parsed = supportSchema.safeParse(body);
    if (!parsed.success) {
        (0, response_js_1.sendError)(res, 422, 'VALIDATION_ERROR', 'Please provide your name, a valid email, and a message.');
        return;
    }
    const { name, email, topic, message } = parsed.data;
    if (!(0, email_js_1.isEmailEnabled)()) {
        (0, response_js_1.sendError)(res, 503, 'EMAIL_DISABLED', `Our contact form isn't available right now. Please email us directly at ${index_js_1.config.web.supportEmail}.`);
        return;
    }
    const result = await (0, email_js_1.sendSupportMessage)({ name, email, topic, message });
    if (!result.ok) {
        logger_js_1.logger.error({ result }, 'Support message failed to send');
        (0, sentry_js_1.captureError)(new Error('Support message failed to send'), { result });
        (0, response_js_1.sendError)(res, 502, 'SEND_FAILED', `We couldn't send your message. Please email us directly at ${index_js_1.config.web.supportEmail}.`);
        return;
    }
    (0, response_js_1.sendSuccess)(res, { sent: true });
});
// ── "Get launch news" sign-up (double opt-in) ──────────────────────────────
// Behind LAUNCH_NEWS_ENABLED (default off). The response never reveals whether
// an address is already on the list.
const launchLimiter = (0, express_rate_limit_1.default)({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please try again later.' } },
});
exports.webRouter.post('/api/launch-signup', launchLimiter, async (req, res) => {
    if (!index_js_1.config.web.launchNewsEnabled) {
        (0, response_js_1.sendError)(res, 503, 'SIGNUP_DISABLED', 'Launch news sign-up is not open yet.');
        return;
    }
    const body = (req.body ?? {});
    // Honeypot: fake success so bots learn nothing.
    if (typeof body.website === 'string' && body.website.trim() !== '') {
        (0, response_js_1.sendSuccess)(res, { pending: true });
        return;
    }
    const parsed = launchSignup_js_1.signupSchema.safeParse({ ...body, source: body.source ?? undefined });
    if (!parsed.success) {
        (0, response_js_1.sendError)(res, 422, 'VALIDATION_ERROR', 'Please enter a valid email address and tick the consent box.');
        return;
    }
    if (!(0, email_js_1.isEmailEnabled)()) {
        (0, response_js_1.sendError)(res, 503, 'EMAIL_DISABLED', 'Sign-up is not available right now. Please try again later.');
        return;
    }
    try {
        const outcome = await (0, launchSignup_js_1.requestSignup)(parsed.data.email, parsed.data.source);
        if (outcome === 'send_failed') {
            logger_js_1.logger.error('Launch signup confirmation failed to send');
            (0, sentry_js_1.captureError)(new Error('Launch signup confirmation failed to send'));
            (0, response_js_1.sendError)(res, 502, 'SEND_FAILED', "We couldn't send the confirmation email. Please try again later.");
            return;
        }
    }
    catch (err) {
        logger_js_1.logger.error({ err }, 'Launch signup failed');
        (0, sentry_js_1.captureError)(err, { msg: 'Launch signup failed' });
        (0, response_js_1.sendError)(res, 500, 'INTERNAL', 'Something went wrong. Please try again later.');
        return;
    }
    (0, response_js_1.sendSuccess)(res, { pending: true });
});
function launchPage(res, status, heading, message) {
    res.status(status).type('html').setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${esc(heading)} — Edenmar</title>
<link rel="icon" href="/assets/favicon-v2.png" /><link rel="stylesheet" href="/styles.css" /></head>
<body><main class="page"><div class="wrap prose" style="text-align:center">
<h1>${esc(heading)}</h1><p class="lede" style="margin:0 auto 24px">${esc(message)}</p>
<p><a class="btn" href="/">Back to Edenmar</a></p></div></main></body></html>`);
}
exports.webRouter.get('/launch-news/confirm/:token', async (req, res) => {
    const token = String(req.params.token);
    if (!index_js_1.config.web.launchNewsEnabled || !launchSignup_js_1.TOKEN_RE.test(token)) {
        launchPage(res, 404, 'Link not valid', 'This confirmation link is not valid.');
        return;
    }
    try {
        const ok = await (0, launchSignup_js_1.confirmSignup)(token);
        if (!ok) {
            launchPage(res, 404, 'Link not valid', 'This confirmation link is not valid or is no longer active. You can sign up again from the home page.');
            return;
        }
        launchPage(res, 200, "You're on the list", "Thanks, your email is confirmed. We'll write when there is real news, and every message has an unsubscribe link.");
    }
    catch (err) {
        (0, sentry_js_1.captureError)(err, { msg: 'Launch confirm failed' });
        launchPage(res, 500, 'Something went wrong', 'Please try the link again in a moment.');
    }
});
exports.webRouter.get('/launch-news/unsubscribe/:token', async (req, res) => {
    const token = String(req.params.token);
    if (!index_js_1.config.web.launchNewsEnabled || !launchSignup_js_1.TOKEN_RE.test(token)) {
        launchPage(res, 404, 'Link not valid', 'This unsubscribe link is not valid.');
        return;
    }
    try {
        const ok = await (0, launchSignup_js_1.unsubscribe)(token);
        if (!ok) {
            launchPage(res, 404, 'Link not valid', 'This unsubscribe link is not valid.');
            return;
        }
        launchPage(res, 200, 'Unsubscribed', "You won't get any more launch news from us.");
    }
    catch (err) {
        (0, sentry_js_1.captureError)(err, { msg: 'Launch unsubscribe failed' });
        launchPage(res, 500, 'Something went wrong', 'Please try the link again in a moment, or email support.');
    }
});
// ── GET /l/:kind/:token — smart deep link ──────────────────────────────────
// Tries to open the app via its custom scheme; if that fails (app not installed),
// falls back to the store / download page after a short delay. OG tags make the
// link preview nicely in iMessage etc.
const KIND_MAP = {
    p: { scheme: 'puzzle', label: 'Daily Puzzle' },
    i: { scheme: 'invite', label: 'Challenge' },
    f: { scheme: 'friend', label: 'Friend request' },
};
/**
 * Store for this visitor: Android → Google Play, iOS → App Store, anything else
 * the first store that exists. Before listings exist, the download page.
 */
function fallbackUrl(userAgent = '') {
    const ua = userAgent.toLowerCase();
    const play = index_js_1.config.web.playStoreUrl;
    const apple = index_js_1.config.web.appStoreUrl;
    const dl = index_js_1.config.web.downloadFallbackUrl;
    if (/android/.test(ua))
        return play || dl || '/';
    if (/iphone|ipad|ipod|macintosh.*mobile/.test(ua))
        return apple || dl || '/';
    return apple || play || dl || '/';
}
exports.webRouter.get('/l/:kind/:token', (req, res) => {
    const kindKey = String(req.params.kind);
    const kind = KIND_MAP[kindKey];
    const token = String(req.params.token);
    // Validate token shape to keep the reflected value tightly constrained.
    if (!kind || !/^[A-Za-z0-9_-]{1,64}$/.test(token)) {
        res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><title>Not found</title><p>This link is invalid or has expired.</p>');
        return;
    }
    const appUrl = `${index_js_1.config.web.appScheme}://${kind.scheme}/${token}`;
    const store = fallbackUrl(String(req.headers['user-agent'] ?? ''));
    res.setHeader('Vary', 'User-Agent');
    const title = `Edenmar — ${kind.label}`;
    const desc = kind.scheme === 'invite'
        ? 'A friend has challenged you to a tactical duel. Tap to accept in Edenmar.'
        : kind.scheme === 'friend'
            ? 'Add me as a friend in Edenmar. Tap to send a friend request.'
            : 'Can you solve today\'s puzzle? Tap to play in Edenmar.';
    // Per-response CSP allowing exactly one nonce'd inline script.
    const nonce = node_crypto_1.default.randomBytes(16).toString('base64');
    res.setHeader('Content-Security-Policy', `default-src 'self'; img-src 'self' data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'`);
    const isInvite = kind.scheme === 'invite';
    const inviteCodeHtml = isInvite
        ? `<div class="code">${esc(token)}</div>
       <p class="hint">Already installed? Open the app and tap <strong>Have an invite code?</strong> on the home screen, then enter the code above.</p>`
        : '';
    res.type('html').send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:image" content="${esc(index_js_1.config.web.origin)}/assets/icon.png" />
<meta name="description" content="${esc(desc)}" />
<link rel="icon" href="/assets/favicon.png" />
<style nonce="${nonce}">
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:#f1e7c9;
         color:#2e2013; font-family:Georgia,serif; text-align:center; padding:24px; }
  .box { max-width:420px; }
  img { width:96px; height:96px; border-radius:22%; box-shadow:0 10px 30px rgba(46,32,19,.25); }
  h1 { font-size:24px; margin:22px 0 6px; }
  p { color:#7a6c50; }
  a.btn { display:inline-block; margin-top:18px; padding:13px 26px; border-radius:6px;
          background:#b8892e; color:#2e2013; border:1px solid #8a6a1f; font-weight:bold;
          text-decoration:none; }
  .code { margin:16px 0; padding:12px 20px; background:#e9dcb4; border:1px solid #cdbb8a; border-radius:8px;
          font-family:monospace; font-size:22px; letter-spacing:3px; color:#2e2013; }
  .hint { font-size:13px; }
</style>
</head>
<body>
<div class="box">
  <img src="/assets/icon.png" alt="Edenmar" />
  <h1>${esc(title)}</h1>
  ${inviteCodeHtml}
  <p id="msg">Opening Edenmar…</p>
  <a class="btn" id="fallback" href="${esc(store)}">Get the Game</a>
</div>
<script nonce="${nonce}">
(function () {
  var appUrl = ${JSON.stringify(appUrl)};
  var store = ${JSON.stringify(store)};
  var opened = false;
  function markHidden(){ opened = true; }
  document.addEventListener('visibilitychange', function(){ if (document.hidden) markHidden(); });
  window.addEventListener('pagehide', markHidden);
  // Try to open the app.
  window.location = appUrl;
  // If we're still here after a moment, the app isn't installed.
  setTimeout(function () {
    if (!opened) {
      document.getElementById('msg').textContent = 'Don\\'t have the app yet? Download it to continue.';
      if (store && store !== '/') window.location = store;
    }
  }, 1600);
})();
</script>
</body>
</html>`);
});
// ── Universal Links / App Links association files ──────────────────────────
// Served only when the corresponding env values are set; otherwise 404 so the
// platforms treat the domain as not-yet-associated (safe default).
// ── Static SEO / crawl files ─────────────────────────────────────────────────
exports.webRouter.get('/robots.txt', (_req, res) => {
    res.type('text/plain').sendFile(node_path_1.default.join(exports.WEB_ROOT, 'robots.txt'));
});
exports.webRouter.get('/sitemap.xml', (_req, res) => {
    res.type('application/xml').sendFile(node_path_1.default.join(exports.WEB_ROOT, 'sitemap.xml'));
});
// OG card template — owner screenshots at 1200×630 to produce og-image.png.
exports.webRouter.get('/og-template', (_req, res) => {
    res.type('html').sendFile(node_path_1.default.join(exports.WEB_ROOT, 'og-template.html'));
});
exports.webRouter.get('/.well-known/apple-app-site-association', (_req, res) => {
    if (!index_js_1.config.web.iosAppId) {
        res.status(404).end();
        return;
    }
    res.type('application/json').json({
        applinks: {
            apps: [],
            details: [{ appID: index_js_1.config.web.iosAppId, paths: ['/l/*'] }],
        },
    });
});
exports.webRouter.get('/.well-known/assetlinks.json', (_req, res) => {
    if (!index_js_1.config.web.androidSha256) {
        res.status(404).end();
        return;
    }
    res.type('application/json').json([
        {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: {
                namespace: 'android_app',
                package_name: index_js_1.config.web.androidPackage,
                sha256_cert_fingerprints: [index_js_1.config.web.androidSha256],
            },
        },
    ]);
});
/** Serve the branded 404 page — call this from app.ts AFTER all API routers. */
function webNotFound(_req, res) {
    res.status(404).type('html').sendFile(node_path_1.default.join(exports.WEB_ROOT, '404.html'));
}
//# sourceMappingURL=web.js.map