#!/bin/zsh
# Follow-up 2026-12-21b: 150 builds x 10 games per flagged cell (same harness/settings as 2026-12-21). One process per cell.
cd /Users/timot/Claude/backend
O=sim_out/2026-12-21b
run1() { npx tsx src/ai/buildBattery.ts $1 --builds 150 --games 10 --encounter $2 --difficulty $3 --json $O/$1_$2_$3.json > $O/$1_$2_$3.log 2>&1; echo "done $1 $2 $3 $(date +%T)" >> $O/progress.log; }
while read c e d; do
  while (( $(jobs -r | wc -l) >= 7 )); do sleep 2; done
  run1 $c $e $d &
done < $O/cells.txt
wait
echo ALLDONE >> $O/progress.log
