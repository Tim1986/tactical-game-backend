import { Router, Request, Response } from 'express';
import { z } from 'zod';
import * as matchService from '../services/matchService.js';
import { requireAuth } from '../middleware/auth.js';
import { sendSuccess, sendError, Errors } from '../utils/response.js';
import { FABLE_RANDOM_TEAM_ID } from '../config/fableTeams.js';

export const matchRouter = Router();
matchRouter.use(requireAuth);

import { SubmitTurnSchema, SubmitRodActionSchema, SubmitRodEndTurnSchema } from './turnActionSchema.js';
import { guardUuidParams } from '../middleware/uuidParams.js';
guardUuidParams(matchRouter, 'id'); // AUD-A29: bad ids answer 400, not a pg 500

// M11: a non-UUID :id used to reach Postgres (22P02) and surface as a 500 +
// Sentry event. Every :id route answers 404 instead.
const MatchIdSchema = z.string().uuid();
matchRouter.param('id', (_req: Request, res: Response, next, id: string) => {
  if (!MatchIdSchema.safeParse(id).success) { Errors.notFound(res, 'Match'); return; }
  next();
});

const ROD_ONLINE_ENABLED = process.env.ROD_ONLINE_ENABLED === 'true';

matchRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  const matches = await matchService.getUserMatches(req.user!.id);
  const summary = matches.map((m) => ({ id: m.id, playerOneId: m.player_one_id, playerTwoId: m.player_two_id, playerOneUsername: m.player_one_username, playerTwoUsername: m.player_two_username, status: m.status, activePlayerId: m.active_player_id, turnNumber: m.turn_number, turnDeadline: m.turn_deadline, winnerId: m.winner_id, eloDeltaP1: m.elo_delta_p1, eloDeltaP2: m.elo_delta_p2, createdAt: m.created_at, updatedAt: m.updated_at, completedAt: m.completed_at, isPve: m.is_pve, isMyTurn: m.active_player_id === req.user!.id && m.status === 'active' }));
  // allActive: every active match is listed (AUDIT RC124 #5) — the client may prune logs of the rest.
  sendSuccess(res, { matches: summary, allActive: true });
});

matchRouter.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const { match, playerOneUsername, playerTwoUsername } = await matchService.getMatchWithPlayers(req.params.id, req.user!.id);
    sendSuccess(res, { id: match.id, playerOneId: match.player_one_id, playerTwoId: match.player_two_id, playerOneUsername, playerTwoUsername, status: match.status, activePlayerId: match.active_player_id, turnNumber: match.turn_number, turnDeadline: match.turn_deadline, winnerId: match.winner_id, matchState: match.match_state, lastTurnEvents: match.last_turn_events ?? [], eloDeltaP1: match.elo_delta_p1, eloDeltaP2: match.elo_delta_p2, createdAt: match.created_at, completedAt: match.completed_at, isMyTurn: match.active_player_id === req.user!.id && match.status === 'active', isPve: match.is_pve ?? false });
  } catch (err) {
    if (err instanceof matchService.MatchNotFoundError) { Errors.notFound(res, 'Match'); return; }
    if (err instanceof matchService.MatchAccessError) { Errors.forbidden(res); return; }
    throw err;
  }
});

matchRouter.post('/:id/turn', async (req: Request, res: Response): Promise<void> => {
  const parsed = SubmitTurnSchema.safeParse(req.body);
  if (!parsed.success) { Errors.validation(res, 'Invalid turn data', parsed.error.flatten()); return; }
  try {
    const { result, match } = await matchService.submitTurn(req.params.id, req.user!.id, parsed.data.actions);
    sendSuccess(res, { events: result.events, matchOver: result.matchOver, winnerId: result.winnerId, updatedState: result.updatedState, match: { id: match.id, status: match.status, activePlayerId: match.active_player_id, turnNumber: match.turn_number, turnDeadline: match.turn_deadline, winnerId: match.winner_id, isPve: match.is_pve ?? false } });
  } catch (err) {
    if (err instanceof matchService.MatchNotFoundError) { Errors.notFound(res, 'Match'); return; }
    if (err instanceof matchService.MatchAccessError) { Errors.forbidden(res); return; }
    if (err instanceof matchService.MatchNotActiveError) { Errors.conflict(res, 'This match is no longer active'); return; }
    if (err instanceof matchService.TurnValidationError) { Errors.validation(res, err.message); return; }
    throw err;
  }
});

matchRouter.post('/:id/action', async (req: Request, res: Response): Promise<void> => {
  if (!ROD_ONLINE_ENABLED) { sendError(res, 501, 'NOT_IMPLEMENTED', 'Roll-on-demand is not enabled'); return; }
  const parsed = SubmitRodActionSchema.safeParse(req.body);
  if (!parsed.success) { Errors.validation(res, 'Invalid action data', parsed.error.flatten()); return; }
  try {
    const r = await matchService.submitRodAction(req.params.id, req.user!.id, parsed.data.action, parsed.data.seq, parsed.data.turnNumber);
    sendSuccess(res, r);
  } catch (err) {
    if (err instanceof matchService.MatchNotFoundError) { Errors.notFound(res, 'Match'); return; }
    if (err instanceof matchService.MatchAccessError) { Errors.forbidden(res); return; }
    if (err instanceof matchService.MatchNotActiveError) { Errors.conflict(res, 'This match is no longer active'); return; }
    if (err instanceof matchService.NotYourTurnError) { Errors.forbidden(res); return; }
    if (err instanceof matchService.SeqMismatchError) { Errors.conflict(res, err.message); return; }
    if (err instanceof matchService.ActionConflictError) { Errors.conflict(res, err.message); return; }
    if (err instanceof matchService.TurnValidationError) { Errors.validation(res, err.message); return; }
    throw err;
  }
});

matchRouter.post('/:id/end-turn', async (req: Request, res: Response): Promise<void> => {
  if (!ROD_ONLINE_ENABLED) { sendError(res, 501, 'NOT_IMPLEMENTED', 'Roll-on-demand is not enabled'); return; }
  const parsedEnd = SubmitRodEndTurnSchema.safeParse(req.body ?? {});
  if (!parsedEnd.success) { Errors.validation(res, 'Invalid end-turn data', parsedEnd.error.flatten()); return; }
  try {
    const r = await matchService.submitRodEndTurn(req.params.id, req.user!.id, parsedEnd.data.turnNumber);
    sendSuccess(res, { replayed: r.replayed ?? false, events: r.events, matchOver: r.matchOver, winnerId: r.winnerId, updatedState: r.updatedState, match: { id: r.match.id, status: r.match.status, activePlayerId: r.match.active_player_id, turnNumber: r.match.turn_number, turnDeadline: r.match.turn_deadline, winnerId: r.match.winner_id, isPve: r.match.is_pve ?? false } });
  } catch (err) {
    if (err instanceof matchService.MatchNotFoundError) { Errors.notFound(res, 'Match'); return; }
    if (err instanceof matchService.MatchAccessError) { Errors.forbidden(res); return; }
    if (err instanceof matchService.MatchNotActiveError) { Errors.conflict(res, 'This match is no longer active'); return; }
    if (err instanceof matchService.NotYourTurnError) { Errors.forbidden(res); return; }
    if (err instanceof matchService.ActionConflictError) { Errors.conflict(res, err.message); return; }
    if (err instanceof matchService.TurnValidationError) { Errors.validation(res, err.message); return; }
    throw err;
  }
});

// GET /matches/:id/events?sinceTurn=N — per-turn events for every turn after
// N, for combat-log gap filling. A client whose persisted log ends at turn N
// calls this on return and reconstructs everything it missed. Turns predating
// migration 0025 come back with events: [] — header-only rendering is honest.
matchRouter.get('/:id/events', async (req: Request, res: Response): Promise<void> => {
  const sinceTurn = Number.parseInt(String(req.query.sinceTurn ?? '0'), 10);
  if (!Number.isFinite(sinceTurn) || sinceTurn < 0) { Errors.validation(res, 'sinceTurn must be a non-negative integer'); return; }
  try {
    const turns = await matchService.getTurnEventsSince(req.params.id, req.user!.id, sinceTurn);
    sendSuccess(res, { turns });
  } catch (err) {
    if (err instanceof matchService.MatchNotFoundError) { Errors.notFound(res, 'Match'); return; }
    if (err instanceof matchService.MatchAccessError) { Errors.forbidden(res); return; }
    throw err;
  }
});

matchRouter.get('/:id/history', async (req: Request, res: Response): Promise<void> => {
  try {
    const history = await matchService.getTurnHistory(req.params.id, req.user!.id);
    sendSuccess(res, { history });
  } catch (err) {
    if (err instanceof matchService.MatchNotFoundError) { Errors.notFound(res, 'Match'); return; }
    if (err instanceof matchService.MatchAccessError) { Errors.forbidden(res); return; }
    throw err;
  }
});

const CreatePveMatchSchema = z.object({
  myTeamId: z.string().uuid(),
  // Either one of the player's own teams (a UUID) or one of Fable's rosters.
  // Fable roster ids are UUIDs too, so the union only widens this to admit the
  // non-UUID 'fable-random' sentinel; matchService resolves it.
  fableTeamId: z.union([z.string().uuid(), z.literal(FABLE_RANDOM_TEAM_ID)]),
  difficulty: z.enum(['easy', 'medium', 'hard', 'nightmare']).optional(),
});

matchRouter.post('/pve', async (req: Request, res: Response): Promise<void> => {
  const parsed = CreatePveMatchSchema.safeParse(req.body);
  if (!parsed.success) { Errors.validation(res, parsed.error.message); return; }
  const { myTeamId, fableTeamId, difficulty } = parsed.data;
  try {
    const { matchId, state } = await matchService.createPveMatch(req.user!.id, myTeamId, fableTeamId, difficulty ?? 'hard');
    sendSuccess(res, { matchId, state });
  } catch (err) {
    // M8: unknown / foreign / inactive team → 404, not a 500.
    if (err instanceof matchService.MatchTeamNotFoundError) { Errors.notFound(res, 'Team'); return; }
    if (err instanceof matchService.PveLimitError) { sendError(res, 429, 'PVE_LIMIT', err.message); return; }
    throw err;
  }
});

matchRouter.post('/:id/forfeit', async (req: Request, res: Response): Promise<void> => {
  try {
    await matchService.forfeitMatch(req.params.id, req.user!.id);
    sendSuccess(res, { message: 'Match forfeited' });
  } catch (err) {
    if (err instanceof matchService.MatchNotFoundError) { Errors.notFound(res, 'Match'); return; }
    if (err instanceof matchService.MatchAccessError) { Errors.forbidden(res); return; }
    if (err instanceof matchService.MatchNotActiveError) { Errors.conflict(res, 'This match is no longer active'); return; }
    throw err;
  }
});
