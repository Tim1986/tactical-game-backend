import { CAMPAIGNS } from '../../src/campaigns/index.js';
const list: [string,string][] = [['moonberry','e4'],['moonberry','e4b'],['moonberry','e9'],['lantern','e10'],['lantern','e4'],['lantern','e8'],['sealeddeep','e2'],['sealeddeep','e3'],['sealeddeep','e4'],['sealeddeep','e6'],['sealeddeep','e8'],['goblinopolis','e2'],['goblinopolis','e11'],['unlitbeacon','e2'],['unlitbeacon','e6'],['unlitbeacon','e7'],['unlitbeacon','e8'],['moonberry','e5'],['sealeddeep','e10']];
for (const [c,e] of list) {
  const enc: any = (CAMPAIGNS as any)[c].encounters[e];
  const en = (enc.enemies ?? enc.rooms?.flatMap((r:any)=>r.enemies) ?? []);
  const cnt: Record<string,number> = {}; for (const x of en) { const k = typeof x==='string'?x:(x.slug??x.type??JSON.stringify(x)); cnt[k]=(cnt[k]??0)+1; }
  const o = enc.objective;
  console.log(`${c} ${e} L${enc.level} "${enc.name??enc.title??''}" rooms=${enc.rooms?.length??0} reinf=${(enc.reinforcements?.length ?? enc.waves?.length ?? 0)} obj=${o? JSON.stringify({win:o.win,loss:o.loss}).slice(0,260):'kill-all (none)'} enemies=${JSON.stringify(cnt)} keys=${Object.keys(enc).join(',')}`);
}
