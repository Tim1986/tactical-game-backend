"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TurnValidationError = exports.FABLE_BRAIN_BUDGET_MS = exports.MAX_ACTIVE_PVE_MATCHES = exports.PveLimitError = exports.TeamUnitsMissingError = exports.MatchTeamNotFoundError = exports.ActionConflictError = exports.SeqMismatchError = exports.NotYourTurnError = exports.MatchNotActiveError = exports.MatchAccessError = exports.MatchNotFoundError = exports.FABLE_PLAYER_ID = void 0;
exports.actionHash = actionHash;
exports.createPveMatch = createPveMatch;
exports.createMatch = createMatch;
exports.getMatch = getMatch;
exports.getMatchWithPlayers = getMatchWithPlayers;
exports.getUserMatches = getUserMatches;
exports.getTurnEventsSince = getTurnEventsSince;
exports.submitTurn = submitTurn;
exports.submitRodAction = submitRodAction;
exports.submitRodEndTurn = submitRodEndTurn;
exports.forfeitMatch = forfeitMatch;
exports.timeoutMatch = timeoutMatch;
exports.getTurnHistory = getTurnHistory;
exports.healStuckFableMatch = healStuckFableMatch;
exports.healStuckFableMatches = healStuckFableMatches;
const pool_js_1 = require("../db/pool.js");
const afterCommit_js_1 = require("../db/afterCommit.js");
// area_shape / self_status have no DB columns — overlay them from gameData or
// rings resolve as full squares and orthogonal AoEs hit diagonals. See abilityShape.ts.
const abilityShape_js_1 = require("../config/abilityShape.js");
const turnProcessor_js_1 = require("../game/turnProcessor.js");
Object.defineProperty(exports, "TurnValidationError", { enumerable: true, get: function () { return turnProcessor_js_1.TurnValidationError; } });
const initialState_js_1 = require("../game/initialState.js");
Object.defineProperty(exports, "FABLE_PLAYER_ID", { enumerable: true, get: function () { return initialState_js_1.FABLE_PLAYER_ID; } });
const fableTeams_js_1 = require("../config/fableTeams.js");
const skinEarnService_js_1 = require("./skinEarnService.js");
const eloService_js_1 = require("./eloService.js");
const logger_js_1 = require("../utils/logger.js");
const sentry_js_1 = require("../observability/sentry.js");
const notificationService_js_1 = require("./notificationService.js");
const achievementService_js_1 = require("./achievementService.js");
const aiBrain_js_1 = require("../ai/aiBrain.js");
const crypto_1 = require("crypto");
class MatchNotFoundError extends Error {
    constructor() { super('Match not found'); this.name = 'MatchNotFoundError'; }
}
exports.MatchNotFoundError = MatchNotFoundError;
class MatchAccessError extends Error {
    constructor() { super('You are not a participant in this match'); this.name = 'MatchAccessError'; }
}
exports.MatchAccessError = MatchAccessError;
class MatchNotActiveError extends Error {
    constructor() { super('This match is no longer active'); this.name = 'MatchNotActiveError'; }
}
exports.MatchNotActiveError = MatchNotActiveError;
class NotYourTurnError extends Error {
    constructor() { super('It is not your turn'); this.name = 'NotYourTurnError'; }
}
exports.NotYourTurnError = NotYourTurnError;
class SeqMismatchError extends Error {
    constructor(expected, got) { super(`Expected seq ${expected}, got ${got}`); this.name = 'SeqMismatchError'; }
}
exports.SeqMismatchError = SeqMismatchError;
/** M10: a replayed seq whose action differs from the one applied, or a stale turnNumber. */
class ActionConflictError extends Error {
    constructor(message) { super(message); this.name = 'ActionConflictError'; }
}
exports.ActionConflictError = ActionConflictError;
/** M8: team id unknown, inactive, or not the caller's. Route maps to 404. */
class MatchTeamNotFoundError extends Error {
    constructor() { super('Team not found'); this.name = 'MatchTeamNotFoundError'; }
}
exports.MatchTeamNotFoundError = MatchTeamNotFoundError;
/** M7: per-user cap on concurrently active online PvE matches. */
/** Nit (M9): a team references a unit definition that no longer exists. */
class TeamUnitsMissingError extends MatchTeamNotFoundError {
    teamId;
    constructor(teamId) {
        super();
        this.teamId = teamId;
        this.name = 'TeamUnitsMissingError';
    }
}
exports.TeamUnitsMissingError = TeamUnitsMissingError;
class PveLimitError extends Error {
    constructor() { super('Too many active Fable matches — finish or forfeit one first'); this.name = 'PveLimitError'; }
}
exports.PveLimitError = PveLimitError;
/** M7: cap on concurrently active online PvE matches per user. */
exports.MAX_ACTIVE_PVE_MATCHES = 5;
/**
 * M7: wall-clock budget for Fable's brain per request. The brain is synchronous
 * and cannot be interrupted mid-plan, so this bounds the NUMBER of planned
 * turns: once spent, any remaining consecutive Fable turns in this request are
 * plain END_TURNs. A real fix is a worker thread (owner call, see
 * DECISIONS_FOR_REVIEW). It now runs with no row lock and no pooled connection.
 */
exports.FABLE_BRAIN_BUDGET_MS = 3000;
/** Pool-level query wrapped to look like a client, so helpers can take either. */
const poolQuerier = { query: ((text, params) => (0, pool_js_1.query)(text, params)) };
/** Stable hash of an action for ROD replay comparison (M10). Key order independent. */
function actionHash(action) {
    const norm = (v) => {
        if (Array.isArray(v))
            return v.map(norm);
        if (v && typeof v === 'object')
            return Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])]));
        return v;
    };
    return (0, crypto_1.createHash)('sha256').update(JSON.stringify(norm(action))).digest('hex').slice(0, 32);
}
// M18: one deadline length everywhere (was 72 hardcoded after the first turn).
// Read from env directly, same default as config.game.turnDeadlineHours —
// importing config here would make every service test need DATABASE_URL.
const TURN_DEADLINE_HOURS = Number.parseInt(process.env.TURN_DEADLINE_HOURS ?? '', 10) || 72;
function deadlineFromNow() {
    const d = new Date();
    d.setHours(d.getHours() + TURN_DEADLINE_HOURS);
    return d.toISOString();
}
const fableBrain = new aiBrain_js_1.OptimalBrain();
async function createPveMatch(humanPlayerId, humanTeamId, fableTeamId, difficulty = 'hard') {
    // `fableTeamId` is either one of the player's own teams (the original
    // behaviour) or one of Fable's rosters — a concrete roster id, or the
    // 'fable-random' sentinel meaning "roll one". Resolving here rather than in
    // the route means every caller gets the same treatment, and the id stored in
    // `player_two_team` is always a real team row.
    const fableIsRoster = (0, fableTeams_js_1.isFableTeamId)(fableTeamId);
    const resolvedFableTeamId = fableIsRoster
        ? (0, fableTeams_js_1.resolveFableTeam)(fableTeamId).id
        : fableTeamId;
    // M8: the human side must be the caller's own active team; a non-roster
    // Fable side must be too (otherwise anyone could play — and read — any
    // user's team by id). Unknown ids are a 404, not a 500.
    const ownIds = fableIsRoster ? [humanTeamId] : [humanTeamId, fableTeamId];
    const owned = await (0, pool_js_1.query)('SELECT id FROM teams WHERE id = ANY($1) AND user_id = $2 AND is_active = TRUE', [ownIds, humanPlayerId]);
    const ownedSet = new Set(owned.rows.map((r) => r.id));
    if (!ownIds.every((id) => ownedSet.has(id)))
        throw new MatchTeamNotFoundError();
    // M7: cap concurrently active online PvE matches per user.
    const active = await (0, pool_js_1.query)("SELECT COUNT(*) AS count FROM matches WHERE player_one_id = $1 AND is_pve = TRUE AND status = 'active'", [humanPlayerId]);
    if (parseInt(active.rows[0]?.count ?? '0', 10) >= exports.MAX_ACTIVE_PVE_MATCHES)
        throw new PveLimitError();
    const [humanResult, fableResult] = await Promise.all([
        loadTeamUnitsWithPlacement(humanTeamId),
        loadTeamUnitsWithPlacement(resolvedFableTeamId),
    ]);
    // Human always goes first in PvE — simpler UX, no auto-process needed at creation
    const initialState = (0, initialState_js_1.buildInitialState)(humanPlayerId, initialState_js_1.FABLE_PLAYER_ID, humanResult.units, fableResult.units, humanResult.placement, fableResult.placement, humanPlayerId, humanResult.customizations, fableResult.customizations, initialState_js_1.FABLE_HP_SCALE[difficulty]);
    const result = await (0, pool_js_1.query)(`INSERT INTO matches (player_one_id, player_two_id, player_one_team, player_two_team, status, active_player_id, turn_number, turn_deadline, match_state, is_pve)
     VALUES ($1, $2, $3, $4, 'active', $5, 1, $6, $7, TRUE) RETURNING id`, [humanPlayerId, initialState_js_1.FABLE_PLAYER_ID, humanTeamId, resolvedFableTeamId, humanPlayerId, deadlineFromNow(), JSON.stringify(initialState)]);
    const matchId = result.rows[0].id;
    logger_js_1.logger.info({ matchId, humanPlayerId }, 'PvE match created');
    return { matchId, state: initialState };
}
// isRanked: only matchmaking (random ladder) matches are ranked and affect ELO.
// Challenge/invite matches are between chosen opponents and are trivially gameable,
// so they default to unranked. Fail-closed: callers must opt in to ranked.
//
// M6: pass the caller's transaction `client` so the INSERT commits or rolls back
// with the queue/challenge/invite writes that guard it. Without it the match
// row committed on its own pool connection and survived a rollback.
async function createMatch(playerOneId, playerTwoId, playerOneTeamId, playerTwoTeamId, turnDeadlineHours, isRanked = false, client) {
    const q = client ?? poolQuerier;
    // Sequential, not Promise.all: a pg client runs one query at a time anyway.
    const p1Result = await loadTeamUnitsWithPlacement(playerOneTeamId, q);
    const p2Result = await loadTeamUnitsWithPlacement(playerTwoTeamId, q);
    const initialState = (0, initialState_js_1.buildInitialState)(playerOneId, playerTwoId, p1Result.units, p2Result.units, p1Result.placement, p2Result.placement, undefined, p1Result.customizations, p2Result.customizations);
    const deadline = new Date();
    deadline.setHours(deadline.getHours() + turnDeadlineHours);
    const result = await q.query('INSERT INTO matches (player_one_id, player_two_id, player_one_team, player_two_team, status, active_player_id, turn_number, turn_deadline, match_state, is_ranked) VALUES ($1, $2, $3, $4, ' + "'active'" + ', $5, 1, $6, $7, $8) RETURNING id', [playerOneId, playerTwoId, playerOneTeamId, playerTwoTeamId, initialState.activePlayerId, deadline.toISOString(), JSON.stringify(initialState), isRanked]);
    const matchId = result.rows[0].id;
    logger_js_1.logger.info({ matchId, playerOneId, playerTwoId, isRanked }, 'Match created');
    return { matchId, state: initialState };
}
async function getMatch(matchId, requestingUserId) {
    const result = await (0, pool_js_1.query)('SELECT * FROM matches WHERE id = $1', [matchId]);
    const match = result.rows[0];
    if (!match)
        throw new MatchNotFoundError();
    if (match.player_one_id !== requestingUserId && match.player_two_id !== requestingUserId)
        throw new MatchAccessError();
    return match;
}
async function getMatchWithPlayers(matchId, requestingUserId) {
    const result = await (0, pool_js_1.query)(`SELECT m.*, u1.username AS p1_username, u2.username AS p2_username
     FROM matches m
     JOIN users u1 ON u1.id = m.player_one_id
     JOIN users u2 ON u2.id = m.player_two_id
     WHERE m.id = $1`, [matchId]);
    const row = result.rows[0];
    if (!row)
        throw new MatchNotFoundError();
    if (row.player_one_id !== requestingUserId && row.player_two_id !== requestingUserId)
        throw new MatchAccessError();
    if (row.is_pve && row.status === 'active' && row.active_player_id === initialState_js_1.FABLE_PLAYER_ID && !fableInflight.has(row.id)) {
        try {
            if (await healStuckFableMatch(row)) {
                const healed = (await (0, pool_js_1.query)('SELECT * FROM matches WHERE id = $1', [matchId])).rows[0];
                if (healed)
                    return { match: { ...row, ...healed }, playerOneUsername: row.p1_username, playerTwoUsername: row.p2_username };
            }
        }
        catch (err) {
            logger_js_1.logger.error({ err, matchId }, 'Fable self-heal on GET failed');
            (0, sentry_js_1.captureError)(err, { msg: 'Fable self-heal on GET failed', matchId });
        }
    }
    return { match: row, playerOneUsername: row.p1_username, playerTwoUsername: row.p2_username };
}
async function getUserMatches(userId) {
    const result = await (0, pool_js_1.query)(
    // M19: summary columns only — match_state / last_turn_events are large and
    // the list route never returns them.
    `SELECT m.id, m.player_one_id, m.player_two_id, m.status, m.active_player_id, m.turn_number,
            m.turn_deadline, m.winner_id, m.elo_delta_p1, m.elo_delta_p2, m.created_at, COALESCE(m.completed_at, m.created_at) AS updated_at,
            m.completed_at, m.is_pve, u1.username AS player_one_username, u2.username AS player_two_username
     FROM matches m
     JOIN users u1 ON u1.id = m.player_one_id
     JOIN users u2 ON u2.id = m.player_two_id
     WHERE (m.player_one_id = $1 OR m.player_two_id = $1)
       -- AUDIT RC124 #5: every active match, plus the 20 newest of any status
       -- (the client prunes combat logs of matches not listed as active).
       AND (m.status = 'active' OR m.id IN (
         SELECT x.id FROM matches x WHERE x.player_one_id = $1 OR x.player_two_id = $1
         ORDER BY x.created_at DESC LIMIT 20))
     ORDER BY m.created_at DESC`, [userId]);
    return result.rows;
}
/**
 * Per-turn events for every turn AFTER `sinceTurn` — the combat-log gap filler.
 *
 * A returning client hands over the last turn number its persisted log covers
 * and gets back everything it missed, in order. Turns recorded before
 * migration 0025 return events: [] (they were never stored); the client shows
 * those turns as headers with no detail, which is the honest rendering.
 * Access is the same rule as GET /matches/:id — participants only.
 */
async function getTurnEventsSince(matchId, userId, sinceTurn) {
    const m = await (0, pool_js_1.query)('SELECT * FROM matches WHERE id = $1', [matchId]);
    const match = m.rows[0];
    if (!match)
        throw new MatchNotFoundError();
    if (match.player_one_id !== userId && match.player_two_id !== userId)
        throw new MatchAccessError();
    const result = await (0, pool_js_1.query)(`SELECT turn_number, player_id, events FROM turn_history
      WHERE match_id = $1 AND turn_number > $2
      ORDER BY turn_number ASC LIMIT 200`, [matchId, sinceTurn]);
    return result.rows.map((r) => ({ turnNumber: r.turn_number, playerId: r.player_id, events: r.events ?? [] }));
}
async function submitTurn(matchId, submittingPlayerId, actions) {
    const p1 = await (0, pool_js_1.withTransaction)(async (client) => {
        const matchResult = await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId]);
        const match = matchResult.rows[0];
        if (!match)
            throw new MatchNotFoundError();
        if (match.player_one_id !== submittingPlayerId && match.player_two_id !== submittingPlayerId)
            throw new MatchAccessError();
        if (match.status !== 'active')
            throw new MatchNotActiveError();
        // M1: a roll-on-demand turn is open (actions already applied via /action).
        // processTurn would re-run beginTurn, reset the acted flags and re-tick
        // burn — i.e. let the player act twice. The shipped client only uses /turn
        // when it sent no /action this turn, so this never blocks honest play.
        if (match.match_state.turnContext) {
            // B3: a 1.0.123 client that lost a /action reply ends its turn via the
            // legacy /turn with exactly [END_TURN]; finish the open turn for it.
            if (actions.length === 1 && actions[0].type === 'END_TURN' && match.active_player_id === submittingPlayerId)
                return { delegate: true };
            throw new turnProcessor_js_1.TurnValidationError('A turn is already in progress — finish it with end-turn');
        }
        const abilityMap = await loadAbilityMap(client);
        const humanResult = (0, turnProcessor_js_1.processTurn)(match.match_state, actions, submittingPlayerId, match.player_one_id, match.player_two_id, abilityMap);
        await client.query('INSERT INTO turn_history (match_id, player_id, turn_number, actions, state_snapshot, events) VALUES ($1, $2, $3, $4, $5, $6)', [matchId, submittingPlayerId, match.turn_number, JSON.stringify(actions), JSON.stringify(humanResult.updatedState), JSON.stringify(humanResult.events)]);
        if (humanResult.matchOver) {
            await finalizeMatch(client, match, humanResult.winnerId, { state: humanResult.updatedState, events: humanResult.events, submittingPlayerId });
        }
        else {
            await client.query('UPDATE matches SET match_state = $1, active_player_id = $2, turn_number = $3, turn_deadline = $4, last_turn_events = $5 WHERE id = $6', [JSON.stringify(humanResult.updatedState), humanResult.updatedState.activePlayerId, humanResult.updatedState.turnNumber, deadlineFromNow(), JSON.stringify(humanResult.events), matchId]);
        }
        const updated = (await client.query('SELECT * FROM matches WHERE id = $1', [matchId])).rows[0];
        const fableNext = !humanResult.matchOver && match.is_pve && humanResult.updatedState.activePlayerId === initialState_js_1.FABLE_PLAYER_ID;
        const fablePlayerId = match.player_one_id === submittingPlayerId ? match.player_two_id : match.player_one_id;
        return { result: humanResult, match: updated, fable: fableNext ? { abilityMap, fablePlayerId } : undefined };
    });
    if (p1.delegate) {
        const r = await submitRodEndTurn(matchId, submittingPlayerId);
        return { result: { updatedState: r.updatedState, events: r.events, matchOver: r.matchOver, winnerId: r.winnerId }, match: r.match };
    }
    // M13: push only after COMMIT.
    if (!p1.result.matchOver && !p1.match.is_pve) {
        setImmediate(() => { void (0, notificationService_js_1.notifyUser)(p1.result.updatedState.activePlayerId, 'YOUR_TURN', { matchId }); });
    }
    if (!p1.fable)
        return { result: p1.result, match: p1.match };
    // M7: Fable's turns are planned OUTSIDE the transaction (no row lock, no
    // pooled connection held) and applied in a second, re-checked transaction.
    const fable = await applyFableTurns(matchId, Number(p1.match.turn_number), p1.result.updatedState, submittingPlayerId, p1.fable.fablePlayerId, p1.fable.abilityMap, p1.result.events);
    const allEvents = [...p1.result.events, ...fable.events];
    const result = { ...p1.result, updatedState: fable.state, matchOver: fable.matchOver, winnerId: fable.winnerId, events: allEvents };
    return { result, match: fable.match ?? p1.match };
}
/**
 * M7: plan Fable's consecutive turns in memory (no DB), then persist them in a
 * fresh transaction that re-locks the row and checks nothing moved meanwhile
 * (still active, Fable to move, same turn_number). If something did move — a
 * concurrent forfeit, the deadline enforcer — the planned turns are dropped.
 *
 * If the process dies between the human's commit and this write, the match is
 * left with Fable to move and nobody to move it; the deadline enforcer then
 * completes it as a human win after the turn deadline (logged in
 * DECISIONS_FOR_REVIEW as an accepted gap).
 */
async function applyFableTurns(matchId, expectedTurnNumber, state, humanPlayerId, fablePlayerId, abilityMap, priorEvents) {
    // B1: a throw in the brain or engine must not orphan the match on Fable's
    // turn (the human's turn is already committed). Fall back to plain END_TURNs.
    // AUDIT RC124 #6: the in-flight mark spans the plan AND its write (it used
    // to wrap only the synchronous plan, so no request could ever see it).
    fableInflight.set(matchId, (fableInflight.get(matchId) ?? 0) + 1);
    try {
        let plan;
        try {
            plan = planFableTurns(state, humanPlayerId, fablePlayerId, abilityMap);
        }
        catch (err) {
            // The human's turn is already committed: do not answer 500. Leave the
            // match on Fable to move; a later GET / the deadline job heals it.
            logger_js_1.logger.error({ err, matchId }, 'Fable turn plan failed; left for the heal path');
            (0, sentry_js_1.captureError)(err, { msg: 'Fable turn plan failed; left for the heal path', matchId });
            return { state, events: [], matchOver: false, winnerId: null, match: null };
        }
        return await writeFablePlan(matchId, expectedTurnNumber, state, humanPlayerId, fablePlayerId, plan, priorEvents);
    }
    finally {
        const n = (fableInflight.get(matchId) ?? 1) - 1;
        if (n > 0)
            fableInflight.set(matchId, n);
        else
            fableInflight.delete(matchId);
    }
}
async function writeFablePlan(matchId, expectedTurnNumber, state, humanPlayerId, fablePlayerId, plan, priorEvents) {
    return (0, pool_js_1.withTransaction)(async (client) => {
        const row = (await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId])).rows[0];
        if (!row || row.status !== 'active' || row.active_player_id !== fablePlayerId || Number(row.turn_number) !== expectedTurnNumber) {
            logger_js_1.logger.warn({ matchId, expectedTurnNumber }, 'Fable turn plan discarded: match changed while planning');
            return { state: row?.match_state ?? state, events: [], matchOver: row ? row.status !== 'active' : false, winnerId: row?.winner_id ?? null, match: row ?? null };
        }
        for (const t of plan.turns) {
            await client.query('INSERT INTO turn_history (match_id, player_id, turn_number, actions, state_snapshot, events) VALUES ($1, $2, $3, $4, $5, $6)', [matchId, fablePlayerId, t.turnNumber, JSON.stringify(t.actions), JSON.stringify(t.state), JSON.stringify(t.events)]);
        }
        if (plan.matchOver) {
            await finalizeMatch(client, row, plan.winnerId, { state: plan.state, events: [...priorEvents, ...plan.events], submittingPlayerId: humanPlayerId });
        }
        else {
            await client.query('UPDATE matches SET match_state = $1, active_player_id = $2, turn_number = $3, turn_deadline = $4, last_turn_events = $5 WHERE id = $6', [JSON.stringify(plan.state), plan.state.activePlayerId, plan.state.turnNumber, deadlineFromNow(), JSON.stringify([...priorEvents, ...plan.events]), matchId]);
        }
        const updated = (await client.query('SELECT * FROM matches WHERE id = $1', [matchId])).rows[0];
        return { state: plan.state, events: plan.events, matchOver: plan.matchOver, winnerId: plan.winnerId, match: updated };
    });
}
async function submitRodAction(matchId, submittingPlayerId, action, seq, turnNumber) {
    return (0, pool_js_1.withTransaction)(async (client) => {
        const matchResult = await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId]);
        const match = matchResult.rows[0];
        if (!match)
            throw new MatchNotFoundError();
        if (match.player_one_id !== submittingPlayerId && match.player_two_id !== submittingPlayerId)
            throw new MatchAccessError();
        const state = match.match_state;
        const tc = state.turnContext;
        const hash = actionHash(action);
        // M10: idempotent replay — same seq, same turn, same action: return the
        // events the first call produced (the actor's retry after a lost response
        // must still see its roll). Checked BEFORE the status check so a retried
        // killing blow returns its result instead of 409 "no longer active".
        if (tc?.lastAction && seq === tc.seq && tc.lastAction.seq === seq && state.activePlayerId === submittingPlayerId
            && (turnNumber === undefined || turnNumber === tc.lastAction.turnNumber)) {
            if (tc.lastAction.hash !== hash)
                throw new ActionConflictError(`seq ${seq} was already used for a different action`);
            return {
                events: tc.lastAction.events, updatedState: state, matchOver: match.status !== 'active',
                winnerId: match.status !== 'active' ? match.winner_id : null, turnNumber: tc.lastAction.turnNumber, replayed: true,
            };
        }
        if (match.status !== 'active')
            throw new MatchNotActiveError();
        // IDOR: only the active player may submit actions
        if (state.activePlayerId !== submittingPlayerId)
            throw new NotYourTurnError();
        // M10: a delayed request from an earlier turn must not apply to this one.
        if (turnNumber !== undefined && turnNumber !== state.turnNumber) {
            throw new ActionConflictError(`Action is for turn ${turnNumber}, match is on turn ${state.turnNumber}`);
        }
        const expectedSeq = (tc?.seq ?? -1) + 1;
        // Legacy replay (turnContext written before lastAction existed): keep the
        // old empty-events answer rather than reject.
        if (tc && seq === tc.seq) {
            return { events: [], updatedState: state, matchOver: false, winnerId: null, turnNumber: state.turnNumber, replayed: true };
        }
        if (seq !== expectedSeq)
            throw new SeqMismatchError(expectedSeq, seq);
        const abilityMap = await loadAbilityMap(client);
        const p1 = match.player_one_id;
        const p2 = match.player_two_id;
        const allEvents = [];
        let currentState = state;
        // First action of the turn: open the turn via beginTurn
        if (!tc) {
            const begun = (0, turnProcessor_js_1.beginTurn)(currentState, action, submittingPlayerId, p1, p2);
            allEvents.push(...begun.events);
            if (begun.matchOver) {
                // Whole-turn events for the absent opponent = whatever earlier /action
                // calls accumulated on the turnContext, plus this call's.
                await finalizeMatch(client, match, begun.winnerId, {
                    state: begun.updatedState,
                    events: [...(state.turnContext?.events ?? []), ...allEvents],
                    submittingPlayerId,
                });
                return { events: allEvents, updatedState: begun.updatedState, matchOver: true, winnerId: begun.winnerId, turnNumber: state.turnNumber };
            }
            currentState = begun.updatedState;
        }
        const applied = (0, turnProcessor_js_1.applyAction)(currentState, action, submittingPlayerId, p1, p2, abilityMap);
        allEvents.push(...applied.events);
        // Stamp the seq onto the persisted turnContext
        const newTc = applied.updatedState.turnContext;
        newTc.seq = seq;
        // Accumulate this call's events (beginTurn's included) onto the turnContext.
        // last_turn_events is only written at end-turn — without carrying these
        // between calls, the opponent's poll would get a turn with no action events
        // and their combat log/replay would silently drop everything the turn did.
        newTc.events = [...(state.turnContext?.events ?? []), ...allEvents];
        // M10: remember what this seq did so a retry gets the same answer.
        newTc.lastAction = { seq, hash, events: allEvents, turnNumber: state.turnNumber };
        if (applied.matchOver) {
            await finalizeMatch(client, match, applied.winnerId, {
                state: applied.updatedState,
                events: [...(state.turnContext?.events ?? []), ...allEvents],
                submittingPlayerId,
            });
            return { events: allEvents, updatedState: applied.updatedState, matchOver: true, winnerId: applied.winnerId, turnNumber: state.turnNumber };
        }
        await client.query('UPDATE matches SET match_state = $1 WHERE id = $2', [JSON.stringify(applied.updatedState), matchId]);
        return { events: allEvents, updatedState: applied.updatedState, matchOver: false, winnerId: null, turnNumber: state.turnNumber };
    });
}
async function submitRodEndTurn(matchId, submittingPlayerId, turnNumber) {
    const r = await (0, pool_js_1.withTransaction)(async (client) => {
        const matchResult = await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId]);
        const match = matchResult.rows[0];
        if (!match)
            throw new MatchNotFoundError();
        if (match.player_one_id !== submittingPlayerId && match.player_two_id !== submittingPlayerId)
            throw new MatchAccessError();
        // M10: idempotent end-turn. A client that supplies the turn it is ending
        // and finds the match already past it (or completed) gets the current
        // state back instead of 403/422 — iff that turn's history row is its own.
        // Response events are empty: the original response carried them, and the
        // client refetches lastTurnEvents for the opponent's part anyway.
        if (turnNumber !== undefined && (Number(match.turn_number) > turnNumber || match.status !== 'active')) {
            const h = await client.query('SELECT player_id FROM turn_history WHERE match_id = $1 AND turn_number = $2', [matchId, turnNumber]);
            if (h.rows[0]?.player_id === submittingPlayerId) {
                return { events: [], updatedState: match.match_state, matchOver: match.status !== 'active', winnerId: match.winner_id, match, replayed: true };
            }
        }
        if (match.status !== 'active')
            throw new MatchNotActiveError();
        const state = match.match_state;
        if (state.activePlayerId !== submittingPlayerId)
            throw new NotYourTurnError();
        if (turnNumber !== undefined && turnNumber !== state.turnNumber) {
            throw new ActionConflictError(`End-turn is for turn ${turnNumber}, match is on turn ${state.turnNumber}`);
        }
        if (!state.turnContext)
            throw new turnProcessor_js_1.TurnValidationError('No turn in progress — submit at least one action first');
        const p1 = match.player_one_id;
        const p2 = match.player_two_id;
        const allEvents = [];
        // The per-action events accumulated across this turn's /action calls
        // (endTurn deletes the turnContext, so read them before finalizing).
        // They belong in last_turn_events but NOT in this response's `events` —
        // the acting client already displayed them per-action and splices its own
        // copy in front of this response; returning them again would double them.
        const actionEvents = state.turnContext.events ?? [];
        const finalized = (0, turnProcessor_js_1.endTurn)(state, submittingPlayerId, p1, p2);
        allEvents.push(...finalized.events);
        const fetchMatch = () => client.query('SELECT * FROM matches WHERE id = $1', [matchId]).then(r => r.rows[0]);
        if (finalized.matchOver) {
            await finalizeMatch(client, match, finalized.winnerId, {
                state: finalized.updatedState,
                events: [...actionEvents, ...allEvents],
                submittingPlayerId,
            });
            return { events: allEvents, updatedState: finalized.updatedState, matchOver: true, winnerId: finalized.winnerId, match: await fetchMatch() };
        }
        // Record turn history (actions not tracked per-ROD-call; log empty list).
        // events = the COMPLETE turn as an absent observer needs it: the per-action
        // events accumulated across /action calls PLUS end-turn resolution — the
        // same composition last_turn_events gets below. Storing only `allEvents`
        // here would strip every attack from the permanent record.
        await client.query('INSERT INTO turn_history (match_id, player_id, turn_number, actions, state_snapshot, events) VALUES ($1, $2, $3, $4, $5, $6)', [matchId, submittingPlayerId, match.turn_number, JSON.stringify([]), JSON.stringify(finalized.updatedState), JSON.stringify([...actionEvents, ...allEvents])]);
        await client.query('UPDATE matches SET match_state = $1, active_player_id = $2, turn_number = $3, turn_deadline = $4, last_turn_events = $5 WHERE id = $6', [JSON.stringify(finalized.updatedState), finalized.updatedState.activePlayerId, finalized.updatedState.turnNumber, deadlineFromNow(), JSON.stringify([...actionEvents, ...allEvents]), matchId]);
        const fableNext = match.is_pve && finalized.updatedState.activePlayerId === initialState_js_1.FABLE_PLAYER_ID;
        return {
            events: allEvents, updatedState: finalized.updatedState, matchOver: false, winnerId: null, match: await fetchMatch(),
            fable: fableNext ? { abilityMap: await loadAbilityMap(client), fablePlayerId: p1 === submittingPlayerId ? p2 : p1, priorEvents: [...actionEvents, ...allEvents] } : undefined,
        };
    });
    if (r.replayed || r.matchOver)
        return { events: r.events, updatedState: r.updatedState, matchOver: r.matchOver, winnerId: r.winnerId, match: r.match, replayed: r.replayed };
    if (!r.match.is_pve) {
        // M13: push only after COMMIT.
        setImmediate(() => { void (0, notificationService_js_1.notifyUser)(r.updatedState.activePlayerId, 'YOUR_TURN', { matchId }); });
    }
    if (!r.fable)
        return { events: r.events, updatedState: r.updatedState, matchOver: false, winnerId: null, match: r.match };
    // M7: Fable outside the lock (see applyFableTurns).
    const fable = await applyFableTurns(matchId, Number(r.match.turn_number), r.updatedState, submittingPlayerId, r.fable.fablePlayerId, r.fable.abilityMap, r.fable.priorEvents);
    return {
        events: [...r.events, ...fable.events], updatedState: fable.state,
        matchOver: fable.matchOver, winnerId: fable.matchOver ? fable.winnerId : null, match: fable.match ?? r.match,
    };
}
async function forfeitMatch(matchId, forfeitingPlayerId) {
    return (0, pool_js_1.withTransaction)(async (client) => {
        const matchResult = await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId]);
        const match = matchResult.rows[0];
        if (!match)
            throw new MatchNotFoundError();
        if (match.player_one_id !== forfeitingPlayerId && match.player_two_id !== forfeitingPlayerId)
            throw new MatchAccessError();
        if (match.status !== 'active')
            throw new MatchNotActiveError();
        const winnerId = match.player_one_id === forfeitingPlayerId ? match.player_two_id : match.player_one_id;
        await finalizeMatch(client, match, winnerId);
    });
}
/**
 * M2 + M3: complete one match whose turn deadline has passed. Runs under the
 * row lock and RE-CHECKS status and deadline on the locked row, so a turn
 * submitted between the enforcer's SELECT and this call wins (the match is
 * left alone). Goes through finalizeMatch, so ranked timeouts apply Elo/XP,
 * analytics and achievements exactly like a forfeit by the stalling player.
 * Returns the winner id, or null when nothing was done.
 */
async function timeoutMatch(matchId) {
    const done = await (0, pool_js_1.withTransaction)(async (client) => {
        const row = (await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId])).rows[0];
        if (!row || row.status !== 'active' || !row.turn_deadline)
            return null;
        if (new Date(row.turn_deadline).getTime() >= Date.now())
            return null;
        const winnerId = row.active_player_id === row.player_one_id ? row.player_two_id : row.player_one_id;
        await finalizeMatch(client, row, winnerId);
        return { winnerId };
    });
    if (done) {
        logger_js_1.logger.info({ matchId, winnerId: done.winnerId }, 'Match forfeited due to turn deadline');
        if (done.winnerId !== initialState_js_1.FABLE_PLAYER_ID) {
            setImmediate(() => { void (0, notificationService_js_1.notifyUser)(done.winnerId, 'MATCH_COMPLETED', { matchId, won: 'true' }); });
        }
    }
    return done;
}
/**
 * Complete a match: ELO/XP, status, and — critically — the FINAL board state
 * and the winning turn's events.
 *
 * ⚠ `final` exists because of a 2026-08-23 PvP bug: every match-over path used
 * to call this and RETURN, skipping the "UPDATE matches SET match_state,
 * last_turn_events, turn_number" that non-terminal turns run. The winner's own
 * client showed the victory (it had the submit response in hand), but the DB
 * row stayed frozen at the state BEFORE the winning move — so the opponent's
 * poll saw no turn-number change and sat on a live-looking board forever,
 * and even a reload showed the winner's units where they stood a turn ago.
 * The final turn was also missing from turn_history, so the combat-log gap
 * filler could not reconstruct it either. Passing `final` persists all three;
 * ON CONFLICT DO NOTHING because two paths (whole-turn submit, ROD end-turn)
 * already insert their history row with per-turn-correct events before this
 * runs — overwriting those with the flattened final list would duplicate the
 * PvE Fable turns, which carry rows of their own. Only the mid-action ROD
 * kills (beginTurn/applyAction match over) lack a row and take this insert.
 * Forfeits pass nothing — there is no new state, and status/winner_id alone
 * describe what happened.
 */
async function finalizeMatch(client, match, winnerId, final) {
    if (final) {
        await client.query('UPDATE matches SET match_state = $1, last_turn_events = $2, turn_number = $3 WHERE id = $4', [JSON.stringify(final.state), JSON.stringify(final.events), final.state.turnNumber, match.id]);
        await client.query(`INSERT INTO turn_history (match_id, player_id, turn_number, actions, state_snapshot, events)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (match_id, turn_number) DO NOTHING`, [match.id, final.submittingPlayerId, match.turn_number, JSON.stringify([]), JSON.stringify(final.state), JSON.stringify(final.events)]);
    }
    // M17: no loser on a draw (winnerId null).
    const loserId = winnerId === null ? null : winnerId === match.player_one_id ? match.player_two_id : match.player_one_id;
    let eloDeltaP1 = 0;
    let eloDeltaP2 = 0;
    // ELO moves only on ranked (matchmaking) matches. PvE and friendly
    // challenge/invite matches never touch the ladder.
    if (winnerId && !match.is_pve && match.is_ranked) {
        const eloResult = await client.query('SELECT id, elo FROM users WHERE id = ANY($1)', [[match.player_one_id, match.player_two_id]]);
        const eloMap = new Map(eloResult.rows.map((r) => [r.id, r.elo]));
        const p1Elo = eloMap.get(match.player_one_id) ?? 1200;
        const p2Elo = eloMap.get(match.player_two_id) ?? 1200;
        const winnerElo = winnerId === match.player_one_id ? p1Elo : p2Elo;
        const loserElo = winnerId === match.player_one_id ? p2Elo : p1Elo;
        const eloCalc = (0, eloService_js_1.calculateElo)(winnerElo, loserElo);
        eloDeltaP1 = winnerId === match.player_one_id ? eloCalc.winnerDelta : eloCalc.loserDelta;
        eloDeltaP2 = winnerId === match.player_two_id ? eloCalc.winnerDelta : eloCalc.loserDelta;
        // M14: apply the Elo floor in SQL (the delta alone could take elo below 100).
        // M16: lock/update the two user rows in a fixed (id) order so two matches
        // between the same pair, seats swapped, cannot deadlock.
        const deltas = [[match.player_one_id, eloDeltaP1], [match.player_two_id, eloDeltaP2]];
        for (const [uid, d] of [...deltas].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
            await client.query('UPDATE users SET elo = GREATEST(100, elo + $1) WHERE id = $2', [d, uid]);
        }
        // M15: level computed from the locked row in SQL (was a stale read).
        const xp = [[winnerId, (0, eloService_js_1.calculateXpGain)(true)], [loserId, (0, eloService_js_1.calculateXpGain)(false)]];
        for (const [uid, gain] of [...xp].sort((x, y) => ((x[0] ?? '') < (y[0] ?? '') ? -1 : 1))) {
            await client.query('UPDATE users SET account_xp = account_xp + $1, account_level = FLOOR((account_xp + $1) / 200) + 1 WHERE id = $2', [gain, uid]);
        }
    }
    await client.query('UPDATE matches SET status = ' + "'completed'" + ', winner_id = $1, elo_delta_p1 = $2, elo_delta_p2 = $3, completed_at = NOW() WHERE id = $4', [winnerId, eloDeltaP1, eloDeltaP2, match.id]);
    logger_js_1.logger.info({ matchId: match.id, winnerId, isPve: match.is_pve }, 'Match completed');
    // Write analytics row — use a savepoint so a failure here doesn't abort the outer transaction
    try {
        await client.query('SAVEPOINT analytics');
        const compResult = await client.query(
        // teams.unit_ids is JSONB, not uuid[] — `= ANY(t.unit_ids)` is invalid
        // against it and Postgres rejects the whole statement with 42809
        // ("op ANY/ALL (array) requires array on right side"). The savepoint
        // below meant this only ever logged a warning, so every match since this
        // was written has silently written no analytics row. Unnest the JSON
        // array properly instead.
        `SELECT t.id AS team_id, array_agg(u.slug ORDER BY u.slug) AS slugs
       FROM (VALUES ($1::uuid), ($2::uuid)) AS v(team_id)
       JOIN teams t ON t.id = v.team_id
       JOIN LATERAL jsonb_array_elements_text(t.unit_ids) AS uid(id) ON TRUE
       JOIN unit_definitions u ON u.id = uid.id::uuid
       GROUP BY t.id`, [match.player_one_team, match.player_two_team]);
        const compMap = new Map(compResult.rows.map((r) => [r.team_id, r.slugs]));
        const p1Comp = compMap.get(match.player_one_team) ?? [];
        const p2Comp = compMap.get(match.player_two_team) ?? [];
        const winnerComp = winnerId === match.player_one_id ? p1Comp : winnerId === match.player_two_id ? p2Comp : null;
        const loserComp = winnerId === match.player_one_id ? p2Comp : winnerId === match.player_two_id ? p1Comp : null;
        const durationSeconds = match.created_at
            ? Math.round((Date.now() - new Date(match.created_at).getTime()) / 1000)
            : null;
        await client.query(`INSERT INTO match_analytics
         (match_id, winner_id, loser_id, p1_id, p2_id, p1_comp, p2_comp, winner_comp, loser_comp, turn_count, duration_seconds)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, [match.id, winnerId, loserId, match.player_one_id, match.player_two_id,
            p1Comp, p2Comp, winnerComp, loserComp, match.turn_number, durationSeconds]);
        await client.query('RELEASE SAVEPOINT analytics');
    }
    catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT analytics').catch(() => { });
        logger_js_1.logger.warn({ matchId: match.id, err }, 'Failed to write match analytics');
    }
    // Online skin earning (MODEL-9): one credit row per human player of a PvP match. Own savepoint:
    // never let it undo a finished match.
    if (!match.is_pve && match.player_one_id !== initialState_js_1.FABLE_PLAYER_ID && match.player_two_id !== initialState_js_1.FABLE_PLAYER_ID) {
        try {
            await client.query('SAVEPOINT skin_credits');
            const comp = await client.query(`SELECT t.id AS team_id, array_agg(u.slug ORDER BY u.slug) AS slugs
         FROM (VALUES ($1::uuid), ($2::uuid)) AS v(team_id)
         JOIN teams t ON t.id = v.team_id
         JOIN LATERAL jsonb_array_elements_text(t.unit_ids) AS uid(id) ON TRUE
         JOIN unit_definitions u ON u.id = uid.id::uuid
         GROUP BY t.id`, [match.player_one_team, match.player_two_team]);
            const byTeam = new Map(comp.rows.map((r) => [r.team_id, r.slugs]));
            await (0, skinEarnService_js_1.recordOnlineMatchCredits)(client, match, { p1: byTeam.get(match.player_one_team) ?? [], p2: byTeam.get(match.player_two_team) ?? [] }, winnerId, Number(final?.state.turnNumber ?? match.turn_number), final ? 'play' : 'forfeit');
            await client.query('RELEASE SAVEPOINT skin_credits');
        }
        catch (err) {
            await client.query('ROLLBACK TO SAVEPOINT skin_credits').catch(() => { });
            logger_js_1.logger.warn({ matchId: match.id, err }, 'Failed to write online skin credits');
        }
    }
    // Evaluate achievements for human players only (not Fable).
    //
    // ⚠ The .catch() is load-bearing, not defensive padding. `void promise` with
    // no rejection handler is an UNHANDLED REJECTION, which Node 20 treats as
    // fatal — it exits the process. A cosmetic bug in the achievement path
    // (leaderboard formatting a Date as a string) therefore killed the whole
    // server every time a match completed, and users saw HTTP 502 until Railway
    // restarted it. Nothing about awarding a badge should be able to do that.
    const evaluateSafely = (userId) => {
        (0, achievementService_js_1.evaluateAchievements)(userId).catch((err) => {
            logger_js_1.logger.error({ err, userId }, 'Achievement evaluation failed (non-fatal)');
            (0, sentry_js_1.captureError)(err, { msg: 'Achievement evaluation failed (non-fatal)', userId });
        });
    };
    // Audit 4: only after the caller's transaction commits (dropped on rollback).
    (0, afterCommit_js_1.onCommit)(client, () => {
        if (match.player_one_id !== initialState_js_1.FABLE_PLAYER_ID)
            evaluateSafely(match.player_one_id);
        if (match.player_two_id !== initialState_js_1.FABLE_PLAYER_ID)
            evaluateSafely(match.player_two_id);
    });
}
async function getTurnHistory(matchId, requestingUserId) {
    await getMatch(matchId, requestingUserId);
    const result = await (0, pool_js_1.query)('SELECT player_id, turn_number, actions, submitted_at FROM turn_history WHERE match_id = $1 ORDER BY turn_number ASC', [matchId]);
    return result.rows;
}
async function loadTeamUnitsWithPlacement(teamId, q = poolQuerier) {
    const teamResult = await q.query('SELECT unit_ids, placement, unit_customizations FROM teams WHERE id = $1', [teamId]);
    const team = teamResult.rows[0];
    if (!team)
        throw new TeamUnitsMissingError(teamId);
    const unitResult = await q.query('SELECT id, slug, name, max_health, armor_class, movement_range, abilities, passives, special_options, passive_options, asset_key, is_active FROM unit_definitions WHERE id = ANY($1)', [team.unit_ids]);
    const unitMap = new Map(unitResult.rows.map((r) => [r.id, r]));
    if (!team.unit_ids.every((id) => unitMap.has(id)))
        throw new TeamUnitsMissingError(teamId);
    const units = team.unit_ids.map((id) => {
        const row = unitMap.get(id);
        return { id: row.id, slug: row.slug, name: row.name, maxHealth: row.max_health, armorClass: row.armor_class, movementRange: row.movement_range, abilities: row.abilities, passives: row.passives, specialOptions: row.special_options ?? [], passiveOptions: row.passive_options ?? [], assetKey: row.asset_key, isActive: row.is_active };
    });
    return { units, placement: team.placement ?? [], customizations: team.unit_customizations ?? [] };
}
async function loadAbilityMapDirect() {
    const result = await (0, pool_js_1.query)('SELECT id, slug, name, description, targeting_type, range, area_radius, cooldown_turns, is_special, is_unblockable, exclude_allies, is_multi_hit, effects FROM ability_definitions');
    const map = new Map();
    for (const row of result.rows) {
        map.set(row.slug, { id: row.id, slug: row.slug, name: row.name, description: row.description, targetingType: row.targeting_type, range: row.range, areaRadius: row.area_radius, cooldownTurns: row.cooldown_turns, isSpecial: row.is_special, isUnblockable: row.is_unblockable, excludeAllies: row.exclude_allies, isMultiHit: row.is_multi_hit, effects: row.effects, ...(0, abilityShape_js_1.abilityShape)(row.slug) });
    }
    return map;
}
/** Matches whose Fable turn is being planned by THIS process right now. */
const fableInflight = new Map();
/**
 * B1 self-heal: a PvE match left with Fable to move (process restart or a
 * failed second transaction after the human's commit) gets Fable's turn run
 * now. Skips matches this process is already planning; applyFableTurns
 * re-locks and re-checks turn_number, so a race only discards one plan.
 */
async function healStuckFableMatch(row) {
    if (!row.is_pve || row.status !== 'active' || row.active_player_id !== initialState_js_1.FABLE_PLAYER_ID || fableInflight.has(row.id))
        return false;
    const fablePlayerId = row.active_player_id;
    const humanPlayerId = row.player_one_id === fablePlayerId ? row.player_two_id : row.player_one_id;
    logger_js_1.logger.warn({ matchId: row.id }, 'Healing PvE match stuck on Fable to move');
    const abilityMap = await (0, pool_js_1.withTransaction)((client) => loadAbilityMap(client));
    await applyFableTurns(row.id, Number(row.turn_number), row.match_state, humanPlayerId, fablePlayerId, abilityMap, row.last_turn_events ?? []);
    return true;
}
/** B1: heal every stuck PvE match (called from the deadline job). */
async function healStuckFableMatches() {
    const r = await (0, pool_js_1.query)('SELECT * FROM matches WHERE status = $1 AND is_pve = TRUE AND active_player_id = $2', ['active', initialState_js_1.FABLE_PLAYER_ID]);
    for (const row of r.rows) {
        try {
            await healStuckFableMatch(row);
        }
        catch (err) {
            logger_js_1.logger.error({ err, matchId: row.id }, 'Failed to heal stuck Fable match');
            (0, sentry_js_1.captureError)(err, { msg: 'Failed to heal stuck Fable match', matchId: row.id });
        }
    }
}
/** Pure: plan Fable's consecutive turns in memory, within FABLE_BRAIN_BUDGET_MS (M7). */
function planFableTurns(state, humanPlayerId, fablePlayerId, abilityMap) {
    const started = Date.now();
    const turns = [];
    const allEvents = [];
    let currentState = state;
    let iterations = 0;
    while (currentState.activePlayerId === fablePlayerId && iterations < 20) {
        iterations++;
        const overBudget = Date.now() - started > exports.FABLE_BRAIN_BUDGET_MS;
        if (overBudget && iterations > 1)
            logger_js_1.logger.warn({ iterations }, 'Fable brain budget spent — remaining Fable turns end immediately');
        let fableActions = [{ type: 'END_TURN' }];
        let turnResult;
        try {
            if (!overBudget)
                fableActions = fableBrain.selectActions(currentState, fablePlayerId, abilityMap);
            turnResult = (0, turnProcessor_js_1.processTurn)(currentState, fableActions, fablePlayerId, humanPlayerId, fablePlayerId, abilityMap);
        }
        catch (err) {
            if (overBudget)
                throw err;
            // B1: brain/engine failure on this turn: degrade it to a plain END_TURN.
            // (In round 1 a bare END_TURN can itself be illegal; then this rethrows
            // and the deadline-job self-heal retries.)
            logger_js_1.logger.error({ err, turnNumber: currentState.turnNumber }, 'Fable turn failed: falling back to END_TURN');
            (0, sentry_js_1.captureError)(err, { msg: 'Fable turn failed: falling back to END_TURN', turnNumber: currentState.turnNumber });
            fableActions = [{ type: 'END_TURN' }];
            turnResult = (0, turnProcessor_js_1.processTurn)(currentState, fableActions, fablePlayerId, humanPlayerId, fablePlayerId, abilityMap);
        }
        turns.push({ turnNumber: currentState.turnNumber, actions: fableActions, state: turnResult.updatedState, events: turnResult.events });
        allEvents.push(...turnResult.events);
        currentState = turnResult.updatedState;
        if (turnResult.matchOver) {
            return { state: currentState, events: allEvents, matchOver: true, winnerId: turnResult.winnerId, turns };
        }
    }
    return { state: currentState, events: allEvents, matchOver: false, winnerId: null, turns };
}
async function loadAbilityMap(client) {
    const result = await client.query('SELECT id, slug, name, description, targeting_type, range, area_radius, cooldown_turns, is_special, is_unblockable, exclude_allies, is_multi_hit, effects FROM ability_definitions');
    const map = new Map();
    for (const row of result.rows) {
        map.set(row.slug, { id: row.id, slug: row.slug, name: row.name, description: row.description, targetingType: row.targeting_type, range: row.range, areaRadius: row.area_radius, cooldownTurns: row.cooldown_turns, isSpecial: row.is_special, isUnblockable: row.is_unblockable, excludeAllies: row.exclude_allies, isMultiHit: row.is_multi_hit, effects: row.effects, ...(0, abilityShape_js_1.abilityShape)(row.slug) });
    }
    return map;
}
//# sourceMappingURL=matchService.js.map