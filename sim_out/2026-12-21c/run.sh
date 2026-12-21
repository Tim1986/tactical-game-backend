#!/bin/zsh
# usage: run.sh TAG cellsfile   (lines: campaign enc diff). 150 builds x 10 games, 7 parallel.
cd /Users/timot/Claude/backend-balance1221
O=sim_out/2026-12-21c/$1; mkdir -p $O
run1() { npx tsx src/ai/buildBattery.ts $1 --builds 150 --games 10 --encounter $2 --difficulty $3 --json $O/$1_$2_$3.json > $O/$1_$2_$3.log 2>&1; }
while read c e d; do
  while (( $(jobs -r | wc -l) >= 7 )); do sleep 2; done
  run1 $c $e $d &
done < /Users/timot/Claude/backend-balance1221/sim_out/2026-12-21c/$2
wait
python3 /Users/timot/Claude/backend-balance1221/sim_out/2026-12-21c/sum.py $O
