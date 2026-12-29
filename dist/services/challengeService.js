"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.InviteError = exports.InviteNotFoundError = exports.ChallengeError = exports.ChallengeAccessError = exports.ChallengeNotFoundError = exports.NOT_ACCEPTING_CHALLENGES = void 0;
exports.issueChallenge = issueChallenge;
exports.acceptChallenge = acceptChallenge;
exports.declineChallenge = declineChallenge;
exports.cancelChallenge = cancelChallenge;
exports.createInvite = createInvite;
exports.getInviteInfo = getInviteInfo;
exports.claimInvite = claimInvite;
exports.getChallenges = getChallenges;
const uuid_1 = require("uuid");
const node_crypto_1 = __importDefault(require("node:crypto"));
const pool_js_1 = require("../db/pool.js");
const afterCommit_js_1 = require("../db/afterCommit.js");
const matchService_js_1 = require("./matchService.js");
const notificationService_js_1 = require("./notificationService.js");
const index_js_1 = require("../config/index.js");
const logger_js_1 = require("../utils/logger.js");
const initialState_js_1 = require("../game/initialState.js");
const friendService_js_1 = require("./friendService.js");
exports.NOT_ACCEPTING_CHALLENGES = "This player isn't accepting challenges right now.";
class ChallengeNotFoundError extends Error {
    constructor() { super('Challenge not found'); this.name = 'ChallengeNotFoundError'; }
}
exports.ChallengeNotFoundError = ChallengeNotFoundError;
class ChallengeAccessError extends Error {
    constructor() { super('You are not part of this challenge'); this.name = 'ChallengeAccessError'; }
}
exports.ChallengeAccessError = ChallengeAccessError;
class ChallengeError extends Error {
    constructor(message) { super(message); this.name = 'ChallengeError'; }
}
exports.ChallengeError = ChallengeError;
// Issue a challenge to an opponent by username, or by user id (friends list).
async function issueChallenge(challengerId, challengerTeamId, opponentUsername, opponentId) {
    if (!opponentId && !opponentUsername?.trim())
        throw new ChallengeError('Opponent username is required');
    // Gap 1: deleted accounts and the Fable bot are "not found".
    const opponentResult = opponentId
        ? await (0, pool_js_1.query)('SELECT id, username, challenge_policy FROM users WHERE id = $1 AND deleted_at IS NULL', [opponentId])
        : await (0, pool_js_1.query)('SELECT id, username, challenge_policy FROM users WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL', [opponentUsername.trim()]);
    const opponent = opponentResult.rows[0];
    if (!opponent || opponent.id === initialState_js_1.FABLE_PLAYER_ID) {
        throw new ChallengeError(opponentId ? 'Player not found' : 'Player "' + opponentUsername + '" not found');
    }
    if (opponent.id === challengerId)
        throw new ChallengeError('You cannot challenge yourself');
    // Friends: blocks either way, and the opponent's "who can challenge me" policy.
    const db = { query: pool_js_1.query };
    if (await (0, friendService_js_1.blockedEitherWay)(db, challengerId, opponent.id))
        throw new ChallengeError(exports.NOT_ACCEPTING_CHALLENGES);
    if (opponent.challenge_policy === 'friends' && !(await (0, friendService_js_1.areFriends)(db, opponent.id, challengerId))) {
        throw new ChallengeError(exports.NOT_ACCEPTING_CHALLENGES);
    }
    // Verify challenger owns the team
    const teamResult = await (0, pool_js_1.query)('SELECT id FROM teams WHERE id = $1 AND user_id = $2 AND is_active = TRUE', [challengerTeamId, challengerId]);
    if (!teamResult.rows[0])
        throw new ChallengeError('Team not found');
    // Check for existing pending challenge between these players
    const existing = await (0, pool_js_1.query)('SELECT id FROM challenges WHERE challenger_id = $1 AND opponent_id = $2 AND status = $3', [challengerId, opponent.id, 'pending']);
    if (existing.rows[0])
        throw new ChallengeError('You already have a pending challenge with this player');
    const challengerResult = await (0, pool_js_1.query)('SELECT username FROM users WHERE id = $1', [challengerId]);
    const challengerUsername = challengerResult.rows[0]?.username ?? 'Someone';
    const challengeId = (0, uuid_1.v4)();
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 48); // 48-hour expiry
    // Review 126 #12: recheck blocks and insert under the pair lock block() takes.
    await (0, pool_js_1.withTransaction)(async (client) => {
        await (0, friendService_js_1.lockPair)(client, challengerId, opponent.id);
        if (await (0, friendService_js_1.blockedEitherWay)(client, challengerId, opponent.id))
            throw new ChallengeError(exports.NOT_ACCEPTING_CHALLENGES);
        await client.query('INSERT INTO challenges (id, challenger_id, challenger_username, opponent_id, opponent_username, challenger_team_id, status, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [challengeId, challengerId, challengerUsername, opponent.id, opponent.username, challengerTeamId, 'pending', expiresAt.toISOString()]);
    });
    // Notify opponent
    setImmediate(() => {
        void (0, notificationService_js_1.notifyUser)(opponent.id, 'CHALLENGE_RECEIVED', {
            challengeId,
            challengerUsername,
        });
    });
    logger_js_1.logger.info({ challengeId, challengerId, opponentId: opponent.id }, 'Challenge issued');
    return { challengeId, opponentUsername: opponent.username, status: 'pending' };
}
async function challengerStillValid(client, challengerId, teamId) {
    const r = await client.query(`SELECT 1 FROM teams t JOIN users u ON u.id = t.user_id
     WHERE t.id = $1 AND t.user_id = $2 AND t.is_active = TRUE AND u.deleted_at IS NULL`, [teamId, challengerId]);
    return r.rows.length > 0;
}
// Accept a challenge — opponent picks their team and the match is created
async function acceptChallenge(challengeId, acceptingUserId, acceptingTeamId) {
    return (0, pool_js_1.withTransaction)(async (client) => {
        // Review 126 #12: take the pair lock BEFORE the row lock, the same order
        // block() uses (pair lock, then UPDATE challenges), so the two cannot deadlock.
        const peek = await client.query('SELECT * FROM challenges WHERE id = $1', [challengeId]);
        if (peek.rows[0])
            await (0, friendService_js_1.lockPair)(client, peek.rows[0].challenger_id, peek.rows[0].opponent_id);
        const result = await client.query('SELECT * FROM challenges WHERE id = $1 FOR UPDATE', [challengeId]);
        const challenge = result.rows[0];
        if (!challenge)
            throw new ChallengeNotFoundError();
        if (challenge.opponent_id !== acceptingUserId)
            throw new ChallengeAccessError();
        if (challenge.status !== 'pending')
            throw new ChallengeError('This challenge is no longer pending');
        // Review 126 #12: a block landing after the challenge was issued cancels it.
        if (await (0, friendService_js_1.blockedEitherWay)(client, challenge.challenger_id, acceptingUserId)) {
            throw new ChallengeError('This challenge is no longer pending');
        }
        if (new Date(challenge.expires_at) < new Date()) {
            await client.query('UPDATE challenges SET status = $1 WHERE id = $2', ['expired', challengeId]);
            throw new ChallengeError('This challenge has expired');
        }
        // Verify accepting player owns the team
        const teamResult = await client.query('SELECT id FROM teams WHERE id = $1 AND user_id = $2 AND is_active = TRUE', [acceptingTeamId, acceptingUserId]);
        if (!teamResult.rows[0])
            throw new ChallengeError('Team not found');
        // Audit 7: the challenger must still exist and still own an active team.
        if (!(await challengerStillValid(client, challenge.challenger_id, challenge.challenger_team_id))) {
            throw new ChallengeError('This challenge is no longer available');
        }
        const { matchId } = await (0, matchService_js_1.createMatch)(challenge.challenger_id, challenge.opponent_id, challenge.challenger_team_id, acceptingTeamId, index_js_1.config.game.turnDeadlineHours, false, client);
        await client.query('UPDATE challenges SET status = $1, match_id = $2 WHERE id = $3', ['accepted', matchId, challengeId]);
        // Notify challenger their challenge was accepted
        (0, afterCommit_js_1.onCommit)(client, () => {
            void (0, notificationService_js_1.notifyUser)(challenge.challenger_id, 'CHALLENGE_ACCEPTED', {
                matchId,
                opponentUsername: challenge.opponent_username,
            });
        });
        logger_js_1.logger.info({ challengeId, matchId }, 'Challenge accepted');
        return { matchId };
    });
}
// Decline a challenge
async function declineChallenge(challengeId, decliningUserId) {
    const result = await (0, pool_js_1.query)('SELECT * FROM challenges WHERE id = $1', [challengeId]);
    const challenge = result.rows[0];
    if (!challenge)
        throw new ChallengeNotFoundError();
    if (challenge.opponent_id !== decliningUserId)
        throw new ChallengeAccessError();
    if (challenge.status !== 'pending')
        throw new ChallengeError('This challenge is no longer pending');
    await (0, pool_js_1.query)('UPDATE challenges SET status = $1 WHERE id = $2', ['declined', challengeId]);
    logger_js_1.logger.info({ challengeId }, 'Challenge declined');
}
// Cancel a pending challenge (challenger only). Gap 2.
async function cancelChallenge(challengeId, userId) {
    const result = await (0, pool_js_1.query)('SELECT * FROM challenges WHERE id = $1', [challengeId]);
    const challenge = result.rows[0];
    if (!challenge || challenge.challenger_id !== userId)
        throw new ChallengeNotFoundError();
    if (challenge.status !== 'pending')
        throw new ChallengeError('This challenge is no longer pending');
    const upd = await (0, pool_js_1.query)("UPDATE challenges SET status = 'cancelled' WHERE id = $1 AND challenger_id = $2 AND status = 'pending'", [challengeId, userId]);
    if (!upd.rowCount)
        throw new ChallengeError('This challenge is no longer pending');
    logger_js_1.logger.info({ challengeId }, 'Challenge cancelled');
}
// ── Challenge invites (open-token flow) ──────────────────────────────────────
class InviteNotFoundError extends Error {
    constructor() { super('Invite not found or expired'); this.name = 'InviteNotFoundError'; }
}
exports.InviteNotFoundError = InviteNotFoundError;
class InviteError extends Error {
    constructor(message) { super(message); this.name = 'InviteError'; }
}
exports.InviteError = InviteError;
function generateToken() {
    return node_crypto_1.default.randomBytes(9).toString('base64url'); // 12 url-safe chars
}
async function createInvite(challengerId, teamId) {
    // Verify team ownership
    const teamResult = await (0, pool_js_1.query)('SELECT id FROM teams WHERE id = $1 AND user_id = $2 AND is_active = TRUE', [teamId, challengerId]);
    if (!teamResult.rows[0])
        throw new InviteError('Team not found');
    const token = generateToken();
    await (0, pool_js_1.query)(`INSERT INTO challenge_invites (token, challenger_id, challenger_team_id)
     VALUES ($1, $2, $3)`, [token, challengerId, teamId]);
    const webBase = (process.env['WEB_BASE_URL'] ?? process.env['WEB_ORIGIN'] ?? 'https://edenmargame.com');
    const shareUrl = `${webBase}/l/i/${token}`;
    logger_js_1.logger.info({ challengerId, token }, 'Challenge invite created');
    return { token, shareUrl };
}
async function getInviteInfo(token) {
    // Expire stale invites
    await (0, pool_js_1.query)(`UPDATE challenge_invites SET status = 'expired'
     WHERE status = 'open' AND expires_at < NOW()`, []);
    const result = await (0, pool_js_1.query)(`SELECT ci.*, u.username AS challenger_username
     FROM challenge_invites ci JOIN users u ON u.id = ci.challenger_id
     WHERE ci.token = $1`, [token]);
    const inv = result.rows[0];
    if (!inv)
        throw new InviteNotFoundError();
    return { challengerUsername: inv.challenger_username, status: inv.status, expiresAt: inv.expires_at };
}
async function claimInvite(token, claimerId, claimerTeamId) {
    return (0, pool_js_1.withTransaction)(async (client) => {
        const result = await client.query(`SELECT ci.*, u.username AS challenger_username
       FROM challenge_invites ci JOIN users u ON u.id = ci.challenger_id
       WHERE ci.token = $1 FOR UPDATE`, [token]);
        const inv = result.rows[0];
        if (!inv)
            throw new InviteNotFoundError();
        if (inv.status === 'claimed')
            throw new InviteError('This invite has already been claimed');
        if (inv.status === 'expired' || new Date(inv.expires_at) < new Date()) {
            await client.query(`UPDATE challenge_invites SET status = 'expired' WHERE id = $1`, [inv.id]);
            throw new InviteError('This invite has expired');
        }
        if (inv.challenger_id === claimerId)
            throw new InviteError('You cannot accept your own challenge');
        // Friends: a blocked player cannot claim your invite link (either way).
        if (await (0, friendService_js_1.blockedEitherWay)(client, inv.challenger_id, claimerId))
            throw new InviteError(exports.NOT_ACCEPTING_CHALLENGES);
        // Verify claimer team ownership
        const teamResult = await client.query('SELECT id FROM teams WHERE id = $1 AND user_id = $2 AND is_active = TRUE', [claimerTeamId, claimerId]);
        if (!teamResult.rows[0])
            throw new InviteError('Team not found');
        // Audit 7: the inviter must still exist and still own an active team.
        if (!(await challengerStillValid(client, inv.challenger_id, inv.challenger_team_id))) {
            throw new InviteError('This invite is no longer available');
        }
        const { matchId } = await (0, matchService_js_1.createMatch)(inv.challenger_id, claimerId, inv.challenger_team_id, claimerTeamId, index_js_1.config.game.turnDeadlineHours, false, client);
        await client.query(`UPDATE challenge_invites SET status = 'claimed', claimed_by = $1, match_id = $2 WHERE id = $3`, [claimerId, matchId, inv.id]);
        (0, afterCommit_js_1.onCommit)(client, () => {
            void (0, notificationService_js_1.notifyUser)(inv.challenger_id, 'CHALLENGE_ACCEPTED', { matchId, opponentUsername: '' });
        });
        logger_js_1.logger.info({ token, claimerId, matchId }, 'Challenge invite claimed');
        return { matchId };
    });
}
// Get all pending challenges for a user (both sent and received)
async function getChallenges(userId) {
    // Expire old challenges and invites
    await Promise.all([
        (0, pool_js_1.query)('UPDATE challenges SET status = $1 WHERE status = $2 AND expires_at < NOW()', ['expired', 'pending']),
        (0, pool_js_1.query)(`UPDATE challenge_invites SET status = 'expired' WHERE status = 'open' AND expires_at < NOW()`, []),
    ]);
    const received = await (0, pool_js_1.query)('SELECT * FROM challenges WHERE opponent_id = $1 AND status = $2 ORDER BY created_at DESC', [userId, 'pending']);
    const sent = await (0, pool_js_1.query)('SELECT * FROM challenges WHERE challenger_id = $1 AND status IN ($2, $3) ORDER BY created_at DESC LIMIT 10', [userId, 'pending', 'accepted']);
    const sentInvites = await (0, pool_js_1.query)(`SELECT * FROM challenge_invites WHERE challenger_id = $1
     AND status IN ('open', 'claimed') ORDER BY created_at DESC LIMIT 10`, [userId]);
    return { received: received.rows, sent: sent.rows, sentInvites: sentInvites.rows };
}
//# sourceMappingURL=challengeService.js.map