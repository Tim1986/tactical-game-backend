"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.puzzleRouter = void 0;
/**
 * puzzles.ts — Puzzle scores and stats.
 *
 * Deliberately NOT behind `requireAppVersion`: puzzle progress is a personal
 * record, and an outdated client should still be able to save and read its
 * stats rather than silently lose a streak while the player waits to update.
 */
const express_1 = require("express");
const zod_1 = require("zod");
const auth_js_1 = require("../middleware/auth.js");
const response_js_1 = require("../utils/response.js");
const puzzleStatsService_js_1 = require("../services/puzzleStatsService.js");
exports.puzzleRouter = (0, express_1.Router)();
exports.puzzleRouter.use(auth_js_1.requireAuth);
const SolveSchema = zod_1.z.object({
    puzzleId: zod_1.z.string().min(1).max(64),
    attempts: zod_1.z.number().int().min(0).max(100000),
    stars: zod_1.z.number().int().min(1).max(5).nullish(),
    solvedOnAttempt: zod_1.z.number().int().min(1).max(100000).nullish(),
    solvedAt: zod_1.z.string().datetime().nullish(),
    // A SET of days (migration 0024): the rotation repeats, so one puzzle can be
    // the featured daily many times. `dailyDate` is the pre-1.0.88 client's
    // single-day field, still accepted so an un-updated app keeps its streak.
    // 400 days is over a year of one puzzle's daily repeats (every 50 days).
    dailyDates: zod_1.z.array(zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(400).nullish(),
    dailyDate: zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
}).transform(({ dailyDate, ...rest }) => ({
    ...rest,
    dailyDates: [...new Set([...(rest.dailyDates ?? []), ...(dailyDate ? [dailyDate] : [])])],
}));
// Bounded so a corrupted or malicious client cannot push an unbounded batch.
// The rotation is 50 puzzles (plus a few retired share-link ids); 500 leaves room.
const SyncSchema = zod_1.z.object({ solves: zod_1.z.array(SolveSchema).max(500) });
// GET /puzzles/me — this player's per-puzzle records plus derived stats.
exports.puzzleRouter.get('/me', async (req, res) => {
    try {
        const solves = await (0, puzzleStatsService_js_1.getPuzzleSolves)(req.user.id);
        const stats = await (0, puzzleStatsService_js_1.getPuzzleStats)(req.user.id);
        (0, response_js_1.sendSuccess)(res, { solves, stats });
    }
    catch (err) {
        console.error('[puzzles/me]', err);
        (0, response_js_1.sendError)(res, 500, 'INTERNAL_ERROR', 'Could not load puzzle stats');
    }
});
// POST /puzzles/sync — push local records, get the merged truth back.
// Idempotent (see THE MERGE RULE in puzzleStatsService), so the client may
// retry freely after a dropped connection.
exports.puzzleRouter.post('/sync', async (req, res) => {
    const parsed = SyncSchema.safeParse(req.body);
    if (!parsed.success) {
        (0, response_js_1.sendError)(res, 400, 'VALIDATION_ERROR', 'Invalid puzzle sync payload');
        return;
    }
    // Audit 2026-12-04 #5: never trust the client's days or stars. A record that
    // fails the checks is skipped (not the whole batch, so one odd row cannot
    // stall a player's sync forever); days are cut to real Eastern dailies.
    const clean = [];
    for (const rec of parsed.data.solves) {
        const v = (0, puzzleStatsService_js_1.validateSolveInput)(rec);
        if (typeof v === 'string')
            continue;
        clean.push(v);
    }
    try {
        const { solves, stats } = await (0, puzzleStatsService_js_1.syncPuzzleSolves)(req.user.id, clean);
        (0, response_js_1.sendSuccess)(res, { solves, stats });
    }
    catch (err) {
        console.error('[puzzles/sync]', err);
        (0, response_js_1.sendError)(res, 500, 'INTERNAL_ERROR', 'Puzzle sync failed');
    }
});
//# sourceMappingURL=puzzles.js.map