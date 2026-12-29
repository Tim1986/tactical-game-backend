"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * giftHarness.ts — [E0.4] Measures what a Deep Gift is actually WORTH.
 *
 * WHY THIS EXISTS
 * The Deep Gift menu (+2 damage / +2 movement / +3 AC, DEEP_GIFTS in
 * campaigns/runtime.ts) is a CHOICE, and a choice is only real if different
 * parties want different things. A gift every party always takes, or one no
 * party ever takes, is a non-choice — the exact failure that killed the boon
 * menu in E1. This harness measures each gift's win-rate delta against a
 * giftless baseline, per representative party, so the values can be revised
 * on evidence instead of taste.
 *
 * Usage:
 *   npx tsx src/ai/giftHarness.ts --pilot            # find mid-band cells first
 *   npx tsx src/ai/giftHarness.ts --games 200        # the measurement
 *   npx tsx src/ai/giftHarness.ts --json out.json
 *
 * ⚠ THE CEILING TRAP. Every shipped encounter is tuned for L1–L5, but gifts
 * only exist at L7+. Run a gifted party against L3 content and it wins ~100%
 * of the time, where NO gift can show any value — the measurement would read
 * "all gifts are worthless" and be pure artifact. So the harness runs a PILOT
 * first and measures only in cells whose giftless baseline lands mid-band
 * (BAND_LO..BAND_HI), where a delta in either direction is actually visible.
 * Campaign 2's own content will be tuned at L7+, so re-run this against it
 * once E2 exists rather than trusting these proxy cells forever.
 */
const campaignSim_js_1 = require("./campaignSim.js");
const index_js_1 = require("../campaigns/index.js");
const runtime_js_1 = require("../campaigns/runtime.js");
const node_child_process_1 = require("node:child_process");
const fs = __importStar(require("node:fs"));
/** Cells outside this baseline range are dropped: too easy and every gift
 *  reads as worthless, too hard and every gift reads as worthless. */
const BAND_LO = 0.25;
const BAND_HI = 0.80;
const GIFTS = Object.keys(runtime_js_1.DEEP_GIFTS);
/** Every (campaign, encounter, difficulty) worth piloting. Level is forced to
 *  8 so all four party members carry a gift. */
function allCells() {
    const out = [];
    for (const [slug, camp] of Object.entries(index_js_1.CAMPAIGNS)) {
        for (const encounter of Object.keys(camp.encounters)) {
            for (const difficulty of ['hard', 'nightmare']) {
                out.push({ campaign: slug, encounter, difficulty });
            }
        }
    }
    return out;
}
const LEVEL = 8;
const NONE = ['none', 'none', 'none', 'none'];
function baselineOf(cell, party, slugs, games) {
    return (0, campaignSim_js_1.simEncounterCell)(cell.campaign, cell.encounter, cell.difficulty, party, slugs, {
        games, level: LEVEL, gifts: [...NONE],
    }).winRate;
}
const args = process.argv.slice(2);
const getArg = (f) => { const i = args.indexOf(f); return i !== -1 ? args[i + 1] : undefined; };
const pilotOnly = args.includes('--pilot');
const games = parseInt(getArg('--games') ?? '200', 10);
const pilotGames = parseInt(getArg('--pilot-games') ?? '60', 10);
if (process.platform === 'darwin') {
    try {
        (0, node_child_process_1.spawn)('caffeinate', ['-i', '-w', String(process.pid)], { detached: true, stdio: 'ignore' }).unref();
    }
    catch { /* proceed uncaffeinated */ }
}
// ── PILOT: which cells can actually show a delta? ────────────────────────────
console.log(`PILOT (${pilotGames} games/cell, L${LEVEL}, giftless) — finding cells with a visible band\n`);
const PER_CLASS = process.argv.includes('--per-class');
const perClassRows = [];
const usable = [];
for (const cell of allCells()) {
    for (const [party, slugs] of Object.entries(campaignSim_js_1.REPRESENTATIVE_PARTIES)) {
        const baseline = baselineOf(cell, party, slugs, pilotGames);
        const ok = baseline >= BAND_LO && baseline <= BAND_HI;
        if (ok)
            usable.push({ cell, party, slugs, baseline });
        console.log(`  ${cell.campaign.padEnd(13)} ${cell.encounter} ${cell.difficulty.padEnd(10)} ${party.padEnd(9)} ${(baseline * 100).toFixed(0).padStart(3)}%  ${ok ? 'USABLE' : 'ceiling/floor — dropped'}`);
    }
}
console.log(`\n${usable.length} usable (cell, party) pairs of ${allCells().length * 3}.`);
if (pilotOnly)
    process.exit(0);
if (usable.length === 0) {
    console.error('✗ No usable cells — every baseline hit a ceiling or floor. Widen BAND_LO/BAND_HI or add harder content.');
    process.exit(2);
}
// ── MEASUREMENT: each gift vs the giftless baseline, in usable cells only ────
console.log(`\nMEASURING (${games} games/cell) — ${usable.length} pairs x ${GIFTS.length + 1} conditions\n`);
const rows = [];
for (const u of usable) {
    const baseline = baselineOf(u.cell, u.party, u.slugs, games);
    const deltas = {};
    for (const g of GIFTS) {
        const wr = (0, campaignSim_js_1.simEncounterCell)(u.cell.campaign, u.cell.encounter, u.cell.difficulty, u.party, u.slugs, {
            games, level: LEVEL, gifts: [g, g, g, g],
        }).winRate;
        deltas[g] = wr - baseline;
    }
    rows.push({ cell: u.cell, party: u.party, baseline, deltas });
    // ── PER-CLASS (--per-class). Owner, twice: "these need to be balanced
    // against each other by their relative VALUE FOR EACH CLASS."
    //
    // ⚠ THE WHOLE-PARTY MEASUREMENT ABOVE CANNOT ANSWER THAT, and reading it as
    // if it could is the reason the request has gone unmet. Handing the same
    // gift to all four units measures "is Fangs good for a PARTY"; the choice a
    // player actually makes is per unit, and +1 damage means something entirely
    // different to a Rogue paying it twice through Twin Strike than to a Cleric.
    // Giving the gift to ONE unit and leaving the other three giftless isolates
    // exactly the quantity the menu is asking about.
    if (PER_CLASS) {
        for (let i = 0; i < u.slugs.length; i++) {
            const cls = u.slugs[i];
            const per = {};
            for (const g of GIFTS) {
                const gifts = u.slugs.map((_, j) => (j === i ? g : 'none'));
                per[g] = (0, campaignSim_js_1.simEncounterCell)(u.cell.campaign, u.cell.encounter, u.cell.difficulty, u.party, u.slugs, { games, level: LEVEL, gifts }).winRate - baseline;
            }
            perClassRows.push({ cls, deltas: per });
            console.log(`      └ ${cls.padEnd(10)} ${GIFTS.map((g) => `${g} ${(per[g] * 100 >= 0 ? '+' : '')}${(per[g] * 100).toFixed(1)}`).join('  ')}`);
        }
    }
    const d = GIFTS.map((g) => `${g} ${(deltas[g] * 100 >= 0 ? '+' : '')}${(deltas[g] * 100).toFixed(1)}`).join('  ');
    console.log(`  ${u.cell.campaign.padEnd(13)} ${u.cell.encounter} ${u.cell.difficulty.padEnd(10)} ${u.party.padEnd(9)} base ${(baseline * 100).toFixed(0).padStart(3)}%  ${d}`);
}
// ── VERDICT ─────────────────────────────────────────────────────────────────
// ⚠ Individual rows above are INSIDE NOISE: at 200 games a cell's win rate has
// a ~3.5pt binomial SE, so a row's delta carries ~5pt. Only the aggregated
// means below are decision-grade (~1.4pt SE over ~13 cells per party).
console.log('\n── PER-PARTY MEAN DELTA (win-rate points) ──');
console.log('   (rows above are inside noise; only these means are decision-grade)');
const byParty = {};
for (const r of rows) {
    byParty[r.party] ??= {};
    for (const g of GIFTS)
        (byParty[r.party][g] ??= []).push(r.deltas[g]);
}
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const winners = {};
for (const [party, gs] of Object.entries(byParty)) {
    const line = GIFTS.map((g) => `${g} ${(mean(gs[g]) * 100 >= 0 ? '+' : '')}${(mean(gs[g]) * 100).toFixed(1)}`).join('  ');
    const best = GIFTS.reduce((a, b) => (mean(gs[a]) >= mean(gs[b]) ? a : b));
    winners[party] = best;
    console.log(`  ${party.padEnd(9)} ${line}   → prefers ${best}`);
}
// ── The axis that actually matters: OBJECTIVE SHAPE ─────────────────────────
// Party archetype turned out NOT to be the differentiating axis (E0.4: all
// three parties rank the gifts the same way). What differentiates is whether
// the encounter asks you to REACH somewhere. Derived from the content's own
// win conditions rather than hardcoded encounter names, so it keeps working
// for campaign 2.
const POSITIONAL_KINDS = new Set(['units_at_tiles', 'ally_at_tiles']);
function encOf(cell) {
    return index_js_1.CAMPAIGNS[cell.campaign]?.encounters[cell.encounter];
}
function isPositional(cell) {
    return (encOf(cell)?.objective?.win ?? []).some((w) => POSITIONAL_KINDS.has(w.kind));
}
/**
 * Fine-grained objective SHAPE, derived from the content itself (there is no
 * `type` field in the schema — palette names are doc labels only).
 *
 * ⚠ Why this is finer than the positional/non-positional split: a binary bucket
 * lumps `escape` (movement +41) together with `escort` (movement +0.4), and the
 * average erases exactly the inversion that makes the menu a real choice. Always
 * read the per-shape table before concluding a gift is an auto-pick.
 */
function shapeOf(cell) {
    const e = encOf(cell);
    if (!e)
        return 'unknown';
    const win = e.objective?.win ?? [];
    const loss = e.objective?.loss ?? [];
    if (win.some((w) => w.kind === 'ally_at_tiles'))
        return 'escort';
    if (win.some((w) => w.kind === 'units_at_tiles' && w.simultaneous))
        return 'hold';
    if (win.some((w) => w.kind === 'units_at_tiles'))
        return 'escape';
    if (win.some((w) => w.kind === 'round_reached'))
        return 'survive';
    if (e.rooms?.length)
        return 'rooms';
    if (loss.some((l) => l.kind === 'round_reached'))
        return 'race';
    if (e.waves?.length)
        return 'siege';
    if (win.some((w) => w.kind === 'units_dead'))
        return 'boss';
    if (e.terrain?.hazards?.length)
        return 'hazard';
    return 'kill-all';
}
console.log('\n── BY OBJECTIVE SHAPE (the axis that actually differentiates) ──');
const byShape = new Map();
for (const r of rows) {
    const k = shapeOf(r.cell);
    byShape.set(k, [...(byShape.get(k) ?? []), r]);
}
const shapeBest = new Map();
for (const [shape, sub] of [...byShape].sort()) {
    const line = GIFTS.map((g) => {
        const m = mean(sub.flatMap((r) => r.deltas[g])) * 100;
        return `${g} ${m >= 0 ? '+' : ''}${m.toFixed(1)}`;
    }).join('  ');
    const best = GIFTS.reduce((a, b) => (mean(sub.flatMap((r) => r.deltas[a])) >= mean(sub.flatMap((r) => r.deltas[b])) ? a : b));
    shapeBest.set(shape, best);
    // n is small per shape — flag when a "preference" rests on too little data.
    const thin = sub.length < 4 ? '  ⚠ thin (n<4, treat as suggestive)' : '';
    console.log(`  ${shape.padEnd(9)} n=${String(sub.length).padEnd(3)} ${line}   → prefers ${best}${thin}`);
}
console.log('\n── IS IT A REAL CHOICE? ──');
// A gift is DEAD only if it never wins anywhere. Winning some encounter shapes
// and losing others is the DESIGN GOAL (owner: strong in one fight, dead weight
// in the next), not a failure.
const shapes = [...byShape];
const shapeWinners = [...shapeBest];
const distinctShape = new Set(shapeBest.values());
const distinctParty = new Set(Object.values(winners));
if (distinctShape.size > 1) {
    console.log(`  ✓ YES — different ENCOUNTER SHAPES prefer different gifts (${shapeWinners.map(([l, g]) => `${l}:${g}`).join(', ')}).`);
    console.log('    A permanent pick made against a mixed campaign is therefore a real strategic bet.');
}
else if (distinctParty.size > 1) {
    console.log(`  ✓ YES — different parties prefer different gifts (${Object.entries(winners).map(([p, g]) => `${p}:${g}`).join(', ')}).`);
}
else {
    console.log(`  ~ Not on these axes: every party AND every encounter shape prefers "${[...distinctShape][0]}".`);
    console.log('    Check per-encounter-type rows before buffing — a gift that wins one TYPE decisively is still a real choice.');
}
const overallMeans = GIFTS.map((g) => ({ g, m: mean(rows.flatMap((r) => r.deltas[g])) }));
for (const { g, m } of overallMeans) {
    const bestAnywhere = shapes.some(([, sub]) => sub.length && GIFTS.reduce((a, b) => (mean(sub.flatMap((r) => r.deltas[a])) >= mean(sub.flatMap((r) => r.deltas[b])) ? a : b)) === g);
    if (m * 100 < 1.0 && !bestAnywhere) {
        console.log(`  ⚠ "${g}" is worth ${(m * 100).toFixed(1)} pts overall and wins nowhere — a DEAD option. Buff it.`);
    }
}
const jsonPath = getArg('--json');
if (jsonPath) {
    fs.writeFileSync(jsonPath, JSON.stringify({ level: LEVEL, games, rows, winners, overallMeans }, null, 2));
    console.log(`\nJSON written: ${jsonPath}`);
}
// ── PER-CLASS VERDICT ───────────────────────────────────────────────────────
if (PER_CLASS && perClassRows.length > 0) {
    console.log('\n══ PER-CLASS GIFT VALUE (one gifted unit, three giftless) ══');
    const byClass = new Map();
    for (const r of perClassRows) {
        const acc = byClass.get(r.cls) ?? {};
        for (const g of GIFTS)
            (acc[g] ??= []).push(r.deltas[g]);
        byClass.set(r.cls, acc);
    }
    console.log('class        ' + GIFTS.map((g) => g.padEnd(9)).join('') + ' best');
    for (const [cls, acc] of [...byClass.entries()].sort()) {
        const mean = (g) => acc[g].reduce((t, v) => t + v, 0) / acc[g].length;
        const best = GIFTS.slice().sort((a, b) => mean(b) - mean(a))[0];
        console.log(`${cls.padEnd(12)} ` + GIFTS.map((g) => `${(mean(g) * 100 >= 0 ? '+' : '')}${(mean(g) * 100).toFixed(1)}`.padEnd(9)).join('') + ` ${best}`);
    }
    console.log('\n⚠ A gift no class ever wants, or one every class wants, is a non-choice.');
    console.log('  Read the SPREAD within each row: a class whose three numbers are equal');
    console.log('  has no decision to make at its Deep Gift.');
}
//# sourceMappingURL=giftHarness.js.map