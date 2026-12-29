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
 * objectiveHarness.ts — before/after regression harness for BRAIN changes.
 *
 * WHY. The brain plays kill-everything well and objectives badly, and the gap
 * is large enough to invert difficulty ordering: the owner found unlitbeacon
 * e2 (a fight) HARDER than e3 (an objective) while the sim scored them 100%
 * and 70% (2026-08-31). Fixing that means editing the most load-bearing file
 * in the project, so nothing gets edited until "did it get better" is a
 * NUMBER rather than a vibe.
 *
 * Two panels, and the control panel is the point:
 *   OBJECTIVE cells — the ones we are trying to improve.
 *   FIGHT cells     — the control. A brain change that lifts objectives while
 *                     quietly wrecking ordinary combat is a REGRESSION, and
 *                     without this panel it would look like a win.
 *
 * Reports win rate AND margin (party HP at win), because win rate saturates —
 * a cell can go 100% -> 100% while the fight underneath changes completely.
 *
 * Usage:
 *   npx tsx src/ai/objectiveHarness.ts <campaign> [--games 100] [--json out.json]
 *   npx tsx src/ai/objectiveHarness.ts --diff before.json after.json
 */
const campaignSim_js_1 = require("./campaignSim.js");
const index_js_1 = require("../campaigns/index.js");
const fs = __importStar(require("node:fs"));
const FIGHT_WINS = new Set(['all_enemies_dead', 'units_dead']);
const DIFFS = ['medium', 'nightmare'];
/** FIGHT vs OBJECTIVE, read off the encounter's own win conditions. Absent
 *  objective = plain kill-them-all, the arena default. */
function kindOf(campaign, encId) {
    const win = campaign.encounters[encId]?.objective?.win;
    if (!win || win.length === 0)
        return 'FIGHT';
    return win.every((w) => FIGHT_WINS.has(w.kind)) ? 'FIGHT' : 'OBJ';
}
const args = process.argv.slice(2);
if (args[0] === '--diff') {
    const a = JSON.parse(fs.readFileSync(args[1], 'utf8'));
    const b = JSON.parse(fs.readFileSync(args[2], 'utf8'));
    const keyOf = (r) => `${r.encounter}|${r.difficulty}|${r.party}`;
    const before = new Map(a.rows.map((r) => [keyOf(r), r]));
    console.log(`\n${args[1]}  ->  ${args[2]}\n`);
    console.log('%s', 'enc  kind  difficulty  party      win%    Δwin   margin%  Δmargin');
    const agg = {
        FIGHT: { n: 0, dw: 0, dm: 0 }, OBJ: { n: 0, dw: 0, dm: 0 },
    };
    for (const r of b.rows) {
        const p = before.get(keyOf(r));
        if (!p)
            continue;
        const dw = (r.winRate - p.winRate) * 100;
        const dm = ((r.marginHpPct ?? 0) - (p.marginHpPct ?? 0)) * 100;
        agg[r.kind].n++;
        agg[r.kind].dw += dw;
        agg[r.kind].dm += dm;
        const mark = Math.abs(dw) >= 5 ? (dw > 0 ? ' ↑' : ' ↓') : '  ';
        console.log(`${r.encounter.padEnd(4)} ${r.kind.padEnd(5)} ${r.difficulty.padEnd(11)} ${r.party.padEnd(9)}` +
            `${(r.winRate * 100).toFixed(0).padStart(4)}%  ${dw >= 0 ? '+' : ''}${dw.toFixed(0).padStart(4)}${mark}` +
            `   ${((r.marginHpPct ?? 0) * 100).toFixed(0).padStart(4)}%   ${dm >= 0 ? '+' : ''}${dm.toFixed(0).padStart(4)}`);
    }
    console.log('\n─── mean change ───');
    for (const k of ['OBJ', 'FIGHT']) {
        const g = agg[k];
        if (!g.n)
            continue;
        console.log(`  ${k.padEnd(5)} n=${String(g.n).padStart(3)}   win ${g.dw / g.n >= 0 ? '+' : ''}${(g.dw / g.n).toFixed(1)}pts   margin ${g.dm / g.n >= 0 ? '+' : ''}${(g.dm / g.n).toFixed(1)}pts`);
    }
    console.log('\n⚠ OBJ should rise. FIGHT is the CONTROL — a big move there is a regression,\n  not a bonus, and must be explained before the change ships.');
    process.exit(0);
}
const slug = args[0];
if (!slug || !index_js_1.CAMPAIGNS[slug]) {
    console.error('Usage: npx tsx src/ai/objectiveHarness.ts <campaign> [--games N] [--json out]');
    process.exit(1);
}
const campaign = index_js_1.CAMPAIGNS[slug];
const get = (f, d) => { const i = args.indexOf(f); return i !== -1 ? args[i + 1] : d; };
const GAMES = parseInt(get('--games', '100'), 10);
const out = get('--json', `balance_runs/objharness_${slug}.json`);
const rows = [];
console.log(`objectiveHarness ${slug} — ${GAMES} games/cell — OBJ panel + FIGHT control\n`);
console.log('enc  kind  difficulty  party      win%   margin%  turns');
for (const encId of Object.keys(campaign.encounters)) {
    const kind = kindOf(campaign, encId);
    for (const diff of DIFFS) {
        for (const [pname, pslugs] of Object.entries(campaignSim_js_1.REPRESENTATIVE_PARTIES)) {
            const r = (0, campaignSim_js_1.simEncounterCell)(slug, encId, diff, pname, pslugs, { games: GAMES });
            rows.push({ encounter: encId, kind, difficulty: diff, party: pname,
                winRate: r.winRate, marginHpPct: r.marginHpPct, winTurns: r.winTurns });
            console.log(`${encId.padEnd(4)} ${kind.padEnd(5)} ${diff.padEnd(11)} ${pname.padEnd(9)}` +
                `${(r.winRate * 100).toFixed(0).padStart(4)}%   ${((r.marginHpPct ?? 0) * 100).toFixed(0).padStart(4)}%   ${(r.winTurns ?? 0).toFixed(0).padStart(3)}`);
        }
    }
}
const objRows = rows.filter((r) => r.kind === 'OBJ');
const fightRows = rows.filter((r) => r.kind === 'FIGHT');
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
console.log(`\nOBJ   mean win ${(mean(objRows.map((r) => r.winRate)) * 100).toFixed(1)}%   mean margin ${(mean(objRows.map((r) => r.marginHpPct ?? 0)) * 100).toFixed(1)}%   (n=${objRows.length})`);
console.log(`FIGHT mean win ${(mean(fightRows.map((r) => r.winRate)) * 100).toFixed(1)}%   mean margin ${(mean(fightRows.map((r) => r.marginHpPct ?? 0)) * 100).toFixed(1)}%   (n=${fightRows.length})`);
fs.writeFileSync(out, JSON.stringify({ campaign: slug, games: GAMES, when: new Date().toISOString(), rows }, null, 1));
console.log(`\nwrote ${out}`);
//# sourceMappingURL=objectiveHarness.js.map