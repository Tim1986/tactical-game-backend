#!/bin/zsh
cd /Users/timot/Claude/backend
O=sim_out/2026-12-21
for c in unlitbeacon lantern goblinopolis moonberry sealeddeep; do
  for s in 0 1; do
    npx tsx src/ai/buildBattery.ts $c --builds 60 --games 10 --shard $s --shards 2 --json $O/${c}_s$s.json > $O/${c}_s$s.log 2>&1 &
  done
  wait
  npx tsx src/ai/buildBattery.ts --merge $O/${c}_s0.json $O/${c}_s1.json --json $O/${c}_merged.json > $O/${c}_merged.log 2>&1
  echo "done $c $(date)" >> $O/progress.log
done
echo ALLDONE >> $O/progress.log
