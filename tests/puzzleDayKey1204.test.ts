/**
 * Audit 2026-12-04 (puzzles) #1, #5, #7: the streak day is the Eastern day the
 * daily flips on; legacy UTC keys are read compatibly; the server validates
 * days and stars; getDailyPuzzle never returns undefined.
 */
import { describe, it, expect } from 'vitest';
import {
  easternDateStr, dailyPuzzleForDay, normalizeDailyDay, addDays, isValidDayKey,
  getDailyPuzzle, PUZZLE_ROTATION,
} from '../src/puzzles/index.js';
import { validateSolveInput, starsForAttempt, computeStats } from '../src/services/puzzleStatsService.js';

describe('Eastern day key', () => {
  it('a 9 PM EST solve is that Eastern day, not the next UTC day', () => {
    const t = new Date('2026-12-08T02:00:00Z'); // Mon 2026-12-07 21:00 EST
    expect(easternDateStr(t)).toBe('2026-12-07');
    expect(getDailyPuzzle(t).id).toBe(dailyPuzzleForDay('2026-12-07')!.id);
  });
  it('handles EDT', () => {
    expect(easternDateStr(new Date('2026-07-01T03:59:00Z'))).toBe('2026-06-30');
    expect(easternDateStr(new Date('2026-07-01T04:00:00Z'))).toBe('2026-07-01');
  });
  it('getDailyPuzzle never returns undefined for an invalid date', () => {
    expect(getDailyPuzzle(new Date('not a date'))).toBeDefined();
    expect(PUZZLE_ROTATION).toContain(getDailyPuzzle(new Date(NaN)));
  });
  it('rejects impossible dates', () => {
    expect(isValidDayKey('2026-02-31')).toBe(false);
    expect(isValidDayKey('2026-02-28')).toBe(true);
  });
});

describe('legacy UTC keys stay compatible', () => {
  it('maps a UTC key credited for an evening solve back to its Eastern day', () => {
    const mon = '2026-12-07';
    const pid = dailyPuzzleForDay(mon)!.id;
    expect(normalizeDailyDay(pid, mon)).toBe(mon);               // morning solve
    expect(normalizeDailyDay(pid, addDays(mon, 1))).toBe(mon);   // 9 PM solve, stored as UTC Tue
    expect(normalizeDailyDay(pid, addDays(mon, 5))).toBeNull();  // not that puzzle's day
  });
  it('the audit case (Mon morning, Tue 9 PM legacy) is a 2-day streak, not broken', () => {
    const mon = '2026-12-07', tue = '2026-12-08';
    const recs = [mon, tue].map((d, i) => {
      const pid = dailyPuzzleForDay(d)!.id;
      const stored = i === 0 ? d : addDays(d, 1); // Tue's evening solve stored as UTC Wed
      const v = validateSolveInput({
        puzzleId: pid, attempts: 1, stars: 5, solvedOnAttempt: 1,
        solvedAt: `${d}T14:00:00.000Z`, dailyDates: [stored],
      }, new Date(`${tue}T23:00:00Z`));
      if (typeof v === 'string') throw new Error(v);
      return { puzzleId: pid, attempts: 1, stars: 5, solvedOnAttempt: 1, solvedAt: v.solvedAt!, dailyDates: v.dailyDates! };
    });
    expect(recs.map((r) => r.dailyDates)).toEqual([[mon], [tue]]);
    expect(computeStats(recs, new Date(`${tue}T23:00:00Z`)).currentStreak).toBe(2);
  });
});

describe('server validation of client records', () => {
  const now = new Date('2026-12-07T15:00:00Z');
  const today = easternDateStr(now);
  const pid = dailyPuzzleForDay(today)!.id;
  const base = { puzzleId: pid, attempts: 2, stars: 4, solvedOnAttempt: 2, solvedAt: `${today}T14:00:00.000Z` };

  it('accepts a coherent solve with its real daily day', () => {
    expect(validateSolveInput({ ...base, dailyDates: [today] }, now)).toMatchObject({ dailyDates: [today] });
  });
  it('rejects stars that do not match the attempt', () => {
    expect(typeof validateSolveInput({ ...base, stars: 5, dailyDates: [] }, now)).toBe('string');
    expect(starsForAttempt(2)).toBe(4);
  });
  it('rejects a non-date day', () => {
    expect(typeof validateSolveInput({ ...base, dailyDates: ['2026-02-31'] }, now)).toBe('string');
  });
  it('drops future days, days the puzzle was not the daily, and days on unsolved records', () => {
    const future = addDays(today, PUZZLE_ROTATION.length);
    const other = addDays(today, -3);
    expect(validateSolveInput({ ...base, dailyDates: [future, other, today] }, now)).toMatchObject({ dailyDates: [today] });
    expect(validateSolveInput({ puzzleId: pid, attempts: 1, dailyDates: [today] }, now)).toMatchObject({ dailyDates: [] });
  });
  it('drops days before the first solve', () => {
    const earlier = addDays(today, -PUZZLE_ROTATION.length);
    expect(validateSolveInput({ ...base, dailyDates: [earlier, today] }, now)).toMatchObject({ dailyDates: [today] });
  });
});
