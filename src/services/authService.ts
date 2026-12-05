import { logger } from '../utils/logger.js';
import { captureError } from '../observability/sentry.js';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { query, withTransaction } from '../db/pool.js';
import { config } from '../config/index.js';
import { TokenPair, User, Team } from '../types/index.js';
import { getUnitBySlug } from './unitService.js';
import { sendPasswordResetEmail } from './emailService.js';

const BCRYPT_ROUNDS = 12;
const DEFAULT_TEAM_UNIT_SLUGS = ['fighter', 'barbarian', 'ranger', 'rogue'] as const;

// ---------------------------------------------------------------
// Token helpers
// ---------------------------------------------------------------

export function issueTokenPair(user: Pick<User, 'id' | 'username'> & { tokenVersion: number }): TokenPair {
  const accessToken = jwt.sign(
    { sub: user.id, username: user.username },
    config.jwt.accessSecret,
    { expiresIn: config.jwt.accessExpiry } as jwt.SignOptions
  );

  const refreshToken = jwt.sign(
    { sub: user.id, tokenVersion: user.tokenVersion },
    config.jwt.refreshSecret,
    { expiresIn: config.jwt.refreshExpiry } as jwt.SignOptions
  );

  return { accessToken, refreshToken };
}

export function verifyRefreshToken(token: string): { sub: string; tokenVersion: number } {
  const payload = jwt.verify(token, config.jwt.refreshSecret) as {
    sub: string;
    tokenVersion: number;
  };
  return payload;
}

// ---------------------------------------------------------------
// Register
// ---------------------------------------------------------------

export interface RegisterInput {
  username: string;
  email: string;
  password: string;
}

export interface RegisterResult {
  user: Pick<User, 'id' | 'username' | 'email' | 'elo' | 'accountLevel'>;
  tokens: TokenPair;
  team: Team;
}

export async function register(input: RegisterInput): Promise<RegisterResult> {
  const { username, password } = input;
  const email = input.email.trim().toLowerCase(); // audit S5: one account per address, any case

  // Check for existing username/email
  const existing = await query<{ id: string }>(
    'SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2) LIMIT 1',
    [username, email]
  );
  if (existing.rowCount && existing.rowCount > 0) {
    throw new ConflictError('Username or email is already taken');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  // Resolve default team unit slugs to IDs before opening the transaction
  // (pure read against a static table, doesn't need to be transactional)
  const defaultUnits = await Promise.all(
    DEFAULT_TEAM_UNIT_SLUGS.map((slug) => getUnitBySlug(slug))
  );
  const missingIndex = defaultUnits.findIndex((u) => !u);
  if (missingIndex !== -1) {
    throw new Error(
      `Default team unit slug not found in unit_definitions: ${DEFAULT_TEAM_UNIT_SLUGS[missingIndex]}`
    );
  }
  const defaultUnitIds = defaultUnits.map((u) => u!.id);

  const { userRow, teamRow } = await withTransaction(async (client) => {
    const userResult = await client.query<{
      id: string;
      username: string;
      email: string;
      elo: number;
      account_level: number;
      token_version: number;
    }>(
      `INSERT INTO users (username, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, username, email, elo, account_level, token_version`,
      [username, email, passwordHash]
    );

    const insertedUser = userResult.rows[0];

    const teamResult = await client.query<{
      id: string;
      user_id: string;
      name: string;
      unit_ids: string[];
      placement: Array<{ x: number; y: number }>;
      unit_customizations: import('../types/index.js').UnitCustomization[];
      is_active: boolean;
      created_at: string;
    }>(
      `INSERT INTO teams (user_id, name, unit_ids)
       VALUES ($1, $2, $3)
       RETURNING id, user_id, name, unit_ids, placement, is_active, created_at`,
      [insertedUser.id, 'Default Team', JSON.stringify(defaultUnitIds)]
    );

    return { userRow: insertedUser, teamRow: teamResult.rows[0] };
  });

  const tokens = issueTokenPair({
    id: userRow.id,
    username: userRow.username,
    tokenVersion: userRow.token_version,
  });

  const team: Team = {
    id: teamRow.id,
    userId: teamRow.user_id,
    name: teamRow.name,
    unitIds: teamRow.unit_ids as [string, string, string, string],
    placement: teamRow.placement,
    unitCustomizations: teamRow.unit_customizations ?? [],
    isActive: teamRow.is_active,
    createdAt: teamRow.created_at,
  };

  return {
    user: {
      id: userRow.id,
      username: userRow.username,
      email: userRow.email,
      elo: userRow.elo,
      accountLevel: userRow.account_level,
    },
    tokens,
    team,
  };
}

// ---------------------------------------------------------------
// Login
// ---------------------------------------------------------------

export interface LoginInput {
  usernameOrEmail: string;
  password: string;
}

export interface LoginResult {
  user: Pick<User, 'id' | 'username' | 'email' | 'elo' | 'accountLevel'>;
  tokens: TokenPair;
}

export async function login(input: LoginInput): Promise<LoginResult> {
  const { usernameOrEmail, password } = input;

  const result = await query<{
    id: string;
    username: string;
    email: string;
    password_hash: string;
    elo: number;
    account_level: number;
    token_version: number;
  }>(
    `SELECT id, username, email, password_hash, elo, account_level, token_version
     FROM users
     WHERE (LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1)) AND deleted_at IS NULL
     ORDER BY (username = $1 OR email = $1) DESC
     LIMIT 1`,
    [usernameOrEmail]
  );

  const row = result.rows[0];

  if (!row) {
    throw new AuthError('Invalid credentials');
  }

  const passwordMatch = await bcrypt.compare(password, row.password_hash);
  if (!passwordMatch) {
    throw new AuthError('Invalid credentials');
  }

  await query('UPDATE users SET last_active_at = NOW() WHERE id = $1', [row.id]);

  const tokens = issueTokenPair({ id: row.id, username: row.username, tokenVersion: row.token_version });

  return {
    user: {
      id: row.id,
      username: row.username,
      email: row.email,
      elo: row.elo,
      accountLevel: row.account_level,
    },
    tokens,
  };
}

// ---------------------------------------------------------------
// Refresh
// ---------------------------------------------------------------

export async function refresh(token: string): Promise<TokenPair> {
  let payload: { sub: string; tokenVersion: number };

  try {
    payload = verifyRefreshToken(token);
  } catch {
    throw new AuthError('Invalid or expired refresh token');
  }

  const result = await query<{
    id: string;
    username: string;
    token_version: number;
  }>(
    'SELECT id, username, token_version FROM users WHERE id = $1',
    [payload.sub]
  );

  const user = result.rows[0];
  if (!user) {
    throw new AuthError('User not found');
  }

  if (user.token_version !== payload.tokenVersion) {
    throw new AuthError('Token has been revoked');
  }

  return issueTokenPair({ id: user.id, username: user.username, tokenVersion: user.token_version });
}

// ---------------------------------------------------------------
// Logout (invalidate all refresh tokens for this user)
// ---------------------------------------------------------------

export async function logoutAll(userId: string): Promise<void> {
  await query(
    'UPDATE users SET token_version = token_version + 1 WHERE id = $1',
    [userId]
  );
}

export async function logout(_userId: string): Promise<void> {
  // Access tokens are short-lived (15m) so no server-side action needed.
  // The client must discard both tokens on logout.
}

// ---------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------

const RESET_CODE_TTL_MS = 15 * 60 * 1000;
const RESET_MAX_ATTEMPTS = 5;
const RESET_MAX_REQUESTS_PER_DAY = 5;
const RESET_LOCK_AFTER_FAILURES = 15;

function generateResetCode(): string {
  // 6-digit numeric code, cryptographically random, no leading-zero loss
  const buf = crypto.randomBytes(4);
  return String(buf.readUInt32BE(0) % 1_000_000).padStart(6, '0');
}

/**
 * Start a password reset. ALWAYS resolves without revealing whether the email
 * has an account (prevents enumeration). If the account exists, a 6-digit
 * code is stored (hashed) and emailed.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const result = await query<{ id: string; email: string }>(
    'SELECT id, email FROM users WHERE LOWER(email) = LOWER($1) AND deleted_at IS NULL LIMIT 1',
    [email]
  );
  const user = result.rows[0];
  if (!user) return; // silent — do not leak account existence

  // Per-account throttle (audit S2): one mail per minute (the live code is reused),
  // at most RESET_MAX_REQUESTS_PER_DAY per 24h window, none while locked.
  const prev = await query<{ fresh: boolean; locked: boolean; window_fresh: boolean; request_count: number }>(
    `SELECT (created_at > NOW() - INTERVAL '60 seconds' AND expires_at > NOW()) AS fresh,
            (locked_until IS NOT NULL AND locked_until > NOW()) AS locked,
            (window_started_at > NOW() - INTERVAL '24 hours') AS window_fresh,
            request_count
     FROM password_reset_codes WHERE user_id = $1`,
    [user.id]
  );
  const p = prev.rows[0];
  if (p && (p.locked || p.fresh)) return;
  if (p && p.window_fresh && p.request_count >= RESET_MAX_REQUESTS_PER_DAY) return;

  // Audit 8: hashing and delivery run off the request path, so an existing
  // account answers as fast as a missing one (no timing oracle).
  setImmediate(() => {
    issueResetCode(user.id, user.email).catch((err) => {
      logger.error({ err }, 'Password reset issue failed (non-fatal)'); captureError(err, { msg: 'Password reset issue failed (non-fatal)' });
    });
  });
}

/** Store a fresh code, send it, and give the throttle back if delivery failed. */
export async function issueResetCode(userId: string, email: string): Promise<void> {
  const code = generateResetCode();
  const codeHash = await bcrypt.hash(code, BCRYPT_ROUNDS);
  await query(
    `INSERT INTO password_reset_codes (user_id, code_hash, expires_at, attempts, request_count, window_started_at, failed_total)
     VALUES ($1, $2, NOW() + INTERVAL '15 minutes', 0, 1, NOW(), 0)
     ON CONFLICT (user_id) DO UPDATE
       SET code_hash = EXCLUDED.code_hash,
           expires_at = EXCLUDED.expires_at,
           attempts = 0,
           created_at = NOW(),
           request_count = CASE WHEN password_reset_codes.window_started_at > NOW() - INTERVAL '24 hours'
                                THEN password_reset_codes.request_count + 1 ELSE 1 END,
           failed_total = CASE WHEN password_reset_codes.window_started_at > NOW() - INTERVAL '24 hours'
                               THEN password_reset_codes.failed_total ELSE 0 END,
           window_started_at = CASE WHEN password_reset_codes.window_started_at > NOW() - INTERVAL '24 hours'
                                    THEN password_reset_codes.window_started_at ELSE NOW() END`,
    [userId, codeHash]
  );
  const ok = await sendPasswordResetEmail(email, code);
  if (!ok) {
    // Audit 8: a failed send must not burn the 60 s gate or a daily slot.
    // The undelivered code is expired too.
    await query(
      `UPDATE password_reset_codes
         SET request_count = GREATEST(request_count - 1, 0),
             created_at = NOW() - INTERVAL '1 hour',
             expires_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );
  }
}

/**
 * Complete a password reset: verify the emailed code, set the new password,
 * and revoke every existing session (token_version bump).
 */
export async function resetPassword(email: string, code: string, newPassword: string): Promise<void> {
  const result = await query<{
    user_id: string;
    code_hash: string;
    expires_at: Date;
    locked_until: Date | null;
  }>(
    `SELECT r.user_id, r.code_hash, r.expires_at, r.locked_until
     FROM password_reset_codes r JOIN users u ON u.id = r.user_id
     WHERE LOWER(u.email) = LOWER($1) AND u.deleted_at IS NULL
     LIMIT 1`,
    [email]
  );
  const row = result.rows[0];
  // Same message for every failure mode — no oracle for attackers.
  const fail = () => new AuthError('Invalid or expired reset code');

  if (!row) throw fail();
  // Rows are kept (not deleted) on expiry so the per-account counters survive.
  if (new Date(row.expires_at).getTime() < Date.now()) throw fail();
  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) throw fail();

  // Claim a guess atomically before comparing, so parallel requests cannot
  // exceed RESET_MAX_ATTEMPTS per code. 15 guesses in the window lock resets for 24h.
  const claim = await query(
    `UPDATE password_reset_codes
       SET attempts = attempts + 1,
           failed_total = failed_total + 1,
           locked_until = CASE WHEN failed_total + 1 >= $3 THEN NOW() + INTERVAL '24 hours' ELSE locked_until END
     WHERE user_id = $1 AND code_hash = $2 AND attempts < $4
     RETURNING attempts`,
    [row.user_id, row.code_hash, RESET_LOCK_AFTER_FAILURES, RESET_MAX_ATTEMPTS]
  );
  if (!claim.rowCount) throw fail();

  const ok = await bcrypt.compare(code, row.code_hash);
  if (!ok) throw fail();

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await withTransaction(async (client) => {
    await client.query(
      'UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2',
      [passwordHash, row.user_id]
    );
    await client.query('DELETE FROM password_reset_codes WHERE user_id = $1', [row.user_id]);
  });
}

// ---------------------------------------------------------------
// Register/save push token
// ---------------------------------------------------------------

/** Logout: stop pushes to this device. Keyed by the token itself (the app may already have dropped its session). */
/**
 * Audit 9: logout must work with the session already gone, but must not
 * silence a token that was re-registered after the DELETE was issued.
 *  - userId (from a valid bearer, when the app still has one): only that
 *    user's row is touched, so a new account's registration is safe.
 *  - issuedAt (client clock when logout started): rows registered or
 *    refreshed after that moment are left alone. Clamped to now.
 */
export async function deactivatePushToken(
  token: string,
  opts: { userId?: string; issuedAt?: Date } = {},
): Promise<void> {
  const params: unknown[] = [token];
  let sql = `UPDATE push_tokens SET is_active = FALSE, updated_at = NOW() WHERE token = $1`;
  if (opts.userId) {
    params.push(opts.userId);
    sql += ` AND user_id = $${params.length}`;
  }
  if (opts.issuedAt && !Number.isNaN(opts.issuedAt.getTime())) {
    const at = opts.issuedAt.getTime() > Date.now() ? new Date() : opts.issuedAt;
    params.push(at.toISOString());
    sql += ` AND updated_at <= $${params.length}::timestamptz`;
  }
  await query(sql, params);
}

export async function savePushToken(
  userId: string,
  token: string,
  platform: 'ios' | 'android'
): Promise<void> {
  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO push_tokens (user_id, token, platform, is_active, updated_at)
       VALUES ($1, $2, $3, TRUE, NOW())
       ON CONFLICT (token) DO UPDATE SET
         user_id    = EXCLUDED.user_id,
         platform   = EXCLUDED.platform,
         is_active  = TRUE,
         updated_at = NOW()`,
      [userId, token, platform]
    );
  });
}

// ---------------------------------------------------------------
// Dev login (development only — upserts the claude_test account)
// ---------------------------------------------------------------

export async function devLogin(): Promise<LoginResult> {
  const username = 'claude_test';
  const email = 'claude@dungeon.local';

  const fetchExisting = async (): Promise<LoginResult | null> => {
    const existing = await query<{ id: string; username: string; email: string; elo: number; account_level: number; token_version: number }>(
      'SELECT id, username, email, elo, account_level, token_version FROM users WHERE username = $1',
      [username],
    );
    const row = existing.rows[0];
    if (!row) return null;
    await query('UPDATE users SET last_active_at = NOW() WHERE id = $1', [row.id]);
    return {
      user: { id: row.id, username: row.username, email: row.email, elo: row.elo, accountLevel: row.account_level },
      tokens: issueTokenPair({ id: row.id, username: row.username, tokenVersion: row.token_version }),
    };
  };

  const found = await fetchExisting();
  if (found) return found;

  // First time: register the account (also creates a default team). Two
  // concurrent dev-logins can race past the SELECT — the loser of the
  // unique-constraint race just reads the winner's row.
  try {
    const result = await register({ username, email, password: Math.random().toString(36) + Math.random().toString(36) });
    return { user: result.user, tokens: result.tokens };
  } catch {
    const raced = await fetchExisting();
    if (raced) return raced;
    throw new AuthError('Dev login failed');
  }
}

// ---------------------------------------------------------------
// Custom error classes
// ---------------------------------------------------------------

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}
