import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';
import { captureError } from '../observability/sentry.js';

/**
 * Minimal Resend integration over its REST API (no SDK dependency — Node's global
 * fetch is used). If no RESEND_API_KEY is configured, sending is treated as disabled
 * and callers get `{ ok: false, disabled: true }` so they can degrade gracefully.
 */

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

// The app aborts its own HTTP requests at 15s (mobile src/api/client.ts). An
// unbounded call to Resend can therefore outlive the request that is waiting on
// it, and the user sees a connection error for a request that actually arrived.
// Stay comfortably under that ceiling and fail as a normal error result.
const RESEND_TIMEOUT_MS = 8_000;

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

export interface SendEmailResult {
  ok: boolean;
  disabled?: boolean;
  id?: string;
  error?: string;
}

export function isEmailEnabled(): boolean {
  return config.email.resendApiKey.length > 0;
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  if (!isEmailEnabled()) {
    logger.warn('sendEmail called but RESEND_API_KEY is not configured — skipping send');
    return { ok: false, disabled: true };
  }

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${config.email.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.email.fromAddress,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      logger.error({ status: res.status, body }, 'Resend API returned an error');
      captureError(new Error(`Resend responded ${res.status}`), { status: res.status });
      return { ok: false, error: `Resend responded ${res.status}` };
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, id: data.id };
  } catch (err) {
    logger.error({ err }, 'Failed to reach Resend API'); captureError(err, { msg: 'Failed to reach Resend API' });
    return { ok: false, error: 'network_error' };
  }
}

/** Escape user-supplied text before embedding it in the notification HTML. */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SupportMessage {
  name: string;
  email: string;
  topic: string;
  message: string;
}

/** Deliver a support-form submission to the support inbox. */
export async function sendSupportMessage(msg: SupportMessage): Promise<SendEmailResult> {
  const safeName = escapeHtml(msg.name);
  const safeEmail = escapeHtml(msg.email);
  const safeTopic = escapeHtml(msg.topic);
  const safeMessage = escapeHtml(msg.message).replace(/\n/g, '<br>');

  const html = `
    <div style="font-family: Georgia, serif; color: #2e2013;">
      <h2 style="font-family: 'Cinzel', Georgia, serif;">New support message</h2>
      <p><strong>Topic:</strong> ${safeTopic}</p>
      <p><strong>From:</strong> ${safeName} &lt;${safeEmail}&gt;</p>
      <hr style="border:none;border-top:1px solid #cdbb8a;" />
      <p>${safeMessage}</p>
    </div>`;

  const text = `New support message
Topic: ${msg.topic}
From: ${msg.name} <${msg.email}>

${msg.message}`;

  return sendEmail({
    to: config.email.supportInbox,
    subject: `[Support] ${msg.topic} — ${msg.name}`,
    html,
    text,
    replyTo: msg.email,
  });
}
