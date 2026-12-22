import crypto from 'node:crypto';
import { z } from 'zod';
import { config } from '../config/index.js';
import { query } from '../db/pool.js';
import { sendEmail, SendEmailResult } from './email.js';

/**
 * "Get launch news" list: double opt-in. A row is `pending` until the address
 * owner clicks the link in the confirmation email. Only `confirmed` rows may
 * ever be mailed. Every later email must carry the unsubscribe link.
 */

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  source: z.string().trim().regex(/^[a-z0-9_-]{1,40}$/i).default('site'),
  consent: z.literal(true),
});

export const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const RESEND_COOLDOWN_MIN = 10;

const newToken = (): string => crypto.randomBytes(24).toString('base64url');
const base = (): string => config.web.origin.replace(/\/+$/, '');

interface Row {
  id: string;
  status: 'pending' | 'confirmed' | 'unsubscribed';
  confirm_token: string;
  unsubscribe_token: string;
  recently_sent: boolean;
}

export function confirmUrl(token: string): string { return `${base()}/launch-news/confirm/${token}`; }
export function unsubscribeUrl(token: string): string { return `${base()}/launch-news/unsubscribe/${token}`; }

export async function sendConfirmationEmail(email: string, confirmToken: string, unsubToken: string): Promise<SendEmailResult> {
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
  return sendEmail({ to: email, subject: 'Confirm your Edenmar launch news sign-up', html, text });
}

/**
 * Record a sign-up request and send the confirmation email when appropriate.
 * Callers must give the same public answer however this resolves (no account
 * enumeration), so the return value is for logging/tests only.
 */
export async function requestSignup(email: string, source: string): Promise<'sent' | 'already_confirmed' | 'throttled' | 'send_failed'> {
  const found = await query<Row>(
    `SELECT id, status, confirm_token, unsubscribe_token,
            (last_confirm_sent_at IS NOT NULL AND last_confirm_sent_at > NOW() - ($2 || ' minutes')::interval) AS recently_sent
       FROM launch_signups WHERE LOWER(email) = LOWER($1)`,
    [email, String(RESEND_COOLDOWN_MIN)],
  );
  let confirmToken: string;
  let unsubToken: string;
  const row = found.rows[0];
  if (!row) {
    confirmToken = newToken();
    unsubToken = newToken();
    await query(
      `INSERT INTO launch_signups (email, source, confirm_token, unsubscribe_token)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [email, source, confirmToken, unsubToken],
    );
  } else if (row.status === 'confirmed') {
    return 'already_confirmed';
  } else {
    if (row.recently_sent) return 'throttled';
    confirmToken = row.confirm_token;
    unsubToken = row.unsubscribe_token;
    // A previously unsubscribed address that asks again is a fresh consent.
    await query(
      `UPDATE launch_signups SET status = 'pending', consent_at = NOW(), unsubscribed_at = NULL, source = $2 WHERE id = $1`,
      [row.id, source],
    );
  }
  const sent = await sendConfirmationEmail(email, confirmToken, unsubToken);
  if (!sent.ok) return 'send_failed';
  await query(`UPDATE launch_signups SET last_confirm_sent_at = NOW() WHERE LOWER(email) = LOWER($1)`, [email]);
  return 'sent';
}

/** Mark confirmed. False when the token is unknown. */
export async function confirmSignup(token: string): Promise<boolean> {
  const r = await query(
    `UPDATE launch_signups
        SET status = 'confirmed', confirmed_at = COALESCE(confirmed_at, NOW()), unsubscribed_at = NULL
      WHERE confirm_token = $1 AND status <> 'unsubscribed'
      RETURNING id`,
    [token],
  );
  // Unknown token, or an unsubscribed row (an old confirm link must not revive it).
  return (r.rowCount ?? 0) > 0;
}

/** Mark unsubscribed. False when the token is unknown. */
export async function unsubscribe(token: string): Promise<boolean> {
  const r = await query(
    `UPDATE launch_signups
        SET status = 'unsubscribed', unsubscribed_at = COALESCE(unsubscribed_at, NOW())
      WHERE unsubscribe_token = $1
      RETURNING id`,
    [token],
  );
  return (r.rowCount ?? 0) > 0;
}
