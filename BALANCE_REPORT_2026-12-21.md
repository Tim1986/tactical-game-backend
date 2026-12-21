# Campaign balance report, 2026-12-21 (measurement only, nothing tuned)

Yardstick: Unlit Beacon (UB). Outputs are in `sim_out/2026-12-21/`.

## One-screen summary

- **Average difficulty is already close to UB everywhere.** Average win rate over all builds, by difficulty:

| Campaign | Easy | Medium | Hard | Nightmare |
|---|---|---|---|---|
| **Unlit Beacon** | 91 | 78 | 62 | 41 |
| Lantern | 90 | 77 | 53 | 34 |
| Goblinopolis | 89 | 75 | 58 | 38 |
| Moonberry | 91 | 81 | 51 | 28 |
| Sealed Deep | 90 | 76 | 57 | 41 |

  Hard is the soft spot: Moonberry and Lantern run 9 to 11 points under UB. Moonberry nightmare is 13 under.
- **The averages hide a lot. The problems are individual fights, not the campaign overall.**
- **Hard-wall fights (a share of builds can barely win):**
  - Moonberry e4 hard and nightmare. This is the fork-A fight. e4b, the other fork, is fine.
  - Moonberry e9 nightmare.
  - Lantern e10 nightmare (0% median) and Lantern e4 medium.
  - Sealed Deep e2 medium, e6 medium and e8 easy.
  - UB's own e7 medium is the same kind of fight, so some of this is "UB-like".
- **Fights that are too easy, a spike in the middle of a campaign.** Sim-only: UB's own e6 and e8 are also very easy here.
  - UB e6 (all four difficulties) and UB e8.
  - Lantern e8 (87% mean at hard and 75% at nightmare, but the very next fight, e9, is hard).
  - Goblinopolis e11 (nightmare 67%, hard 66%) is easier than e9, e10 and e12.
  - Sealed Deep e3 and e4 (hard 78% and 87%, nightmare 69% and 72%).
  - Sealed Deep e8 and e11.
- **Pace.** Goblinopolis and Sealed Deep are fairly flat and close to UB. Lantern and Moonberry get harder late, and their last four fights are not UB-like. Moonberry e5 and e10 and Sealed Deep e9 and e10 are the long fights, about 60 to 85 turns.
  - Hard nightmare is least like UB at Moonberry e9 and e11, and at Lantern e9, e10 and e11.
- **Class spread is flat.** No class is a trap or a must-have. Every class averages within about 3 points of the others at medium, and within about 5 at hard. The weakest and strongest classes shuffle between campaigns.

## What I ran and how far to trust it

- Harness: `src/ai/buildBattery.ts` on `main`. Random legal 4-class parties with random specials, passives, gifts and fork boons, 10 games per build. It is the same instrument as the earlier certifications, and the acceptance bands come from `DIFFICULTY_TARGETS.md`.
- Samples:
  - UB got 60 builds per cell (600 games). The other four got 30 builds per cell (300 games) because the machine was heavily loaded at the start (load average above 90).
  - Noise is large, so treat any single cell as about plus or minus 10 points. Only differences of 15 or more, or a pattern across several difficulties, are real.
  - Medians are quantised to steps of 10 because of the 10 games per build.
- Pacing and survivors come from `campaignSim.ts` (3 reference parties, 10 games each: melee, ranged, balanced, with default loadouts and no gifts or boons). Those are thin samples, so use them as direction only.
- This default-loadout run disagrees with the battery in a few places. Moonberry e5 medium scores 17% here against 74% in the battery. Sealed Deep e10 medium scores 3% against 72%. That is most likely because the reference parties get no campaign boons or gifts. I would not call those two fights hard on that evidence. Please do not read the reference-party win percents as a verdict.
- The mean and median are both shown below. A big gap between them means some builds win nearly always and others nearly never, so tuning the average will not fix those fights.
- Not available: deaths per fight. The harness only reports surviving members on wins ("alive" below) and turns per fight.

## Unlit Beacon (the yardstick)

Mean win rate per fight, with the median in brackets. Columns are easy / medium / hard / nightmare.

| Fight | Level | Win rate |
|---|---|---|
| e1 | 1 | 98 / 97 / 62 / 38 |
| e2 | 2 | 92 / 78 / 76 / 42 |
| e3 | 3 | 98 / 76 / 68 / 34 |
| e4 | 3 | 79 / 61 / 43 / 19 |
| e5 | 4 | 90 / 83 / 51 / 24 |
| e6 | 5 | 98 / 95 / 82 / 57 |
| e7 | 5 | 73 / 51 / 56 / 46 |
| e8 | 7 | 100 / 94 / 86 / 65 |
| e9 | 8 | 99 / 79 / 49 / 44 |
| e10 | 8 | 91 / 74 / 55 / 35 |
| e11 | 10 | 91 / 73 / 45 / 35 |
| e12 | 10 | 85 / 70 / 68 / 55 |

- UB itself is not flat. e4 is the first big step down, e6 and e8 are easy breathers, and e7 medium (51%) is the hardest medium.
- The battery flags 20 UB cells as TOO EASY. They are mostly e6, e8 and the easy rows. I'm reporting that as "UB as played" and not as something to change, per the owner rule.
- Turns, medium, reference parties: about 30 to 45 for e1 to e7, then 78 (e8), 56 (e9, e10) and 65 (e11). e8 is the long fight and e9 is where the party is most beaten up (13% HP left, 1.3 alive).

## Per campaign vs UB

### Lantern (30 builds per cell)

| Fight | Level | Win rate (easy / medium / hard / nightmare) |
|---|---|---|
| e1 | 1 | 94 / 89 / 55 / 36 |
| e2 | 2 | 92 / 76 / 70 / 46 |
| e3 | 3 | 95 / 82 / 81 / 28 |
| e4 | 4 | 92 / 60 / 40 / 19 |
| e5 | 5 | 87 / 74 / 41 / 22 |
| e6 | 5 | 98 / 79 / 53 / 40 |
| e7 | 6 | 98 / 93 / 42 / 45 |
| e8 | 7 | 87 / 77 / 87 / 75 |
| e9 | 8 | 97 / 64 / 34 / 18 |
| e10 | 9 | 69 / 68 / 28 / 13 |
| e11 | 10 | 93 / 79 / 52 / 31 |
| e12 | 10 | 80 / 78 / 53 / 38 |

- Hard is 9 points under UB's. Nightmare is 7 under.
- The last four fights are harder than UB's late fights. At hard, e9 to e12 average 42 against UB's 54. At nightmare they average 25 against UB's 42.
- **e10 (L9)** is the clear outlier. Nightmare scores 0% median, with 53% of builds walled, and walled builds include well-rounded parties. Hard is 28%. Easy is only 69%, below the 80% "easy" bar. Likely cause: not diagnosed; e10 sits only one level above e9 yet is far harder. When the party wins it wins comfortably (4.1 alive, 51% HP left), so this looks like a cliff, not a grind.
- **e8** is far too easy. Hard 87% and nightmare 75%. It only takes about 20 turns, the shortest fight in the campaign. Likely cause: unclear; the fight is short, so little pressure builds up. Not diagnosed.
- **e4 medium**: 23% of builds are walled (mean 60%).
- **e7 and e5** are both easy-ish at medium (93% and 74%) but then fall off at hard (42 and 41).
- Nothing lopsided between classes.

### Goblinopolis (30 builds per cell)

| Fight | Level | Win rate (easy / medium / hard / nightmare) |
|---|---|---|
| e1 | 1 | 90 / 66 / 48 / 30 |
| e2 | 2 | 85 / 81 / 87 / 52 |
| e3 | 3 | 80 / 66 / 58 / 21 |
| e4 | 4 | 92 / 83 / 71 / 51 |
| e5 | 5 | 83 / 72 / 49 / 30 |
| e6 | 5 | 90 / 73 / 61 / 44 |
| e7 | 6 | 100 / 67 / 65 / 30 |
| e8 | 7 | 98 / 79 / 42 / 27 |
| e9 | 8 | 94 / 87 / 41 / 29 |
| e10 | 9 | 79 / 65 / 48 / 41 |
| e11 | 10 | 88 / 86 / 66 / 67 |
| e12 | 10 | 84 / 72 / 55 / 30 |

- Closest to UB overall (medium 75 against 78, hard 58 against 62), and flat across the campaign.
- Outliers:
  - e2 hard (87%) is easier than its own medium.
  - e11 hard and nightmare (66% and 67%) is far easier than e10 and e12.
  - e10 easy has 20% of builds walled with a 100% median. The cell splits: most builds win, a minority (builds with armor-and-movement gifts, per the walled lists) barely win. Mean and median agree only because the median is capped at 100%.
- Reference parties: e8 hard and e12 hard are brutal for the default loadouts (20% and 3% win). The battery says e12 hard is 55%. Again, likely boon or gift dependence, not a measured wall.
- Turns: e4 is the longest fight at 58, and the party survives it badly (1.8 alive). e11 medium is also rough (16% HP).

### Moonberry (30 builds per cell)

| Fight | Level | Win rate (easy / medium / hard / nightmare) |
|---|---|---|
| e1 | 1 | 97 / 95 / 62 / 26 |
| e2 | 2 | 99 / 88 / 68 / 47 |
| e3 | 3 | 94 / 66 / 37 / 15 |
| e4 | 4 | 81 / 70 / 32 / 9 |
| e4b | 4 | 83 / 72 / 66 / 31 |
| e5 | 5 | 75 / 74 / 49 / 25 |
| e6 | 5 | 92 / 82 / 48 / 23 |
| e7 | 6 | 99 / 77 / 32 / 20 |
| e8 | 7 | 91 / 75 / 56 / 40 |
| e9 | 8 | 91 / 82 / 53 / 11 |
| e10 | 9 | 90 / 80 / 58 / 32 |
| e11 | 10 | 99 / 94 / 43 / 30 |
| e12 | 10 | 95 / 92 / 61 / 56 |

- Medium is the easiest of the five (81, with e11 and e12 at 94 and 92). Nightmare is the hardest at 28. So this campaign has the biggest gap between easy-medium and hard-nightmare.
- **e4 (fork A)**: hard median 10% (mean 32%) and nightmare 0%, with 73% of nightmare builds walled. The fork-B path, e4b, is 66% at hard. The walled builds are normal-looking parties (wizard + warlock + rogue + barbarian, and others), so this is the fight, not weird comps. Likely cause: fork A is meaningfully harder than fork B and the two are not matched. The plan already says "e4 forked to e4b" for exactly this reason.
- **e9 nightmare**: 53% walled, 11% mean. The walled builds are ordinary mixed parties (several carry movement gifts). Hard at 53% is fine, so the nightmare step is steep.
- **e3 hard and nightmare** (37% and 15%) are a notch lower than UB e3 (68% and 34%).
- **e5 medium reads 17% on the reference parties, but 74% in the battery.** I would check this one on the playtest ledger before believing either.
- **e10 is the longest fight (80 to 85 turns).** Medium has only 47% on reference parties.

### Sealed Deep (30 builds per cell)

| Fight | Level | Win rate (easy / medium / hard / nightmare) |
|---|---|---|
| e1 | 1 | 92 / 82 / 48 / 29 |
| e2 | 2 | 84 / 55 / 48 / 23 |
| e3 | 3 | 94 / 90 / 78 / 69 |
| e4 | 4 | 97 / 92 / 87 / 72 |
| e5 | 5 | 99 / 84 / 64 / 36 |
| e6 | 5 | 83 / 56 / 49 / 34 |
| e7 | 6 | 95 / 74 / 35 / 30 |
| e8 | 7 | 73 / 76 / 54 / 44 |
| e9 | 8 | 82 / 67 / 34 / 36 |
| e10 | 9 | 97 / 72 / 61 / 40 |
| e11 | 10 | 93 / 77 / 61 / 43 |
| e12 | 10 | 96 / 90 / 67 / 37 |

- Overall matches UB (medium 76 against 78, nightmare 41 against 41), but the fights are uneven.
- **e3 and e4** are the easy dips: hard 78% and 87%, nightmare 69% and 72%. They look like UB's e6 and e8 problem, but earlier. A new player on nightmare would meet a trivially easy fight right after a hard e2.
- **e2 medium** and **e6 medium** are walled (20% and 30% of builds) and sit under their neighbours. e2 medium has a 55% mean at L2, which is below UB e2 medium (78%). This is the clearest "too hard early" outlier in the five. Likely cause: not diagnosed.
- **e8 easy**: 73% mean and 13% of builds walled. Easy should be forgiving. The walled builds are ordinary mixed parties (fighter, barbarian, cleric, warlock, ranger), not odd comps.
- **e9** is the one fight where reference parties crash (27% medium and 13% hard) and turns are high (56). The battery says 67% medium, so it's likely the same boon dependence as above.

## Cross-campaign patterns

1. **Hard is flatter than UB.** UB hard drops from 62 (e1 to e4) to 54 (e9 to e12). Lantern drops from 61 to 42. Moonberry stays at 50 to 54, but its first four fights (e3, e4) are much harder than UB's.
2. **Fight-to-fight swing is bigger than UB's.** Easy-fight spikes of 20 or more points at hard between neighbours: Lantern e7 to e8 (42 to 87), Goblinopolis e1 to e2 (48 to 87), Sealed Deep e2 to e3 (48 to 78) and e4 to e5 to e6.
3. **Nightmare walls cluster at the objective-heavy fights**, the ones with a mid-campaign fork (Moonberry e4) or a big L8 to L9 step (Lantern e10, Moonberry e9).
4. **The late levels are fine on the "even pace" rule** (e7 at L6 and e10 at L9 included): none of the new L6 or L9 steps stand out as walls, except Lantern e10 (L9) and Moonberry e9 (L8).
5. Movement boons: the nightmare walled lists at Moonberry e9, Lantern e10 and Goblinopolis e10 include builds with movement gifts and boons, so there is no sign the movement boons are what fails. This is the owner's 12-04 question, and these numbers do not answer it. A direct A/B on the boon would.

## Levers for the owner to choose from (none applied)

| Fight | Problem | Option A | Option B |
|---|---|---|---|
| Moonberry e4 (hard, nightmare) | fork A far harder than e4b | lower the hp scale at hard and nightmare for e4 only | move some of e4's pressure to match e4b |
| Moonberry e9 nightmare | 0% median | lower scale at nightmare | change the objective clock |
| Lantern e10 (nightmare, hard, easy) | finale-hard at L9 | lower hp scale at all difficulties | add an arrival delay |
| Lantern e8 | too easy at every level | raise hp scale at hard and nightmare | add a wave |
| Lantern e4 medium | 23% walled | lower scale at medium | check for a melee-only wall |
| Sealed Deep e2 (medium) | walled at L2 | lower medium scale | soften an early wave |
| Sealed Deep e3, e4 | too easy at hard and nightmare | raise hp scale at hard and nightmare | add a wave |
| Sealed Deep e6 medium, e8 easy | walled | lower scale or reduce a wave | check the objective |
| Goblinopolis e11 | too easy at hard and nightmare | raise scale | add a wave |
| Goblinopolis e2 hard | easier than medium | raise scale at hard | none needed |
| Goblinopolis e10 easy | split build space | check the gift mix | none needed |
| All four | hard is under UB | raise hard slightly campaign-wide | do per fight only (preferred) |

Doctrine reminders: kill-all, boss and rooms fights respond to hp scale. Survive, hold, escape and race fights respond to clocks, arrivals and geometry. Which objective each flagged fight uses is in `src/campaigns/<slug>.ts` and the per-campaign BALANCE_NOTES files. I did not check the objective type for each one.

## Things I did not do

- No tuning, no content edits, no engine edits.
- No re-run at a higher sample for the outlier fights. The next step would be about 150 builds on just the flagged cells (Moonberry e4 and e9, Lantern e4, e8 and e10, Sealed Deep e2, e3, e4, e6 and e8) before touching anything.
- UB at 60 builds and the others at 30 is not like-for-like.
- Deaths per fight were not measured. `marginSurvivors` is the nearest proxy.
