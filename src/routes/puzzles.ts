/**
 * puzzles.ts — Puzzle scores and stats.
 *
 * Deliberately NOT behind `requireAppVersion`: puzzle progress is a personal
 * record, and an outdated client should still be able to save and read its
 * stats rather than silently lose a streak while the player waits to update.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { sendSuccess, sendError } from '../utils/response.js';
import {
  getPuzzleSolves, getPuzzleStats, syncPuzzleSolves, validateSolveInput,
  type PuzzleSolveInput,
} from '../services/puzzleStatsService.js';

export const puzzleRouter = Router();

puzzleRouter.use(requireAuth);

const SolveSchema = z.object({
  puzzleId: z.string().min(1).max(64),
  attempts: z.number().int().min(0).max(100000),
  stars: z.number().int().min(1).max(5).nullish(),
  solvedOnAttempt: z.number().int().min(1).max(100000).nullish(),
  solvedAt: z.string().datetime().nullish(),
  // A SET of days (migration 0024): the rotation repeats, so one puzzle can be
  // the featured daily many times. `dailyDate` is the pre-1.0.88 client's
  // single-day field, still accepted so an un-updated app keeps its streak.
  // 400 days is over a year of one puzzle's daily repeats (every 50 days).
  dailyDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(400).nullish(),
  dailyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
}).transform(({ dailyDate, ...rest }) => ({
  ...rest,
  dailyDates: [...new Set([...(rest.dailyDates ?? []), ...(dailyDate ? [dailyDate] : [])])],
}));

// Bounded so a corrupted or malicious client cannot push an unbounded batch.
// The rotation is 50 puzzles (plus a few retired share-link ids); 500 leaves room.
const SyncSchema = z.object({ solves: z.array(SolveSchema).max(500) });

// GET /puzzles/me — this player's per-puzzle records plus derived stats.
puzzleRouter.get('/me', async (req: Request, res: Response): Promise<void> => {
  try {
    const solves = await getPuzzleSolves(req.user!.id);
    const stats = await getPuzzleStats(req.user!.id);
    sendSuccess(res, { solves, stats });
  } catch (err) {
    console.error('[puzzles/me]', err);
    sendError(res, 500, 'INTERNAL_ERROR', 'Could not load puzzle stats');
  }
});

// POST /puzzles/sync — push local records, get the merged truth back.
// Idempotent (see THE MERGE RULE in puzzleStatsService), so the client may
// retry freely after a dropped connection.
puzzleRouter.post('/sync', async (req: Request, res: Response): Promise<void> => {
  const parsed = SyncSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', 'Invalid puzzle sync payload');
    return;
  }
  // Audit 2026-12-04 #5: never trust the client's days or stars. A record that
  // fails the checks is skipped (not the whole batch, so one odd row cannot
  // stall a player's sync forever); days are cut to real Eastern dailies.
  const clean: PuzzleSolveInput[] = [];
  for (const rec of parsed.data.solves) {
    const v = validateSolveInput(rec);
    if (typeof v === 'string') continue;
    clean.push(v);
  }
  try {
    const { solves, stats } = await syncPuzzleSolves(req.user!.id, clean);
    sendSuccess(res, { solves, stats });
  } catch (err) {
    console.error('[puzzles/sync]', err);
    sendError(res, 500, 'INTERNAL_ERROR', 'Puzzle sync failed');
  }
});
