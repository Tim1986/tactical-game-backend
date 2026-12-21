import { CAMPAIGNS } from '../../src/campaigns/index.js';
for (const [c,e] of [['moonberry','e4'],['moonberry','e4b'],['moonberry','e9'],['lantern','e10'],['lantern','e4'],['lantern','e8'],['sealeddeep','e2'],['sealeddeep','e3'],['sealeddeep','e4'],['sealeddeep','e6'],['sealeddeep','e8'],['goblinopolis','e2'],['goblinopolis','e11'],['unlitbeacon','e4']]) {
  const x:any=(CAMPAIGNS as any)[c].encounters[e]; console.log(c,e,'hpScale',JSON.stringify(x.hpScaleOverride),'waves',JSON.stringify((x.waves??[]).map((w:any)=>({r:w.round??w.atRound,n:(w.enemies??[]).length}))).slice(0,150));
}
