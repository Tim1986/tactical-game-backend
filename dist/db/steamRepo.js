"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.steamRepo = void 0;
const node_crypto_1 = __importDefault(require("node:crypto"));
const pool_js_1 = require("./pool.js");
const authService_js_1 = require("../services/authService.js");
const steamAuth_js_1 = require("../services/steamAuth.js");
const toAccount = (r) => ({ id: r.id, username: r.username, email: r.email, elo: r.elo, accountLevel: r.account_level, tokenVersion: r.token_version });
// Placeholder address on a reserved TLD: never deliverable, so password-reset mail can't leak anywhere.
const placeholderEmail = (steamId) => `steam_${steamId}${steamAuth_js_1.STEAM_PLACEHOLDER_EMAIL_SUFFIX}`;
exports.steamRepo = {
    async findBySteamId(steamId) {
        const { rows } = await (0, pool_js_1.query)(`SELECT u.id, u.username, u.email, u.elo, u.account_level, u.token_version
       FROM steam_accounts s JOIN users u ON u.id = s.user_id WHERE s.steam_id = $1 AND u.deleted_at IS NULL`, [steamId]);
        return rows[0] ? toAccount(rows[0]) : null;
    },
    async createForSteamId(steamId) {
        // A link left on a soft-deleted account (deleted before deleteAccount dropped links) must not block a fresh account.
        await (0, pool_js_1.query)('DELETE FROM steam_accounts s USING users u WHERE s.steam_id = $1 AND s.user_id = u.id AND u.deleted_at IS NOT NULL', [steamId]);
        for (let attempt = 0; attempt < 5; attempt++) {
            const username = `Steam_${node_crypto_1.default.randomInt(100000, 999999)}`; // player renames later
            try {
                const r = await (0, authService_js_1.register)({ username, email: placeholderEmail(steamId), password: node_crypto_1.default.randomBytes(32).toString('hex') });
                const ins = await (0, pool_js_1.query)('INSERT INTO steam_accounts (steam_id, user_id) VALUES ($1, $2) ON CONFLICT (steam_id) DO NOTHING', [steamId, r.user.id]);
                if (!ins.rowCount)
                    break; // lost a race: fall through to the winner's row
                return { ...r.user, tokenVersion: 0 };
            }
            catch (err) {
                if (!(err instanceof authService_js_1.ConflictError))
                    throw err;
                // Username clash: retry. Email clash: an earlier half-finished create; resolve below.
                const existing = await this.findBySteamId(steamId);
                if (existing)
                    return existing;
                const orphan = await (0, pool_js_1.query)('SELECT id, username, email, elo, account_level, token_version FROM users WHERE email = $1', [placeholderEmail(steamId)]);
                if (orphan.rows[0]) {
                    await (0, pool_js_1.query)('INSERT INTO steam_accounts (steam_id, user_id) VALUES ($1, $2) ON CONFLICT (steam_id) DO NOTHING', [steamId, orphan.rows[0].id]);
                    const linked = await this.findBySteamId(steamId);
                    if (linked)
                        return linked;
                }
            }
        }
        const raced = await this.findBySteamId(steamId);
        if (raced)
            return raced;
        throw new Error('Could not create Steam account');
    },
    async touchLink(steamId) {
        await (0, pool_js_1.query)('UPDATE steam_accounts SET last_seen_at = NOW() WHERE steam_id = $1', [steamId]);
    },
    async grantSteamUnlock(userId, appId, steamId) {
        // A live apple/google/qa/gift row is left untouched (WHERE fails). A steam row, or a REVOKED row of any
        // source, becomes a live steam grant: source/store_txn_id rewritten so a later Steam refund can revoke it
        // and an Apple refund is never revived as 'apple'. One Steam ownership (app+steamid) credits one account
        // (idx_entitlements_store_txn). checked_at needs migration 0036.
        await (0, pool_js_1.query)(`INSERT INTO entitlements (user_id, product_id, source, store_txn_id, checked_at) VALUES ($1, $2, 'steam', $3, NOW())
       ON CONFLICT (user_id, product_id) DO UPDATE
         SET revoked_at = NULL, source = 'steam', store_txn_id = EXCLUDED.store_txn_id, checked_at = NOW()
         WHERE entitlements.source = 'steam' OR entitlements.revoked_at IS NOT NULL`, [userId, steamAuth_js_1.STEAM_PRODUCT_ID, `app:${appId}:${steamId}`]);
    },
    async revokeSteamUnlock(userId) {
        await (0, pool_js_1.query)(`UPDATE entitlements SET revoked_at = NOW() WHERE user_id = $1 AND product_id = $2 AND source = 'steam' AND revoked_at IS NULL`, [userId, steamAuth_js_1.STEAM_PRODUCT_ID]);
    },
    async steamIdForUser(userId) {
        const { rows } = await (0, pool_js_1.query)('SELECT steam_id FROM steam_accounts WHERE user_id = $1', [userId]);
        return rows[0]?.steam_id ?? null;
    },
    async isDisposableSteamAccount(userId) {
        const { rows } = await (0, pool_js_1.query)(`SELECT (u.email LIKE 'steam\\_%@steam.edenmar.invalid' AND u.username LIKE 'Steam\\_%'
               AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.player_one_id = u.id OR m.player_two_id = u.id)) AS ok
       FROM users u WHERE u.id = $1`, [userId]);
        return rows[0]?.ok === true;
    },
    async moveSteamLink(steamId, fromUserId, toUserId) {
        // The old auto-created user is left in place, unlinked and empty (no delete from code).
        await (0, pool_js_1.withTransaction)(async (c) => {
            await c.query('UPDATE steam_accounts SET user_id = $1, linked_at = NOW() WHERE steam_id = $2 AND user_id = $3', [toUserId, steamId, fromUserId]);
            // Revoke on the source (and free its store_txn_id for the unique index), then grant on the target.
            const moved = await c.query('SELECT product_id, source, store_txn_id FROM entitlements WHERE user_id = $1 AND revoked_at IS NULL', [fromUserId]);
            await c.query('UPDATE entitlements SET revoked_at = NOW(), store_txn_id = NULL WHERE user_id = $1 AND revoked_at IS NULL', [fromUserId]);
            for (const e of moved.rows) {
                await c.query(`INSERT INTO entitlements (user_id, product_id, source, store_txn_id) VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id, product_id) DO UPDATE SET revoked_at = NULL`, [toUserId, e.product_id, e.source, e.store_txn_id]);
            }
        });
    },
    async insertLink(steamId, userId) {
        await (0, pool_js_1.query)('INSERT INTO steam_accounts (steam_id, user_id) VALUES ($1, $2)', [steamId, userId]);
    },
    async staleSteamUnlock(userId, maxAgeMs) {
        // steamid from the grant itself (store_txn_id = app:<appid>:<steamid>), so the check survives an unlink.
        const { rows } = await (0, pool_js_1.query)(`SELECT store_txn_id FROM entitlements
       WHERE user_id = $1 AND product_id = $2 AND source = 'steam' AND revoked_at IS NULL
         AND (checked_at IS NULL OR checked_at < NOW() - ($3::bigint * INTERVAL '1 millisecond'))`, [userId, steamAuth_js_1.STEAM_PRODUCT_ID, maxAgeMs]);
        if (!rows[0])
            return null;
        const m = /^app:\d+:(\d{17})$/.exec(rows[0].store_txn_id ?? '');
        const steamId = m?.[1] ?? (await this.steamIdForUser(userId));
        return steamId ? { steamId } : null;
    },
    async markSteamChecked(userId) {
        await (0, pool_js_1.query)(`UPDATE entitlements SET checked_at = NOW() WHERE user_id = $1 AND product_id = $2 AND source = 'steam'`, [userId, steamAuth_js_1.STEAM_PRODUCT_ID]);
    },
    async isSteamOnlyAccount(userId) {
        const { rows } = await (0, pool_js_1.query)(`SELECT (u.email LIKE 'steam\\_%@steam.edenmar.invalid' AND u.deleted_at IS NULL) AS ok FROM users u WHERE u.id = $1`, [userId]);
        return rows[0]?.ok === true;
    },
    async setCredentials(userId, email, passwordHash) {
        // Only a placeholder-email account can take credentials here (a real account changes them via reset).
        const taken = await (0, pool_js_1.query)('SELECT 1 FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2 LIMIT 1', [email, userId]);
        if (taken.rowCount)
            throw new authService_js_1.ConflictError('That email is already in use');
        try {
            const r = await (0, pool_js_1.query)(`UPDATE users SET email = $2, password_hash = $3
         WHERE id = $1 AND deleted_at IS NULL AND email LIKE 'steam\\_%@steam.edenmar.invalid'`, [userId, email, passwordHash]);
            return (r.rowCount ?? 0) > 0;
        }
        catch (err) {
            if (err.code === '23505')
                throw new authService_js_1.ConflictError('That email is already in use');
            throw err;
        }
    },
    async unlinkSteam(steamId) {
        // Support only. The Edenmar account stays; its STEAM-sourced unlock goes with the link (revoked, store_txn_id
        // freed for the unique index) so the purchase can credit the account it is linked to next. Other sources untouched.
        return (0, pool_js_1.withTransaction)(async (c) => {
            const { rows } = await c.query('DELETE FROM steam_accounts WHERE steam_id = $1 RETURNING user_id', [steamId]);
            const userId = rows[0]?.user_id ?? null;
            if (userId) {
                await c.query(`UPDATE entitlements SET revoked_at = COALESCE(revoked_at, NOW()), store_txn_id = NULL
                       WHERE user_id = $1 AND source = 'steam'`, [userId]);
            }
            return userId;
        });
    },
};
//# sourceMappingURL=steamRepo.js.map