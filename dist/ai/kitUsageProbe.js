"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * kitUsageProbe.ts — does the brain actually CAST a campaign's enemy kits?
 *
 * A special the brain never uses is dead content: it shows on the intro
 * card, costs the designer a balance pass, and changes nothing on the board.
 * campaignSim reports outcomes, not casts, so this mirrors its setup and
 * tallies every enemy USE_ABILITY by slug across G games per encounter.
 *
 *   npx tsx src/ai/kitUsageProbe.ts <campaign> [--difficulty medium] [--games 20] [--encounter eN]
 */
const index_js_1 = require("../campaigns/index.js");
const runtime_js_1 = require("../campaigns/runtime.js");
const campaignSim_js_1 = require("./campaignSim.js");
const simPlacement_js_1 = require("./simPlacement.js");
const defaultData_js_1 = require("./defaultData.js");
const abilityOverrides_js_1 = require("../game/abilityOverrides.js");
const aiBrain_js_1 = require("./aiBrain.js");
const turnProcessor_js_1 = require("../game/turnProcessor.js");
const HUMAN = 'p1', ENEMY = 'p2';
const getArg = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
const slug = process.argv[2];
const campaign = index_js_1.CAMPAIGNS[slug];
if (!campaign) {
    console.error('usage: kitUsageProbe <campaign> [--difficulty d] [--games N] [--encounter eN]');
    process.exit(1);
}
const difficulty = (getArg('--difficulty') ?? 'medium');
const games = parseInt(getArg('--games') ?? '20', 10);
const encs = getArg('--encounter') ? [getArg('--encounter')] : Object.keys(campaign.encounters);
const TURN_CAP = 400;
console.log(`${campaign.title} — enemy kit usage @ ${difficulty}, ${games} games x ${Object.keys(campaignSim_js_1.REPRESENTATIVE_PARTIES).length} parties per encounter\n`);
for (const encId of encs) {
    const enc = campaign.encounters[encId];
    const level = enc.level;
    const casts = {};
    const present = {}; // enemy-name → instances seen
    let turnsTotal = 0, gamesRun = 0;
    let map = (0, defaultData_js_1.buildAbilityMap)();
    for (const [, partySlugs] of Object.entries(campaignSim_js_1.REPRESENTATIVE_PARTIES)) {
        const choices = (0, campaignSim_js_1.choicesForLevel)(partySlugs, level);
        const placement = (0, simPlacement_js_1.frontlineOrder)(partySlugs, enc.playerPlacement, enc.enemyPlacement ?? enc.rooms?.[0]?.enemyPlacement ?? []);
        const probe = (0, runtime_js_1.buildEncounterState)(campaign, encId, partySlugs, choices, level, difficulty, HUMAN, ENEMY, undefined, undefined, undefined, placement);
        map = (0, abilityOverrides_js_1.applyCampaignAbilityTuning)((0, abilityOverrides_js_1.applyCooldownOverrides)((0, abilityOverrides_js_1.applyCampaignAbilities)((0, defaultData_js_1.buildAbilityMap)(), probe.campaignAbilities), probe.cooldownOverrides), level);
        const b1 = new aiBrain_js_1.OptimalBrain(), b2 = new aiBrain_js_1.OptimalBrain();
        for (let g = 0; g < games; g++) {
            let state = (0, runtime_js_1.buildEncounterState)(campaign, encId, partySlugs, choices, level, difficulty, HUMAN, ENEMY, undefined, undefined, undefined, placement).state;
            for (const u of state.units)
                if (u.ownerPlayerId === ENEMY)
                    present[u.definitionSlug] = (present[u.definitionSlug] ?? 0) + 1;
            let turns = 0;
            while (turns < TURN_CAP) {
                const pid = state.activePlayerId;
                const brain = pid === HUMAN ? b1 : b2;
                const actions = brain.selectActions(state, pid, map);
                if (pid === ENEMY)
                    for (const a of actions)
                        if (a.type === 'USE_ABILITY')
                            casts[a.abilitySlug] = (casts[a.abilitySlug] ?? 0) + 1;
                let r;
                try {
                    r = (0, turnProcessor_js_1.processTurn)(state, actions, pid, HUMAN, ENEMY, map);
                }
                catch {
                    break;
                }
                state = r.updatedState;
                turns++;
                if (r.matchOver)
                    break;
            }
            turnsTotal += turns;
            gamesRun++;
        }
    }
    const kit = new Set();
    for (const key of (enc.enemies ?? enc.rooms?.flatMap((r) => r.enemies) ?? [])) {
        const e = campaign.enemies[key];
        for (const s of (e.abilities ?? (e.specialSlug ? [e.specialSlug] : [])))
            kit.add(s);
    }
    for (const w of enc.waves ?? [])
        for (const key of w.enemies) {
            const e = campaign.enemies[key];
            for (const s of (e.abilities ?? (e.specialSlug ? [e.specialSlug] : [])))
                kit.add(s);
        }
    const line = [...kit].filter((s) => (campaign.abilities?.[s] || map.get(s)?.isSpecial)).map((s) => `${s}=${((casts[s] ?? 0) / gamesRun).toFixed(2)}/game`).join('  ');
    const dead = [...kit].filter((s) => (campaign.abilities?.[s] || map.get(s)?.isSpecial) && !(casts[s] ?? 0));
    console.log(`${encId.padEnd(4)} L${String(level).padEnd(3)} avg ${(turnsTotal / gamesRun).toFixed(0)} turns  ${line}${dead.length ? `   ⚠ NEVER CAST: ${dead.join(', ')}` : ''}`);
}
//# sourceMappingURL=kitUsageProbe.js.map