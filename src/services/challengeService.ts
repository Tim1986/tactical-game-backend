import { v4 as uuidv4 } from 'uuid';
import crypto from 'node:crypto';
import { query, withTransaction } from '../db/pool.js';
import { onCommit } from '../db/afterCommit.js';
import { createMatch } from './matchService.js';
import { notifyUser } from './notificationService.js';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';
import { FABLE_PLAYER_ID } from '../game/initialState.js';
import { blockedEitherWay, areFriends, lockPair } from './friendService.js';

export const NOT_ACCEPTING_CHALLENGES = "This player isn't accepting challenges right now.";

export class ChallengeNotFoundError extends Error { constructor() { super('Challenge not found'); this.name = 'ChallengeNotFoundError'; } }
export class ChallengeAccessError extends Error { constructor() { super('You are not part of this challenge'); this.name = 'ChallengeAccessError'; } }
export class ChallengeError extends Error { constructor(message: string) { super(message); this.name = 'ChallengeError'; } }

interface ChallengeRow {
  id: string;
  challenger_id: string;
  challenger_username: string;
  opponent_id: string;
  opponent_username: string;
  challenger_team_id: string;
  status: 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled';
  match_id: string | null;
  created_at: string;
  expires_at: string;
}

// Issue a challenge to an opponent by username, or by user id (friends list).
export async function issueChallenge(
  challengerId: string,
  challengerTeamId: string,
  opponentUsername: string | undefined,
  opponentId?: string
): Promise<{ challengeId: string; opponentUsername: string; status: string }> {
  if (!opponentId && !opponentUsername?.trim()) throw new ChallengeError('Opponent username is required');

  // Gap 1: deleted accounts and the Fable bot are "not found".
  const opponentResult = opponentId
    ? await query<{ id: string; username: string; challenge_policy?: string }>(
        'SELECT id, username, challenge_policy FROM users WHERE id = $1 AND deleted_at IS NULL',
        [opponentId])
    : await query<{ id: string; username: string; challenge_policy?: string }>(
        'SELECT id, username, challenge_policy FROM users WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL',
        [opponentUsername!.trim()]);
  const opponent = opponentResult.rows[0];
  if (!opponent || opponent.id === FABLE_PLAYER_ID) {
    throw new ChallengeError(opponentId ? 'Player not found' : 'Player "' + opponentUsername + '" not found');
  }
  if (opponent.id === challengerId) throw new ChallengeError('You cannot challenge yourself');

  // Friends: blocks either way, and the opponent's "who can challenge me" policy.
  const db = { query };
  if (await blockedEitherWay(db, challengerId, opponent.id)) throw new ChallengeError(NOT_ACCEPTING_CHALLENGES);
  if (opponent.challenge_policy === 'friends' && !(await areFriends(db, opponent.id, challengerId))) {
    throw new ChallengeError(NOT_ACCEPTING_CHALLENGES);
  }

  // Verify challenger owns the team
  const teamResult = await query<{ id: string }>(
    'SELECT id FROM teams WHERE id = $1 AND user_id = $2 AND is_active = TRUE',
    [challengerTeamId, challengerId]
  );
  if (!teamResult.rows[0]) throw new ChallengeError('Team not found');

  // Check for existing pending challenge between these players
  const existing = await query<{ id: string }>(
    'SELECT id FROM challenges WHERE challenger_id = $1 AND opponent_id = $2 AND status = $3',
    [challengerId, opponent.id, 'pending']
  );
  if (existing.rows[0]) throw new ChallengeError('You already have a pending challenge with this player');

  const challengerResult = await query<{ username: string }>(
    'SELECT username FROM users WHERE id = $1',
    [challengerId]
  );
  const challengerUsername = challengerResult.rows[0]?.username ?? 'Someone';

  const challengeId = uuidv4();
  const expiresAt = new Date();
  expiresAt.setHours(expiresAt.getHours() + 48); // 48-hour expiry

  // Review 126 #12: recheck blocks and insert under the pair lock block() takes.
  await withTransaction(async (client) => {
    await lockPair(client, challengerId, opponent.id);
    if (await blockedEitherWay(client, challengerId, opponent.id)) throw new ChallengeError(NOT_ACCEPTING_CHALLENGES);
    await client.query(
      'INSERT INTO challenges (id, challenger_id, challenger_username, opponent_id, opponent_username, challenger_team_id, status, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [challengeId, challengerId, challengerUsername, opponent.id, opponent.username, challengerTeamId, 'pending', expiresAt.toISOString()]
    );
  });

  // Notify opponent
  setImmediate(() => {
    void notifyUser(opponent.id, 'CHALLENGE_RECEIVED', {
      challengeId,
      challengerUsername,
    });
  });

  logger.info({ challengeId, challengerId, opponentId: opponent.id }, 'Challenge issued');
  return { challengeId, opponentUsername: opponent.username, status: 'pending' };
}

async function challengerStillValid(
  client: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> },
  challengerId: string,
  teamId: string,
): Promise<boolean> {
  const r = await client.query(
    `SELECT 1 FROM teams t JOIN users u ON u.id = t.user_id
     WHERE t.id = $1 AND t.user_id = $2 AND t.is_active = TRUE AND u.deleted_at IS NULL`,
    [teamId, challengerId],
  );
  return r.rows.length > 0;
}

// Accept a challenge — opponent picks their team and the match is created
export async function acceptChallenge(
  challengeId: string,
  acceptingUserId: string,
  acceptingTeamId: string
): Promise<{ matchId: string }> {
  return withTransaction(async (client) => {
    // Review 126 #12: take the pair lock BEFORE the row lock, the same order
    // block() uses (pair lock, then UPDATE challenges), so the two cannot deadlock.
    const peek = await client.query<ChallengeRow>('SELECT * FROM challenges WHERE id = $1', [challengeId]);
    if (peek.rows[0]) await lockPair(client, peek.rows[0].challenger_id, peek.rows[0].opponent_id);
    const result = await client.query<ChallengeRow>(
      'SELECT * FROM challenges WHERE id = $1 FOR UPDATE',
      [challengeId]
    );
    const challenge = result.rows[0];
    if (!challenge) throw new ChallengeNotFoundError();
    if (challenge.opponent_id !== acceptingUserId) throw new ChallengeAccessError();
    if (challenge.status !== 'pending') throw new ChallengeError('This challenge is no longer pending');
    // Review 126 #12: a block landing after the challenge was issued cancels it.
    if (await blockedEitherWay(client, challenge.challenger_id, acceptingUserId)) {
      throw new ChallengeError('This challenge is no longer pending');
    }
    if (new Date(challenge.expires_at) < new Date()) {
      await client.query('UPDATE challenges SET status = $1 WHERE id = $2', ['expired', challengeId]);
      throw new ChallengeError('This challenge has expired');
    }

    // Verify accepting player owns the team
    const teamResult = await client.query<{ id: string }>(
      'SELECT id FROM teams WHERE id = $1 AND user_id = $2 AND is_active = TRUE',
      [acceptingTeamId, acceptingUserId]
    );
    if (!teamResult.rows[0]) throw new ChallengeError('Team not found');

    // Audit 7: the challenger must still exist and still own an active team.
    if (!(await challengerStillValid(client, challenge.challenger_id, challenge.challenger_team_id))) {
      throw new ChallengeError('This challenge is no longer available');
    }

    const { matchId } = await createMatch(
      challenge.challenger_id,
      challenge.opponent_id,
      challenge.challenger_team_id,
      acceptingTeamId,
      config.game.turnDeadlineHours,
      false,
      client, // M6: same transaction as the challenge UPDATE
    );

    await client.query(
      'UPDATE challenges SET status = $1, match_id = $2 WHERE id = $3',
      ['accepted', matchId, challengeId]
    );

    // Notify challenger their challenge was accepted
    onCommit(client, () => {
      void notifyUser(challenge.challenger_id, 'CHALLENGE_ACCEPTED', {
        matchId,
        opponentUsername: challenge.opponent_username,
      });
    });

    logger.info({ challengeId, matchId }, 'Challenge accepted');
    return { matchId };
  });
}

// Decline a challenge
export async function declineChallenge(
  challengeId: string,
  decliningUserId: string
): Promise<void> {
  const result = await query<ChallengeRow>(
    'SELECT * FROM challenges WHERE id = $1',
    [challengeId]
  );
  const challenge = result.rows[0];
  if (!challenge) throw new ChallengeNotFoundError();
  if (challenge.opponent_id !== decliningUserId) throw new ChallengeAccessError();
  if (challenge.status !== 'pending') throw new ChallengeError('This challenge is no longer pending');

  await query('UPDATE challenges SET status = $1 WHERE id = $2', ['declined', challengeId]);
  logger.info({ challengeId }, 'Challenge declined');
}

// Cancel a pending challenge (challenger only). Gap 2.
export async function cancelChallenge(challengeId: string, userId: string): Promise<void> {
  const result = await query<ChallengeRow>('SELECT * FROM challenges WHERE id = $1', [challengeId]);
  const challenge = result.rows[0];
  if (!challenge || challenge.challenger_id !== userId) throw new ChallengeNotFoundError();
  if (challenge.status !== 'pending') throw new ChallengeError('This challenge is no longer pending');
  const upd = await query(
    "UPDATE challenges SET status = 'cancelled' WHERE id = $1 AND challenger_id = $2 AND status = 'pending'",
    [challengeId, userId]);
  if (!upd.rowCount) throw new ChallengeError('This challenge is no longer pending');
  logger.info({ challengeId }, 'Challenge cancelled');
}

// ── Challenge invites (open-token flow) ──────────────────────────────────────

export class InviteNotFoundError extends Error { constructor() { super('Invite not found or expired'); this.name = 'InviteNotFoundError'; } }
export class InviteError extends Error { constructor(message: string) { super(message); this.name = 'InviteError'; } }

interface InviteRow {
  id: string; token: string; challenger_id: string; challenger_username?: string;
  challenger_team_id: string; status: string; claimed_by: string | null;
  match_id: string | null; expires_at: string; created_at: string;
}

function generateToken(): string {
  return crypto.randomBytes(9).toString('base64url'); // 12 url-safe chars
}

export async function createInvite(
  challengerId: string,
  teamId: string
): Promise<{ token: string; shareUrl: string }> {
  // Verify team ownership
  const teamResult = await query<{ id: string }>(
    'SELECT id FROM teams WHERE id = $1 AND user_id = $2 AND is_active = TRUE',
    [teamId, challengerId]
  );
  if (!teamResult.rows[0]) throw new InviteError('Team not found');

  const token = generateToken();
  await query(
    `INSERT INTO challenge_invites (token, challenger_id, challenger_team_id)
     VALUES ($1, $2, $3)`,
    [token, challengerId, teamId]
  );

  const webBase = (process.env['WEB_BASE_URL'] ?? process.env['WEB_ORIGIN'] ?? 'https://edenmargame.com');
  const shareUrl = `${webBase}/l/i/${token}`;
  logger.info({ challengerId, token }, 'Challenge invite created');
  return { token, shareUrl };
}

export async function getInviteInfo(
  token: string
): Promise<{ challengerUsername: string; status: string; expiresAt: string }> {
  // Expire stale invites
  await query(
    `UPDATE challenge_invites SET status = 'expired'
     WHERE status = 'open' AND expires_at < NOW()`,
    []
  );
  const result = await query<InviteRow & { challenger_username: string }>(
    `SELECT ci.*, u.username AS challenger_username
     FROM challenge_invites ci JOIN users u ON u.id = ci.challenger_id
     WHERE ci.token = $1`,
    [token]
  );
  const inv = result.rows[0];
  if (!inv) throw new InviteNotFoundError();
  return { challengerUsername: inv.challenger_username, status: inv.status, expiresAt: inv.expires_at };
}

export async function claimInvite(
  token: string,
  claimerId: string,
  claimerTeamId: string
): Promise<{ matchId: string }> {
  return withTransaction(async (client) => {
    const result = await client.query<InviteRow & { challenger_username: string }>(
      `SELECT ci.*, u.username AS challenger_username
       FROM challenge_invites ci JOIN users u ON u.id = ci.challenger_id
       WHERE ci.token = $1 FOR UPDATE`,
      [token]
    );
    const inv = result.rows[0];
    if (!inv) throw new InviteNotFoundError();
    if (inv.status === 'claimed') throw new InviteError('This invite has already been claimed');
    if (inv.status === 'expired' || new Date(inv.expires_at) < new Date()) {
      await client.query(`UPDATE challenge_invites SET status = 'expired' WHERE id = $1`, [inv.id]);
      throw new InviteError('This invite has expired');
    }
    if (inv.challenger_id === claimerId) throw new InviteError('You cannot accept your own challenge');
    // Friends: a blocked player cannot claim your invite link (either way).
    if (await blockedEitherWay(client, inv.challenger_id, claimerId)) throw new InviteError(NOT_ACCEPTING_CHALLENGES);

    // Verify claimer team ownership
    const teamResult = await client.query<{ id: string }>(
      'SELECT id FROM teams WHERE id = $1 AND user_id = $2 AND is_active = TRUE',
      [claimerTeamId, claimerId]
    );
    if (!teamResult.rows[0]) throw new InviteError('Team not found');

    // Audit 7: the inviter must still exist and still own an active team.
    if (!(await challengerStillValid(client, inv.challenger_id, inv.challenger_team_id))) {
      throw new InviteError('This invite is no longer available');
    }

    const { matchId } = await createMatch(
      inv.challenger_id, claimerId,
      inv.challenger_team_id, claimerTeamId,
      config.game.turnDeadlineHours,
      false,
      client, // M6: same transaction as the invite UPDATE
    );

    await client.query(
      `UPDATE challenge_invites SET status = 'claimed', claimed_by = $1, match_id = $2 WHERE id = $3`,
      [claimerId, matchId, inv.id]
    );

    onCommit(client, () => {
      void notifyUser(inv.challenger_id, 'CHALLENGE_ACCEPTED', { matchId, opponentUsername: '' });
    });

    logger.info({ token, claimerId, matchId }, 'Challenge invite claimed');
    return { matchId };
  });
}

// Get all pending challenges for a user (both sent and received)
export async function getChallenges(userId: string): Promise<{
  received: ChallengeRow[];
  sent: ChallengeRow[];
  sentInvites: InviteRow[];
}> {
  // Expire old challenges and invites
  await Promise.all([
    query('UPDATE challenges SET status = $1 WHERE status = $2 AND expires_at < NOW()', ['expired', 'pending']),
    query(`UPDATE challenge_invites SET status = 'expired' WHERE status = 'open' AND expires_at < NOW()`, []),
  ]);

  const received = await query<ChallengeRow>(
    'SELECT * FROM challenges WHERE opponent_id = $1 AND status = $2 ORDER BY created_at DESC',
    [userId, 'pending']
  );
  const sent = await query<ChallengeRow>(
    'SELECT * FROM challenges WHERE challenger_id = $1 AND status IN ($2, $3) ORDER BY created_at DESC LIMIT 10',
    [userId, 'pending', 'accepted']
  );
  const sentInvites = await query<InviteRow>(
    `SELECT * FROM challenge_invites WHERE challenger_id = $1
     AND status IN ('open', 'claimed') ORDER BY created_at DESC LIMIT 10`,
    [userId]
  );

  return { received: received.rows, sent: sent.rows, sentInvites: sentInvites.rows };
}
