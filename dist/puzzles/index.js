"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PUZZLE_ROTATION = exports.PUZZLES = void 0;
exports.easternDateStr = easternDateStr;
exports.isValidDayKey = isValidDayKey;
exports.dailyPuzzleForDay = dailyPuzzleForDay;
exports.addDays = addDays;
exports.normalizeDailyDay = normalizeDailyDay;
exports.getDailyPuzzle = getDailyPuzzle;
const puzzle_901_js_1 = require("./puzzles/puzzle-901.js");
const puzzle_902_js_1 = require("./puzzles/puzzle-902.js");
const puzzle_903_js_1 = require("./puzzles/puzzle-903.js");
const puzzle_904_js_1 = require("./puzzles/puzzle-904.js");
const puzzle_905_js_1 = require("./puzzles/puzzle-905.js");
const puzzle_906_js_1 = require("./puzzles/puzzle-906.js");
const puzzle_035_js_1 = require("./puzzles/puzzle-035.js");
const puzzle_908_js_1 = require("./puzzles/puzzle-908.js");
const puzzle_049_js_1 = require("./puzzles/puzzle-049.js");
const puzzle_910_js_1 = require("./puzzles/puzzle-910.js");
const puzzle_911_js_1 = require("./puzzles/puzzle-911.js");
const puzzle_024_js_1 = require("./puzzles/puzzle-024.js");
const puzzle_043_js_1 = require("./puzzles/puzzle-043.js");
const puzzle_914_js_1 = require("./puzzles/puzzle-914.js");
const puzzle_016_js_1 = require("./puzzles/puzzle-016.js");
const puzzle_021_js_1 = require("./puzzles/puzzle-021.js");
const puzzle_033_js_1 = require("./puzzles/puzzle-033.js");
const puzzle_005_js_1 = require("./puzzles/puzzle-005.js");
const puzzle_041_js_1 = require("./puzzles/puzzle-041.js");
const puzzle_047_js_1 = require("./puzzles/puzzle-047.js");
const puzzle_029_js_1 = require("./puzzles/puzzle-029.js");
const puzzle_007_js_1 = require("./puzzles/puzzle-007.js");
const puzzle_022_js_1 = require("./puzzles/puzzle-022.js");
const puzzle_019_js_1 = require("./puzzles/puzzle-019.js");
const puzzle_039_js_1 = require("./puzzles/puzzle-039.js");
const puzzle_008_js_1 = require("./puzzles/puzzle-008.js");
const puzzle_010_js_1 = require("./puzzles/puzzle-010.js");
const puzzle_012_js_1 = require("./puzzles/puzzle-012.js");
const puzzle_003_js_1 = require("./puzzles/puzzle-003.js");
const puzzle_027_js_1 = require("./puzzles/puzzle-027.js");
const puzzle_023_js_1 = require("./puzzles/puzzle-023.js");
const puzzle_040_js_1 = require("./puzzles/puzzle-040.js");
const puzzle_045_js_1 = require("./puzzles/puzzle-045.js");
const puzzle_006_js_1 = require("./puzzles/puzzle-006.js");
const puzzle_001_js_1 = require("./puzzles/puzzle-001.js");
const puzzle_017_js_1 = require("./puzzles/puzzle-017.js");
const puzzle_026_js_1 = require("./puzzles/puzzle-026.js");
const puzzle_014_js_1 = require("./puzzles/puzzle-014.js");
const puzzle_046_js_1 = require("./puzzles/puzzle-046.js");
const puzzle_020_js_1 = require("./puzzles/puzzle-020.js");
const puzzle_028_js_1 = require("./puzzles/puzzle-028.js");
const puzzle_042_js_1 = require("./puzzles/puzzle-042.js");
const puzzle_002_js_1 = require("./puzzles/puzzle-002.js");
const puzzle_013_js_1 = require("./puzzles/puzzle-013.js");
const puzzle_004_js_1 = require("./puzzles/puzzle-004.js");
const puzzle_044_js_1 = require("./puzzles/puzzle-044.js");
const puzzle_048_js_1 = require("./puzzles/puzzle-048.js");
const puzzle_025_js_1 = require("./puzzles/puzzle-025.js");
const puzzle_050_js_1 = require("./puzzles/puzzle-050.js");
const puzzle_038_js_1 = require("./puzzles/puzzle-038.js");
const puzzle_957_js_1 = require("./puzzles/puzzle-957.js");
const puzzle_036_js_1 = require("./puzzles/puzzle-036.js");
const puzzle_030_js_1 = require("./puzzles/puzzle-030.js");
const puzzle_009_js_1 = require("./puzzles/puzzle-009.js");
const puzzle_032_js_1 = require("./puzzles/puzzle-032.js");
const puzzle_962_js_1 = require("./puzzles/puzzle-962.js");
const puzzle_034_js_1 = require("./puzzles/puzzle-034.js");
const puzzle_018_js_1 = require("./puzzles/puzzle-018.js");
const puzzle_031_js_1 = require("./puzzles/puzzle-031.js");
const puzzle_011_js_1 = require("./puzzles/puzzle-011.js");
const puzzle_015_js_1 = require("./puzzles/puzzle-015.js");
const puzzle_037_js_1 = require("./puzzles/puzzle-037.js");
/** Every registered puzzle, keyed by id. */
exports.PUZZLES = {
    [puzzle_901_js_1.PUZZLE_901.id]: puzzle_901_js_1.PUZZLE_901, [puzzle_902_js_1.PUZZLE_902.id]: puzzle_902_js_1.PUZZLE_902,
    [puzzle_903_js_1.PUZZLE_903.id]: puzzle_903_js_1.PUZZLE_903, [puzzle_904_js_1.PUZZLE_904.id]: puzzle_904_js_1.PUZZLE_904,
    [puzzle_905_js_1.PUZZLE_905.id]: puzzle_905_js_1.PUZZLE_905, [puzzle_906_js_1.PUZZLE_906.id]: puzzle_906_js_1.PUZZLE_906,
    [puzzle_035_js_1.PUZZLE_035.id]: puzzle_035_js_1.PUZZLE_035, [puzzle_908_js_1.PUZZLE_908.id]: puzzle_908_js_1.PUZZLE_908,
    [puzzle_049_js_1.PUZZLE_049.id]: puzzle_049_js_1.PUZZLE_049, [puzzle_910_js_1.PUZZLE_910.id]: puzzle_910_js_1.PUZZLE_910,
    [puzzle_911_js_1.PUZZLE_911.id]: puzzle_911_js_1.PUZZLE_911, [puzzle_024_js_1.PUZZLE_024.id]: puzzle_024_js_1.PUZZLE_024,
    [puzzle_043_js_1.PUZZLE_043.id]: puzzle_043_js_1.PUZZLE_043, [puzzle_914_js_1.PUZZLE_914.id]: puzzle_914_js_1.PUZZLE_914,
    [puzzle_016_js_1.PUZZLE_016.id]: puzzle_016_js_1.PUZZLE_016, [puzzle_021_js_1.PUZZLE_021.id]: puzzle_021_js_1.PUZZLE_021,
    [puzzle_033_js_1.PUZZLE_033.id]: puzzle_033_js_1.PUZZLE_033, [puzzle_005_js_1.PUZZLE_005.id]: puzzle_005_js_1.PUZZLE_005,
    [puzzle_041_js_1.PUZZLE_041.id]: puzzle_041_js_1.PUZZLE_041, [puzzle_047_js_1.PUZZLE_047.id]: puzzle_047_js_1.PUZZLE_047,
    [puzzle_037_js_1.PUZZLE_037.id]: puzzle_037_js_1.PUZZLE_037, [puzzle_031_js_1.PUZZLE_031.id]: puzzle_031_js_1.PUZZLE_031, [puzzle_029_js_1.PUZZLE_029.id]: puzzle_029_js_1.PUZZLE_029,
    [puzzle_007_js_1.PUZZLE_007.id]: puzzle_007_js_1.PUZZLE_007, [puzzle_022_js_1.PUZZLE_022.id]: puzzle_022_js_1.PUZZLE_022,
    [puzzle_019_js_1.PUZZLE_019.id]: puzzle_019_js_1.PUZZLE_019, [puzzle_039_js_1.PUZZLE_039.id]: puzzle_039_js_1.PUZZLE_039, [puzzle_008_js_1.PUZZLE_008.id]: puzzle_008_js_1.PUZZLE_008, [puzzle_010_js_1.PUZZLE_010.id]: puzzle_010_js_1.PUZZLE_010, [puzzle_012_js_1.PUZZLE_012.id]: puzzle_012_js_1.PUZZLE_012,
    [puzzle_003_js_1.PUZZLE_003.id]: puzzle_003_js_1.PUZZLE_003, [puzzle_027_js_1.PUZZLE_027.id]: puzzle_027_js_1.PUZZLE_027,
    [puzzle_023_js_1.PUZZLE_023.id]: puzzle_023_js_1.PUZZLE_023, [puzzle_040_js_1.PUZZLE_040.id]: puzzle_040_js_1.PUZZLE_040,
    [puzzle_045_js_1.PUZZLE_045.id]: puzzle_045_js_1.PUZZLE_045, [puzzle_006_js_1.PUZZLE_006.id]: puzzle_006_js_1.PUZZLE_006,
    [puzzle_001_js_1.PUZZLE_001.id]: puzzle_001_js_1.PUZZLE_001, [puzzle_017_js_1.PUZZLE_017.id]: puzzle_017_js_1.PUZZLE_017,
    [puzzle_026_js_1.PUZZLE_026.id]: puzzle_026_js_1.PUZZLE_026, [puzzle_014_js_1.PUZZLE_014.id]: puzzle_014_js_1.PUZZLE_014, [puzzle_046_js_1.PUZZLE_046.id]: puzzle_046_js_1.PUZZLE_046, [puzzle_020_js_1.PUZZLE_020.id]: puzzle_020_js_1.PUZZLE_020, [puzzle_028_js_1.PUZZLE_028.id]: puzzle_028_js_1.PUZZLE_028, [puzzle_042_js_1.PUZZLE_042.id]: puzzle_042_js_1.PUZZLE_042, [puzzle_002_js_1.PUZZLE_002.id]: puzzle_002_js_1.PUZZLE_002, [puzzle_013_js_1.PUZZLE_013.id]: puzzle_013_js_1.PUZZLE_013, [puzzle_004_js_1.PUZZLE_004.id]: puzzle_004_js_1.PUZZLE_004, [puzzle_044_js_1.PUZZLE_044.id]: puzzle_044_js_1.PUZZLE_044, [puzzle_048_js_1.PUZZLE_048.id]: puzzle_048_js_1.PUZZLE_048, [puzzle_025_js_1.PUZZLE_025.id]: puzzle_025_js_1.PUZZLE_025, [puzzle_050_js_1.PUZZLE_050.id]: puzzle_050_js_1.PUZZLE_050, [puzzle_038_js_1.PUZZLE_038.id]: puzzle_038_js_1.PUZZLE_038, [puzzle_957_js_1.PUZZLE_957.id]: puzzle_957_js_1.PUZZLE_957, [puzzle_036_js_1.PUZZLE_036.id]: puzzle_036_js_1.PUZZLE_036, [puzzle_030_js_1.PUZZLE_030.id]: puzzle_030_js_1.PUZZLE_030, [puzzle_009_js_1.PUZZLE_009.id]: puzzle_009_js_1.PUZZLE_009, [puzzle_032_js_1.PUZZLE_032.id]: puzzle_032_js_1.PUZZLE_032, [puzzle_962_js_1.PUZZLE_962.id]: puzzle_962_js_1.PUZZLE_962, [puzzle_018_js_1.PUZZLE_018.id]: puzzle_018_js_1.PUZZLE_018, [puzzle_034_js_1.PUZZLE_034.id]: puzzle_034_js_1.PUZZLE_034, [puzzle_011_js_1.PUZZLE_011.id]: puzzle_011_js_1.PUZZLE_011, [puzzle_015_js_1.PUZZLE_015.id]: puzzle_015_js_1.PUZZLE_015,
};
/**
 * Daily rotation, in order — the featured puzzle cycles by UTC-day index.
 *
 * 50 entries, RENUMBERED 1-50 on 2026-09-01: DAY N IS PUZZLE N, so this array
 * is just PUZZLE_001..PUZZLE_050 in order and the spacing solve below is baked
 * into the numbering itself. Consequence: A NEW PUZZLE CANNOT BE APPENDED. To
 * add one, re-run the solve and renumber, or accept where its number puts it.
 * Retired-but-registered puzzles live at puzzle-9NN, where NN is their original
 * authoring number (puzzle-957 is the old #57). PZ3 is CLOSED at this count;
 * more can be added later — the format is not exhausted.
 *
 * ⚠ EVERY ID APPEARS EXACTLY ONCE. The rotation is what "before it repeats"
 * MEANS, and a puzzle re-used as a spacer does not space anything: on
 * 2026-08-31 this array held 68 entries and 49 unique ids, so 18 puzzles came
 * back around day 30 instead of day 49.
 *
 * Ordered by a constraint solve, not by hand — every spacing is CYCLIC (day 50
 * wraps to day 1), which hand-ordering kept getting wrong:
 *   · no two 3-turn puzzles adjacent   (23 of 50 are 3-turn)
 *   · same ANSWER >= 5 days apart      (grasp x6, freeze x6, arrow x4 ...)
 *   · pickers >= 4 apart               (8 pickers)
 *   · fate-queue puzzles >= 3 apart    (#14 #26 #32 #38 #48 — the disclosure
 *     banner is itself a tell)
 *   · deliberate near-clones >= 10 apart (3/21, 9/20, 15/34, 25/42, 30/46,
 *     32/48)
 *
 * TWO PUZZLES WERE CUT on 2026-09-01 (now puzzle-957 and puzzle-962). Their
 * skeleton — "the unit blocking your archer's line is your own, step it aside"
 * — cannot be built under this engine: a unit may act and THEN move in the same
 * turn, so clearing the line costs nothing, and `goalScore` measures distance in
 * Chebyshev, where a one-tile diagonal sidestep does not change the range
 * either. Both measured depth 0. Do not re-author this shape without first
 * making the sidestep cost something the goal function can see. #34, #15 and
 * #11 replaced them.
 *
 * CLOSED answers (do not author more): freeze · grasp · purify.
 * Piercing is still ALWAYS a decoy and must be an ANSWER somewhere before the
 * picker returns to the ranger. Every picker keeps the #7 rule: the DEFAULT
 * loadout is the most tempting DECOY, never the answer.
 */
exports.PUZZLE_ROTATION = [
    puzzle_001_js_1.PUZZLE_001, // tempo/heal +PICKER   → pinning the healer (1 of 3)
    puzzle_002_js_1.PUZZLE_002, // 3-TURN SAVE YOUR OWN → shoot the Cur; the archer alone is not enough
    puzzle_003_js_1.PUZZLE_003, // free-the-rooted      → purify (near-clone of #21, spaced from it)
    puzzle_004_js_1.PUZZLE_004, // 3-TURN enemy PASSIVE → shoot SMALLER; the big shot arms Vengeful
    puzzle_005_js_1.PUZZLE_005, // friendly fire        → arrow (the weaker shot)
    puzzle_006_js_1.PUZZLE_006, // 3-TURN eliminate_all → longshot the FAR one (assign the reach)
    puzzle_007_js_1.PUZZLE_007, // camouflage +PICKER   → grasp (default is a decoy)
    puzzle_008_js_1.PUZZLE_008, // tempo/heal           → freeze
    puzzle_009_js_1.PUZZLE_009, // 3-TURN ground        → walk past the free kill (clone of #20, spaced)
    puzzle_010_js_1.PUZZLE_010, // friendly fire        → bolt (the weaker shot)
    puzzle_011_js_1.PUZZLE_011, // 3-TURN UNDYING     → ignite turn one; the burn has to kill it twice
    puzzle_012_js_1.PUZZLE_012, // pull        +PICKER  → grasp (default Drain out-damages it)
    puzzle_013_js_1.PUZZLE_013, // 3-TURN ALLOCATION    → the axe is for the FAR one; swing and walk
    puzzle_014_js_1.PUZZLE_014, // FATE QUEUE           → freeze to deny the enemy a DIE
    puzzle_015_js_1.PUZZLE_015, // 3-TURN SHIELD      → the ward eats an UNBLOCKABLE too (clone of #34, spaced)
    puzzle_016_js_1.PUZZLE_016, // tempo/heal           → freeze
    puzzle_017_js_1.PUZZLE_017, // blocked path +PICKER → longshot the blocker (1 of 3)
    puzzle_018_js_1.PUZZLE_018, // 3-TURN DISPLACEMENT  → fear into the RING, then burn both
    puzzle_019_js_1.PUZZLE_019, // blocked path         → arrow (the blocker)
    puzzle_020_js_1.PUZZLE_020, // 3-TURN eliminate_all → walk PAST the free kill (the cost is ground)
    puzzle_021_js_1.PUZZLE_021, // free-the-finisher +PICKER → purify (default Heal is the big number)
    puzzle_022_js_1.PUZZLE_022, // tempo/heal           → freeze
    puzzle_023_js_1.PUZZLE_023, // 3-TURN eliminate_all → longshot (the HEALER first)
    puzzle_024_js_1.PUZZLE_024, // pull                 → grasp
    puzzle_025_js_1.PUZZLE_025, // 3-TURN ORDER TRAP    → the healer first (near-clone of #42, spaced)
    puzzle_026_js_1.PUZZLE_026, // FATE QUEUE           → strike the bystander to spend the miss
    puzzle_027_js_1.PUZZLE_027, // passive synergy +PICKER → cold_snap (default Ring of Frost is showier)
    puzzle_028_js_1.PUZZLE_028, // 3-TURN status EXPIRY → hold the shot until Weakened wears off
    puzzle_029_js_1.PUZZLE_029, // tempo/self-heal      → freeze
    puzzle_030_js_1.PUZZLE_030, // 3-TURN restraint     → leave the burning one (clone of #46, spaced)
    puzzle_031_js_1.PUZZLE_031, // blocked path         → arrow (the REACHABLE door)
    puzzle_032_js_1.PUZZLE_032, // 3-TURN FATE QUEUE    → swing to spend the miss (clone of #48, spaced)
    puzzle_033_js_1.PUZZLE_033, // overkill/knockback   → sword (the weaker attack)
    puzzle_034_js_1.PUZZLE_034, // 3-TURN SHIELD      → feed the ward the CHEAP shot; Longshot is the answer
    puzzle_035_js_1.PUZZLE_035, // pull                 → grasp
    puzzle_036_js_1.PUZZLE_036, // 3-TURN PASSIVE ON    → pin first; Opportunist wants a status
    puzzle_037_js_1.PUZZLE_037, // blocked path         → bolt (the blocker)
    puzzle_038_js_1.PUZZLE_038, // 3-TURN FATE/MULTIHIT → twin eats BOTH misses (trap #20 revived)
    puzzle_039_js_1.PUZZLE_039, // tempo/self-heal      → freeze
    puzzle_040_js_1.PUZZLE_040, // 3-TURN +PICKER       → ignore the free kill (longshot among decoys)
    puzzle_041_js_1.PUZZLE_041, // blocked path         → arrow (the blocker)
    puzzle_042_js_1.PUZZLE_042, // 3-TURN ORDER TRAP    → kill the HEALER first, not the free kill
    puzzle_043_js_1.PUZZLE_043, // pull                 → grasp
    puzzle_044_js_1.PUZZLE_044, // 3-TURN DISPLACEMENT  → fear one enemy onto the line, then pierce both
    puzzle_045_js_1.PUZZLE_045, // tempo/heal           → pinning the healer OUT OF RANGE
    puzzle_046_js_1.PUZZLE_046, // 3-TURN eliminate_all → LEAVE the burning one alone (restraint)
    puzzle_047_js_1.PUZZLE_047, // tempo/self-heal      → freeze
    puzzle_048_js_1.PUZZLE_048, // 3-TURN FATE QUEUE    → swing to SPEND the miss; the slam cannot pay
    puzzle_049_js_1.PUZZLE_049, // pull                 → grasp
    puzzle_050_js_1.PUZZLE_050, // 3-TURN BURN AS VALUE → ignite (5) beats bolt (10) because it keeps giving
];
/**
 * ROTATION SHORTENED TO THE v2-PASSING SET (owner ruling 2026-08-19): a short
 * rotation of good puzzles beats a long one padded with arithmetic. Every entry
 * above passes the v2 bar — goal-greedy fails, min win depth >= 1.
 *
 * OFF the rotation, still REGISTERED (the solver keeps scoring them and old
 * share links still resolve):
 *
 *   UNSOLVABLE — never re-add without a solver re-run:
 *     PUZZLE_905 ("Concentrate Fire", target 21 HP)
 *     PUZZLE_910 ("One Step Closer",  target 22 HP) Both were authored 2026-07-27 with the target's HP set to the
 * exact sum of available player damage; pass21 balance values shipped into
 * gameData 2026-08-05 (a4c2bed), damage numbers moved, and an exact-sum puzzle
 * dies the moment any value shifts by one.
 *   ARITHMETIC (v2 depth 0 — the goal-greedy player solves them by counting):
 *     PUZZLE_903, PUZZLE_904, PUZZLE_906, PUZZLE_908, PUZZLE_911, PUZZLE_914
 *   MUDDY special-combo shapes:
 *     PUZZLE_901, PUZZLE_902
 *
 * PZ3 replaces the arithmetic six; as each replacement passes the bar it joins
 * the array above. See GAMEPLAN PZ3/PZ-BROKEN and PUZZLES_AND_INVITES.md.
 *
 * Standing rule this established: re-run `npx tsx src/ai/puzzleSolver.ts`
 * after ANY gameData balance change.
 */
const MS_PER_DAY = 86_400_000;
/** US-Eastern offset from UTC in hours at instant `ms` without ICU: EDT (-4)
 *  from 2 AM local on the second Sunday of March to 2 AM local on the first
 *  Sunday of November, else EST (-5). Only used when Intl is unavailable. */
function easternOffsetHoursFallback(ms) {
    const y = new Date(ms).getUTCFullYear();
    const nthSunday = (month, n) => {
        const first = new Date(Date.UTC(y, month, 1)).getUTCDay();
        return 1 + ((7 - first) % 7) + 7 * (n - 1);
    };
    const dstStart = Date.UTC(y, 2, nthSunday(2, 2), 7); // 2 AM EST = 07:00Z
    const dstEnd = Date.UTC(y, 10, nthSunday(10, 1), 6); // 2 AM EDT = 06:00Z
    return ms >= dstStart && ms < dstEnd ? -4 : -5;
}
/**
 * The US-Eastern calendar day of `date` as 'YYYY-MM-DD'. This is the ONE day
 * key for puzzles: the daily flips on it, and streak credit is keyed by it
 * (client and server), so a 9 PM solve credits the day whose puzzle it was.
 */
function easternDateStr(date = new Date()) {
    const ms = date.getTime();
    if (Number.isNaN(ms))
        throw new RangeError('easternDateStr: invalid date');
    try {
        const s = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
        }).format(date);
        if (/^\d{4}-\d{2}-\d{2}$/.test(s))
            return s;
    }
    catch { /* no ICU — fall through */ }
    return new Date(ms + easternOffsetHoursFallback(ms) * 3600 * 1000).toISOString().slice(0, 10);
}
/** True for a real calendar date 'YYYY-MM-DD' (rejects 2026-02-31). */
function isValidDayKey(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day))
        return false;
    const ms = Date.parse(day + 'T00:00:00Z');
    return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}
/** The featured puzzle for an Eastern day key 'YYYY-MM-DD'. */
function dailyPuzzleForDay(day) {
    if (!isValidDayKey(day))
        return undefined;
    const dayIndex = Math.floor(Date.parse(day + 'T00:00:00Z') / MS_PER_DAY);
    const n = exports.PUZZLE_ROTATION.length;
    return exports.PUZZLE_ROTATION[((dayIndex % n) + n) % n];
}
/** Shift a day key by whole days. */
function addDays(day, delta) {
    return new Date(Date.parse(day + 'T00:00:00Z') + delta * MS_PER_DAY).toISOString().slice(0, 10);
}
/**
 * Map a stored streak day for `puzzleId` onto the Eastern day key, or null if
 * it cannot be a real daily solve of that puzzle.
 *
 * COMPATIBILITY (audit 2026-12-04 #1): clients before this fix credited the
 * UTC date, which is the Eastern date or the day after it (an evening solve).
 * Exactly one of {day, day-1} has `puzzleId` as its daily (rotation > 1), so
 * a legacy UTC key is recovered losslessly and an Eastern key is unchanged.
 */
function normalizeDailyDay(puzzleId, day) {
    if (!isValidDayKey(day))
        return null;
    if (dailyPuzzleForDay(day)?.id === puzzleId)
        return day;
    const prev = addDays(day, -1);
    if (dailyPuzzleForDay(prev)?.id === puzzleId)
        return prev;
    return null;
}
/**
 * The puzzle featured on a given US-Eastern calendar day. Deterministic
 * worldwide: the index is the day number in America/New_York modulo the
 * rotation length, so every player sees the same puzzle for the same Eastern
 * date and the daily flips at midnight Eastern (owner ruling 2026-09-12 —
 * the previous UTC keying flipped the puzzle at 5 PM Pacific).
 * An invalid date falls back to now rather than returning undefined.
 */
function getDailyPuzzle(date = new Date()) {
    const safe = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    return dailyPuzzleForDay(easternDateStr(safe)) ?? exports.PUZZLE_ROTATION[0];
}
//# sourceMappingURL=index.js.map