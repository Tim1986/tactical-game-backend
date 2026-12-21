// Moonberry e5 medium (no boons exist before it): is the reference-party loss the comp or the default loadout?
import { CAMPAIGNS } from '../../src/campaigns/index.js';
import { simEncounterCell } from '../../src/ai/campaignSim.js';
import { DEFAULT_UNITS } from '../../src/ai/defaultData.js';
const camp: any = CAMPAIGNS['moonberry'];
const P: Record<string,string[]> = { melee:['fighter','barbarian','rogue','cleric'], ranged:['ranger','wizard','sorcerer','warlock'], balanced:['fighter','ranger','cleric','wizard'] };
let s = 12345; const rng = () => (s = (s*1664525+1013904223)>>>0)/4294967296;
const pick = <T,>(a:T[]) => a[Math.floor(rng()*a.length)];
for (const [pn,ps] of Object.entries(P)) {
  let tot=0; const N=20;
  for (let k=0;k<N;k++) {
    const choices = ps.map((slug,i)=>{ const def:any=(DEFAULT_UNITS as any)[slug]; const early=i<=1; const o:any={};
      if (5>=(early?2:3)&&def?.specialOptions?.length) o.specialSlug=pick(def.specialOptions);
      if (5>=(early?4:5)&&def?.passiveOptions?.length) o.passiveSlug=pick(def.passiveOptions).slug; return o; });
    tot += simEncounterCell('moonberry','e5','medium',pn,ps,{games:10,level:5,choicesOverride:choices,seed:k+1}).winRate;
  }
  console.log(`${pn}: random loadouts mean ${(tot/N*100).toFixed(0)}% over ${N} loadouts x 10 games`);
}
