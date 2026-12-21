// Why do reference parties (campaignSim, no boons) disagree with the build battery at moonberry e5 / sealeddeep e10 medium?
// Runs the 3 reference parties with: no boons, each boon combo reachable before the fight. 60 games per party per variant.
import { CAMPAIGNS } from '../../src/campaigns/index.js';
import { simEncounterCell, choicesForLevel } from '../../src/ai/campaignSim.js';
import { boonChoicesBefore } from '../../src/ai/buildBattery.js';
const PARTIES: Record<string, string[]> = {
  melee: ['fighter', 'barbarian', 'rogue', 'cleric'],
  ranged: ['ranger', 'wizard', 'sorcerer', 'warlock'],
  balanced: ['fighter', 'ranger', 'cleric', 'wizard'],
};
const jobs: [string, string][] = [['moonberry', 'e5'], ['sealeddeep', 'e10']];
for (const [slug, enc] of jobs) {
  const camp: any = CAMPAIGNS[slug];
  const level = camp.encounters[enc].level;
  const nodes = boonChoicesBefore(camp, enc);
  console.log(`\n${slug} ${enc} L${level}: boon choice nodes before it = ${JSON.stringify(nodes)}`);
  // all combos
  let combos: string[][] = [[]];
  for (const opts of nodes) combos = combos.flatMap((c) => opts.map((o) => [...c, o]));
  for (const diff of ['medium'] as const) {
    for (const boons of [[] as string[], ...combos]) {
      const out: string[] = [];
      let tot = 0;
      for (const [pn, ps] of Object.entries(PARTIES)) {
        const r = simEncounterCell(slug, enc, diff, pn, ps, { games: 60, level, boonKeys: boons, seed: 7 });
        out.push(`${pn} ${(r.winRate * 100).toFixed(0)}%`); tot += r.winRate;
      }
      console.log(`  ${diff} boons=[${boons.join(',')}]  ${out.join('  ')}  mean ${(tot / 3 * 100).toFixed(0)}%`);
    }
  }
}
