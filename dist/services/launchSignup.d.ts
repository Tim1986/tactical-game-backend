import { z } from 'zod';
import { SendEmailResult } from './email.js';
/**
 * "Get launch news" list: double opt-in. A row is `pending` until the address
 * owner clicks the link in the confirmation email. Only `confirmed` rows may
 * ever be mailed. Every later email must carry the unsubscribe link.
 */
export declare const signupSchema: z.ZodObject<{
    email: z.ZodString;
    source: z.ZodDefault<z.ZodString>;
    consent: z.ZodLiteral<true>;
}, "strip", z.ZodTypeAny, {
    email: string;
    source: string;
    consent: true;
}, {
    email: string;
    consent: true;
    source?: string | undefined;
}>;
export declare const TOKEN_RE: RegExp;
export declare function confirmUrl(token: string): string;
export declare function unsubscribeUrl(token: string): string;
export declare function sendConfirmationEmail(email: string, confirmToken: string, unsubToken: string): Promise<SendEmailResult>;
/**
 * Record a sign-up request and send the confirmation email when appropriate.
 * Callers must give the same public answer however this resolves (no account
 * enumeration), so the return value is for logging/tests only.
 */
export declare function requestSignup(email: string, source: string): Promise<'sent' | 'already_confirmed' | 'throttled' | 'send_failed'>;
/** Mark confirmed. False when the token is unknown. */
export declare function confirmSignup(token: string): Promise<boolean>;
/** Mark unsubscribed. False when the token is unknown. */
export declare function unsubscribe(token: string): Promise<boolean>;
//# sourceMappingURL=launchSignup.d.ts.map