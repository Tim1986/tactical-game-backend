/** Verify 1.0.124 S2: a legacy UTC-keyed row must not block the next Eastern day. */
import { describe, it, expect } from 'vitest';
import { upsertOne } from '../src/services/puzzleStatsService.js';
import { dailyPuzzleForDay, addDays } from '../src/puzzles/index.js';

function fakeDb(rows: Map<string, string>) {
  return async (text: string, p: unknown[] = []) => {
    const [, day, pid, prev] = p as string[];
    if (text.includes('SELECT puzzle_id FROM puzzle_daily_solves')) {
      return { rows: rows.has(day) ? [{ puzzle_id: rows.get(day)! }] : [] };
    }
    if (text.includes('INSERT INTO puzzle_daily_solves')) {
      if (!rows.has(day)) rows.set(day, pid);
    } else if (text.includes('UPDATE puzzle_daily_solves')) {
      if (rows.get(day) === prev) rows.set(day, pid);
    }
    return { rows: [] };
  };
}

describe('legacy UTC day rows', () => {
  it('an evening solver keeps both days', async () => {
    const mon = '2026-12-07', tue = addDays(mon, 1);
    const monP = dailyPuzzleForDay(mon)!.id, tueP = dailyPuzzleForDay(tue)!.id;
    expect(monP).not.toBe(tueP);
    const rows = new Map([[tue, monP]]); // 1.0.123 stored Mon 9 PM EST solve as UTC Tue
    await upsertOne(fakeDb(rows), 'u1', {
      puzzleId: tueP, attempts: 1, stars: 3, solvedOnAttempt: 1,
      solvedAt: '2026-12-08T15:00:00Z', dailyDates: [tue],
    } as any);
    expect(rows.get(tue)).toBe(tueP);
    expect(rows.get(mon)).toBe(monP);
  });
  it('a replay of the same day changes nothing', async () => {
    const mon = '2026-12-07', monP = dailyPuzzleForDay(mon)!.id;
    const rows = new Map([[mon, monP]]);
    await upsertOne(fakeDb(rows), 'u1', {
      puzzleId: monP, attempts: 1, stars: 3, solvedOnAttempt: 1,
      solvedAt: '2026-12-07T15:00:00Z', dailyDates: [mon],
    } as any);
    expect([...rows]).toEqual([[mon, monP]]);
  });
});
