import crypto from 'node:crypto';
import { query } from './pool.js';
import { register, ConflictError } from '../services/authService.js';
import type { SteamAccount, SteamRepo } from '../services/steamAuth.js';
import { STEAM_PRODUCT_ID } from '../services/steamAuth.js';

/** Needs migrations 0032 (entitlements, commerce branch) and 0033 (steam_accounts). Not run yet. */
type Row = { id: string; username: string; email: string; elo: number; account_level: number; token_version: number };
const toAccount = (r: Row): SteamAccount => ({ id: r.id, username: r.username, email: r.email, elo: r.elo, accountLevel: r.account_level, tokenVersion: r.token_version });

// Placeholder address on a reserved TLD: never deliverable, so password-reset mail can't leak anywhere.
const placeholderEmail = (steamId: string) => `steam_${steamId}@steam.edenmar.invalid`;

export const steamRepo: SteamRepo = {
  async findBySteamId(steamId) {
    const { rows } = await query<Row>(
      `SELECT u.id, u.username, u.email, u.elo, u.account_level, u.token_version
       FROM steam_accounts s JOIN users u ON u.id = s.user_id WHERE s.steam_id = $1`, [steamId]);
    return rows[0] ? toAccount(rows[0]) : null;
  },

  async createForSteamId(steamId) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const username = `Steam_${crypto.randomInt(100000, 999999)}`; // player renames later
      try {
        const r = await register({ username, email: placeholderEmail(steamId), password: crypto.randomBytes(32).toString('hex') });
        const ins = await query('INSERT INTO steam_accounts (steam_id, user_id) VALUES ($1, $2) ON CONFLICT (steam_id) DO NOTHING', [steamId, r.user.id]);
        if (!ins.rowCount) break; // lost a race: fall through to the winner's row
        return { ...r.user, tokenVersion: 0 };
      } catch (err) {
        if (!(err instanceof ConflictError)) throw err;
        // Username clash: retry. Email clash: an earlier half-finished create; resolve below.
        const existing = await this.findBySteamId(steamId);
        if (existing) return existing;
        const orphan = await query<Row>('SELECT id, username, email, elo, account_level, token_version FROM users WHERE email = $1', [placeholderEmail(steamId)]);
        if (orphan.rows[0]) {
          await query('INSERT INTO steam_accounts (steam_id, user_id) VALUES ($1, $2) ON CONFLICT (steam_id) DO NOTHING', [steamId, orphan.rows[0].id]);
          const linked = await this.findBySteamId(steamId);
          if (linked) return linked;
        }
      }
    }
    const raced = await this.findBySteamId(steamId);
    if (raced) return raced;
    throw new Error('Could not create Steam account');
  },

  async touchLink(steamId) {
    await query('UPDATE steam_accounts SET last_seen_at = NOW() WHERE steam_id = $1', [steamId]);
  },

  async grantSteamUnlock(userId, appId, steamId) {
    // ON CONFLICT keeps an existing apple/google row's source; only un-revokes. One Steam ownership
    // (app+steamid) can credit one account (idx_entitlements_store_txn).
    await query(
      `INSERT INTO entitlements (user_id, product_id, source, store_txn_id) VALUES ($1, $2, 'steam', $3)
       ON CONFLICT (user_id, product_id) DO UPDATE SET revoked_at = NULL WHERE entitlements.source = 'steam' OR entitlements.revoked_at IS NOT NULL`,
      [userId, STEAM_PRODUCT_ID, `app:${appId}:${steamId}`]);
  },

  async revokeSteamUnlock(userId) {
    await query(`UPDATE entitlements SET revoked_at = NOW() WHERE user_id = $1 AND product_id = $2 AND source = 'steam' AND revoked_at IS NULL`,
      [userId, STEAM_PRODUCT_ID]);
  },
};
