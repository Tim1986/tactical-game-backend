/**
 * Sentry crash/error reporting (SEN1). Deliberately minimal and privacy-first:
 *
 *  - Reports CRASHES AND ERRORS ONLY. `tracesSampleRate: 0` means no
 *    performance tracing and no behavioural/analytics data leaves the server —
 *    the "no-tracking" ethos (GAMEPLAN SEN1). If product analytics is ever
 *    wanted, that is a separate, explicit owner decision.
 *  - INERT WITHOUT A DSN. With `SENTRY_DSN` unset, init is a no-op and every
 *    capture helper does nothing, so local dev and any un-provisioned
 *    deployment behave exactly as before this file existed.
 *
 * The owner provisions one Sentry project for the backend and sets SENTRY_DSN
 * on Railway; nothing here carries a secret.
 */
import * as Sentry from '@sentry/node';
import { config } from '../config/index.js';

/**
 * The Steam publisher key travels in Valve query strings (?key=...). Sentry's default fetch/http
 * integrations record outgoing request URLs as breadcrumbs, so scrub any `key=` value from every
 * breadcrumb and event before it leaves the server.
 */
const KEY_RE = /([?&]key=)[^&\s"']*/gi;
/**
 * AUD-A29: request bodies and headers can carry credentials and personal data (login/register
 * bodies, Authorization, refresh/push/reset tokens, emails). Any object field whose NAME looks
 * sensitive is replaced whole; inside free strings (including a raw JSON body Sentry keeps as a
 * string) bearer tokens, JSON "password"/"token"-style values and email addresses are masked.
 */
const SENSITIVE_KEY_RE = /^(key|authorization|cookie|set-cookie|x-api-key)$|passw(or)?d|passphrase|secret|token|ticket|email|otp|code_?verifier/i;
const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi;
const JSON_SECRET_RE = /("(?:[a-z_]*(?:password|token|secret|ticket|email)[a-z_]*)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const R = '[redacted]';
function scrubString(v: string): string {
  return v.replace(KEY_RE, `$1${R}`).replace(BEARER_RE, `$1${R}`).replace(JSON_SECRET_RE, `$1"${R}"`).replace(EMAIL_RE, R);
}
export function scrubSecrets<T>(value: T): T {
  if (typeof value === 'string') return scrubString(value) as T;
  if (Array.isArray(value)) return value.map(scrubSecrets) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_RE.test(k) && v != null && typeof v !== 'boolean' ? R : scrubSecrets(v);
    }
    return out as T;
  }
  return value;
}

let enabled = false;

export function initSentry(): void {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return; // no DSN → stay inert
  Sentry.init({
    dsn,
    environment: config.nodeEnv,
    release: process.env.RAILWAY_GIT_COMMIT_SHA ?? undefined,
    tracesSampleRate: 0, // errors only — never performance/behavioural data
    beforeBreadcrumb: (crumb) => scrubSecrets(crumb),
    beforeSend: (event) => scrubSecrets(event),
  });
  enabled = true;
}

export function isSentryEnabled(): boolean {
  return enabled;
}

/** Report a handled error with optional structured context. No-op if disabled. */
export function captureError(err: unknown, context?: Record<string, unknown>): void {
  if (!enabled) return;
  Sentry.captureException(err, context ? { extra: context } : undefined);
}

/** Flush buffered events before the process exits (uncaughtException path). */
export async function flushSentry(timeoutMs = 2000): Promise<void> {
  if (!enabled) return;
  try { await Sentry.flush(timeoutMs); } catch { /* best-effort on the way out */ }
}
