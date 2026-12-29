"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOKEN_RE = exports.signupSchema = void 0;
exports.confirmUrl = confirmUrl;
exports.unsubscribeUrl = unsubscribeUrl;
exports.sendConfirmationEmail = sendConfirmationEmail;
exports.requestSignup = requestSignup;
exports.confirmSignup = confirmSignup;
exports.unsubscribe = unsubscribe;
const node_crypto_1 = __importDefault(require("node:crypto"));
const zod_1 = require("zod");
const index_js_1 = require("../config/index.js");
const pool_js_1 = require("../db/pool.js");
const email_js_1 = require("./email.js");
/**
 * "Get launch news" list: double opt-in. A row is `pending` until the address
 * owner clicks the link in the confirmation email. Only `confirmed` rows may
 * ever be mailed. Every later email must carry the unsubscribe link.
 */
exports.signupSchema = zod_1.z.object({
    email: zod_1.z.string().trim().toLowerCase().email().max(200),
    source: zod_1.z.string().trim().regex(/^[a-z0-9_-]{1,40}$/i).default('site'),
    consent: zod_1.z.literal(true),
});
exports.TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const RESEND_COOLDOWN_MIN = 10;
const newToken = () => node_crypto_1.default.randomBytes(24).toString('base64url');
const base = () => index_js_1.config.web.origin.replace(/\/+$/, '');
function confirmUrl(token) { return `${base()}/launch-news/confirm/${token}`; }
function unsubscribeUrl(token) { return `${base()}/launch-news/unsubscribe/${token}`; }
async function sendConfirmationEmail(email, confirmToken, unsubToken) {
    const link = confirmUrl(confirmToken);
    const unsub = unsubscribeUrl(unsubToken);
    const text = `Please confirm you'd like Edenmar launch news.

Confirm: ${link}

If you didn't ask for this, ignore this email and nothing will be sent to you.
Not interested: ${unsub}`;
    const html = `<div style="font-family: Georgia, serif; color: #2e2013;">
  <h2 style="font-family: 'Cinzel', Georgia, serif;">Confirm your sign-up</h2>
  <p>Someone (hopefully you) asked for Edenmar launch news at this address. One click and you're on the list:</p>
  <p><a href="${link}" style="display:inline-block;padding:12px 22px;background:#b8892e;color:#2e2013;text-decoration:none;font-weight:bold;border-radius:6px;">Confirm my email</a></p>
  <p style="color:#7a6c50;font-size:13px;">If you didn't ask for this, ignore this email and nothing will be sent to you. <a href="${unsub}">Not interested</a>.</p>
</div>`;
    return (0, email_js_1.sendEmail)({ to: email, subject: 'Confirm your Edenmar launch news sign-up', html, text });
}
/**
 * Record a sign-up request and send the confirmation email when appropriate.
 * Callers must give the same public answer however this resolves (no account
 * enumeration), so the return value is for logging/tests only.
 */
async function requestSignup(email, source) {
    const found = await (0, pool_js_1.query)(`SELECT id, status, confirm_token, unsubscribe_token,
            (last_confirm_sent_at IS NOT NULL AND last_confirm_sent_at > NOW() - ($2 || ' minutes')::interval) AS recently_sent
       FROM launch_signups WHERE LOWER(email) = LOWER($1)`, [email, String(RESEND_COOLDOWN_MIN)]);
    let confirmToken;
    let unsubToken;
    const row = found.rows[0];
    if (!row) {
        confirmToken = newToken();
        unsubToken = newToken();
        await (0, pool_js_1.query)(`INSERT INTO launch_signups (email, source, confirm_token, unsubscribe_token)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [email, source, confirmToken, unsubToken]);
    }
    else if (row.status === 'confirmed') {
        return 'already_confirmed';
    }
    else {
        if (row.recently_sent)
            return 'throttled';
        confirmToken = row.confirm_token;
        unsubToken = row.unsubscribe_token;
        // A previously unsubscribed address that asks again is a fresh consent.
        await (0, pool_js_1.query)(`UPDATE launch_signups SET status = 'pending', consent_at = NOW(), unsubscribed_at = NULL, source = $2 WHERE id = $1`, [row.id, source]);
    }
    const sent = await sendConfirmationEmail(email, confirmToken, unsubToken);
    if (!sent.ok)
        return 'send_failed';
    await (0, pool_js_1.query)(`UPDATE launch_signups SET last_confirm_sent_at = NOW() WHERE LOWER(email) = LOWER($1)`, [email]);
    return 'sent';
}
/** Mark confirmed. False when the token is unknown. */
async function confirmSignup(token) {
    const r = await (0, pool_js_1.query)(`UPDATE launch_signups
        SET status = 'confirmed', confirmed_at = COALESCE(confirmed_at, NOW()), unsubscribed_at = NULL
      WHERE confirm_token = $1 AND status <> 'unsubscribed'
      RETURNING id`, [token]);
    // Unknown token, or an unsubscribed row (an old confirm link must not revive it).
    return (r.rowCount ?? 0) > 0;
}
/** Mark unsubscribed. False when the token is unknown. */
async function unsubscribe(token) {
    const r = await (0, pool_js_1.query)(`UPDATE launch_signups
        SET status = 'unsubscribed', unsubscribed_at = COALESCE(unsubscribed_at, NOW())
      WHERE unsubscribe_token = $1
      RETURNING id`, [token]);
    return (r.rowCount ?? 0) > 0;
}
//# sourceMappingURL=launchSignup.js.map