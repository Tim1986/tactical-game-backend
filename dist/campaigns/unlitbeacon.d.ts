/**
 * unlitbeacon.ts — "The Unlit Beacon" (second PAID campaign). SHIPPED.
 *
 * BALANCED 2026-08-21: `RESULT: PASS` at 200 games/cell — 48/48 cells in band,
 * all party floors held, zero validation errors. Registered in index.ts, so
 * this is live content. Design notes: mobile/CAMPAIGN3_DESIGN.md.
 *
 * ⚠ Before retuning ANY encounter here, read backend/CAMPAIGN3_BALANCE_NOTES.md
 * — it records two traps that are invisible in the numbers: e11 sits above a
 * breakpoint cliff (every rung must stay >=0.89 or EASY becomes the hardest
 * difficulty), and e6's enemy placement is load-bearing because undertow tows
 * crossers toward the exit.
 *
 * Premise: the beacon above Coldgate Pass has burned every winter for four
 * hundred years, and everyone in Frostmere believes the light keeps the dead
 * under the glacier asleep. Three nights ago it went out — and the Winter Host
 * began to march. The truth is an inversion of the legend: the host was an army
 * ordered to hold the pass "until the beacon goes dark — dark means relief has
 * come; march home." The beacon was never a lullaby. It was a four-century lie
 * that kept discharged soldiers at a post nobody remembered, and the last
 * keeper, Maren Emberwright, chose to end it. The dead are not attacking.
 * They are marching HOME — and their war-road runs through where Frostmere now
 * stands.
 *
 * Tone: winter-lantern spooky-adventurous. The dead are disciplined, sad, and
 * somewhere to be — never feral, never gory. The villain-shaped things (a
 * poacher crew, the Adjutant, the Marshal) are obstacles with reasons, not
 * sadists; the Marshal is defeated in a formal, lawful challenge and falls
 * "to rest," saluting.
 *
 * Deliberate inversions of The Sealed Deep (same art roster, opposite feel):
 *   - Direction: SD descends INTO the source; this HOLDS a line, then climbs UP.
 *   - The dead: SD's are drawn/feral; these are drilled soldiers in formation.
 *   - The light: SD's door must stay sealed; here keeping the light on was the
 *     wrong thing all along — the dark is the mercy.
 *   - The boss: SD's Conductor never has to die; the Marshal is a true target —
 *     but with a second, bloodless win (seize the Standard).
 * Full distinctness audit vs CAMPAIGN_BEATS.md: CAMPAIGN3_DESIGN.md §2.
 *
 * Mechanics firsts (shopping CAMPAIGN_BEATS.md §6 unused inventory):
 *   `novel` palette type (campaign abilities: undertow, halt_the_line,
 *   muster_charge) · enemy blizzard/freeze/second_wind/longshot · `siphon` ·
 *   `priorityTarget:'main'` · ally mode `follow` + an ARMED escort ·
 *   `doorMode:'always'` · room `surprise` · wave trigger `on:'door'` ·
 *   a dual-win objective (kill the boss OR seize the standard) ·
 *   a campaign that ends on a CHOICE (epilogue: where the Host rests).
 */
import { CampaignDefinition } from './types.js';
export declare const unlitBeaconCampaign: CampaignDefinition;
//# sourceMappingURL=unlitbeacon.d.ts.map