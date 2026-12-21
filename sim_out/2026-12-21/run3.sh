#!/bin/zsh
cd /Users/timot/Claude/backend
O=sim_out/2026-12-21
for c in unlitbeacon lantern goblinopolis moonberry sealeddeep; do
  npx tsx src/ai/campaignSim.ts $c --smoke > $O/pace_${c}_smoke.log 2>&1
done
for pair in "unlitbeacon lantern" "goblinopolis moonberry" "sealeddeep"; do
  for c in ${=pair}; do npx tsx src/ai/campaignSim.ts $c --games 10 --json $O/pace_$c.json > $O/pace_$c.log 2>&1 & done
  wait
done
echo PACEDONE >> $O/progress.log
