# Campaign balance report, 2026-12-21

## Follow-up (150 builds), 2026-12-21 (measurement only, nothing tuned)

Same harness and settings as the first run (`src/ai/buildBattery.ts`, 10 games per build), but 150 builds per flagged cell, and the Unlit Beacon (UB) fights re-run at 150 too, so it is like-for-like. Outputs: `sim_out/2026-12-21b/` (per-cell JSON and logs, `summary.txt`, `run.sh`, `cells.txt`). Builds are seeded by index, so the first 30 builds of each cell are the same ones as before. The error on a cell mean is now about 2 to 3 points (it was about 7 to 10), so a gap of 8 or more is real.

### In plain words

- **Held up (real problems):** Moonberry e9 nightmare (11%, 84% of builds nearly never win), Lantern e10 (nightmare 14%, hard 30%, easy 65%), Sealed Deep e2 (medium 62%, hard 50%, against UB e2's 78% and 71%), Sealed Deep e4 too easy (hard 82%, nightmare 76%), Sealed Deep e3 too easy at hard (77%), Goblinopolis e2 hard (83%, easier than its own medium) and Goblinopolis e11 (hard 67%, nightmare 63%, no harder than hard).
- **Mostly washed out:** Moonberry e4 hard (47%, was 32%, UB's own e4 is 43%), Lantern e4 medium (62%, UB e4 is 61%), Sealed Deep e8 easy (82%, was 73%), Sealed Deep e6 medium (62%, was 56%), and Lantern e8 at hard (72%, was 87%, UB e8 is 82%). These looked bad on 30 builds because of noise.
- **Partly held:** Moonberry e4 is still clearly harder than its fork twin e4b (hard 47 vs 64, nightmare 19 vs 35), so the fork mismatch is real even though e4 is not out of line with UB. Lantern e8 is still lopsided: a fifth of builds almost never win it, while most of the rest win nearly every time.
- **Reference-party disagreements:** Sealed Deep e10 is a boon effect (confirmed below). Moonberry e5 is not: that fight has no boons before it. The reference parties lose there because they use each class's first-listed loadout, and two of the three comps are weak at it.
- **UB itself:** UB's own e6 and e8 stay very easy (hard 82%, nightmare 63 to 64%), and UB e7 stays the hardest medium (52%). So "easy breather" fights are not alien to UB. The Sealed Deep e4 and Lantern e8 nightmare numbers are still above even those (76% and 74%).

### Re-run results (mean win rate over builds, 150 builds each; "was" is the 30-build mean from the first report; walled is the share of builds at 20% or less)

| Campaign | Fight | Difficulty | Mean | Median | Walled | Was | Verdict |
|---|---|---|---|---|---|---|---|
| Moonberry | e4 | hard | 47 | 40 | 34% | 32 | washed out vs UB e4 (43), but 17 under e4b |
| Moonberry | e4 | nightmare | 19 | 10 | 74% | 9 | equals UB e4 (19), 17 under e4b |
| Moonberry | e4b | hard | 64 | 70 | 14% | 66 | fine |
| Moonberry | e4b | nightmare | 35 | 20 | 53% | 31 | fine |
| Moonberry | e9 | hard | 54 | 60 | 22% | 53 | fine |
| Moonberry | e9 | nightmare | 11 | 0 | 84% | 11 | **held**, wall |
| Lantern | e10 | easy | 65 | 65 | 5% | 69 | **held**, under the easy bar |
| Lantern | e10 | hard | 30 | 30 | 49% | 28 | **held** |
| Lantern | e10 | nightmare | 14 | 10 | 77% | 13 | **held**, wall |
| Lantern | e4 | medium | 62 | 70 | 15% | 60 | washed out (UB e4 medium is 61) |
| Lantern | e4 | hard | 35 | 30 | 42% | 40 | a little under UB e4 (43) |
| Lantern | e8 | hard | 72 | 100 | 22% | 87 | mostly washed out, bimodal |
| Lantern | e8 | nightmare | 74 | 100 | 22% | 75 | **held** as easy, bimodal |
| Sealed Deep | e2 | medium | 62 | 70 | 16% | 55 | **held** (UB e2 78) |
| Sealed Deep | e2 | hard | 50 | 50 | 21% | 48 | **held** (UB e2 71) |
| Sealed Deep | e6 | medium | 62 | 70 | 19% | 56 | partly washed out |
| Sealed Deep | e8 | easy | 82 | 90 | 4% | 73 | washed out |
| Sealed Deep | e3 | hard | 77 | 80 | 2% | 78 | **held** as easy (UB e3 68) |
| Sealed Deep | e3 | nightmare | 59 | 60 | 17% | 69 | mostly washed out (UB e3 34, still 25 over) |
| Sealed Deep | e4 | hard | 82 | 90 | 5% | 87 | **held** as easy (UB e4 43) |
| Sealed Deep | e4 | nightmare | 76 | 90 | 7% | 72 | **held** as very easy (UB e4 19) |
| Goblinopolis | e2 | medium | 80 | 85 | 1% | 81 | fine |
| Goblinopolis | e2 | hard | 83 | 90 | 1% | 87 | **held**: hard is no harder than medium |
| Goblinopolis | e11 | hard | 67 | 70 | 11% | 66 | **held** |
| Goblinopolis | e11 | nightmare | 63 | 70 | 15% | 67 | **held**: nightmare is no harder than hard |

UB reference at 150 builds (easy / medium / hard / nightmare), with the 60-build number from the first report in brackets:

| UB fight | Easy | Medium | Hard | Nightmare |
|---|---|---|---|---|
| e2 | 94 (92) | 78 (78) | 71 (76) | 39 (42) |
| e6 | 99 (98) | 94 (95) | 82 (82) | 64 (57) |
| e7 | 68 (73) | 52 (51) | 57 (57) | 44 (46) |
| e8 | 100 (100) | 95 (94) | 82 (86) | 63 (65) |

The UB numbers did not move, so the 60-build UB figures in the first report stand. The UB e4 figures used for comparison above are the 60-build ones (43 hard, 19 nightmare, error about 3 points).

### The two reference-party disagreements

- **Sealed Deep e10 medium (reference 3%, battery 72%): confirmed boon effect.** Two boon choices come before e10 (swift_footing or iron_resolve, then stand_with_vessa or seal_her_out). The reference parties get none. Re-running them with 60 games each: no boons 9% mean; swift_footing + stand_with_vessa 92%; swift_footing + seal_her_out 88%; iron_resolve + stand_with_vessa 66%; iron_resolve + seal_her_out 53%. In the battery the same split shows up (96, 48, 77 and 57% by boon pair). So e10 is not a wall in play, but the boon pick swings it by up to 40 points, and swift_footing + stand_with_vessa is a very easy path. See `refcheck.log`.
- **Moonberry e5 medium (reference 17%, battery 74%): not boons.** No boon choice comes before e5 in Moonberry, so the first report's guess was wrong. The cause is the loadout: reference parties use each class's first-listed special and passive. With random loadouts (20 per party, 10 games each) the same comps score melee 36% (was 5%), ranged 50% (was 12%), balanced 60% (was 68%). So the default loadouts hurt melee and ranged a lot, and even with random loadouts the melee comp is still below the battery's 74% mean. Read: e5 is comp-sensitive (two rooms, kill-all, mender plus duelist), the battery's random comps are not the whole picture, and the reference parties are not a good verdict for it. The battery's per-class means at e5 medium are all 65 to 86%, so no class is a trap. Details in `refcheck2.log`.

### Objective type, roster, and one-line likely cause for each confirmed outlier

Likely causes are inferences from the objective, roster and hp scales in `src/campaigns/*.ts`; none was tested by changing anything.

| Fight | Objective | Enemy roster | Hp scale (easy/med/hard/nm) | Likely cause |
|---|---|---|---|---|
| Moonberry e4 (L4) | kill-all | 2 ember_juggler, mooncap_marksman, starstep_duelist | 0.95 / 1.0 / 1.2 / 1.2 | Four ranged/skirmisher damage dealers, and scale jumps to 1.2 at hard while nightmare gets no further step; e4b has 1.05 and a guard/lifter roster. |
| Moonberry e9 (L8) | survive to round 7, 3 reinforcement waves | mirror_footman, palace_crier, starstep_duelist, moonhook_caller | 0.85 / 0.85 / 1.0 / 1.05 | Clock plus waves, scale barely moves: hard is fine (54%) but nightmare is a cliff (11%), so the nightmare wave pressure, not hp, is what walls it. |
| Lantern e10 (L9) | escort ally nib to three tiles, lose if nib dies, 1 wave | ladle_snatcher, goblin_slinger, ember_thief, goblin_scrapper | 1.5 / 1.6 / 1.9 / 2.2 | Escort with a ranged/thief roster that can pick off the ally, and the scale is already the highest in the set; walled even at easy 65%, so the shape of the fight, not the hp, is the problem. |
| Lantern e8 (L7) | two simultaneous tiles, 7-round clock (6 at hard/nightmare), 2 waves | coalgate_warden, scrapper, slinger, wolfpelt_runner | 0.84 / 1.1 / 1.2 / 1.2 | Race fight: builds that can put bodies on both tiles in time win almost every game and the rest almost never (58 to 66% of builds at 90%+, 22% at 20% or less); scale is nearly irrelevant. |
| Lantern e4 (L4) | kill-all | 2 torch_hurler, goblin_scrapper, ember_thief | 1.05 / 1.2 / 1.4 / 1.5 | Two ranged hurlers plus a thief, with a higher scale than UB e4 (1.13 to 1.28); but the result matches UB e4, so it is "UB-like", not an outlier. |
| Sealed Deep e2 (L2) | kill-all | 2 skeleton_archer, 2 zombie | 0.7 / 0.8 / 0.95 / 1.05 | Four enemies at L2 against a party that has no specials yet, with two archers; scale is already below 1 on medium, so the lever is the roster not the scale. |
| Sealed Deep e3 (L3) | kill-all, lose if the survivor ally dies | 2 ghoul, skeleton_reaver | 1.0 / 1.1 / 1.2 / 1.3 | Three enemies against UB e3's higher scale and a protected ally who adds no real pressure; easy at hard, softer at nightmare. |
| Sealed Deep e4 (L4) | kill-all | 2 ghoul, zombie, cultist | 0.87 / 0.9 / 1.05 / 1.1 | Slow melee undead and scale at or around 1.0; plain kill-all fights follow hp scale, which here is lower than UB's e4 (1.17 to 1.28). |
| Sealed Deep e6 (L5) | kill the three cultists, 13-round clock (11 at nightmare) | 3 cultist, witch | 0.93 / 1.12 / 1.2 / 1.32 | Cultists are targeted objective units behind the witch; medium 62% is moderately hard but not a wall (19% walled). |
| Sealed Deep e8 (L7) | escort crew to three tiles, lose if crew dies, 10-round clock | skeleton_berserker, 2 barrow_hound, skeleton_archer | 1.3 / 1.45 / 1.6 / 1.75 | Escort fights are hp-scale inert; easy 82% is within noise of the other fights' easy rows, so washed out. |
| Goblinopolis e2 (L2) | escort wagon to three tiles, lose if wagon dies, 2 waves | bluecap_scout, wet_boot_looter, bellrunner | 0.95 / 1.12 / 1.12 / 1.25 | Medium and hard have the same hp scale (1.12), and escort fights barely respond to scale, so hard is not harder. |
| Goblinopolis e11 (L10) | all party units on the six tiles of the right edge, 3 waves, no loss clock | ironbell_warden, kettlehelm_orc, bluecap_pathfinder, clerk_of_stamps | 1.2 / 1.6 / 1.8 / 2.0 | Race with no loss clock: only the waves press the party, so raising scale from 1.8 to 2.0 changes almost nothing. |
| UB e6 and e8 (reference) | e6 all units to right-edge tiles; e8 three rooms kill-all | meredrowned x3; shelf_pikeman, frozen_watchman x3, breaker x2, wisp, honor_guard | n/a | They stay easy at 150 builds, so UB's own breathers are real. |

### Suggested levers (not applied)

Doctrine from the first report still applies: kill-all fights respond to hp scale; escort, race and survive fights respond to clocks, waves and geometry.

- **Moonberry e4 vs e4b:** the real gap is fork A against fork B. Bring e4's hard and nightmare scale down a step (1.2 to about 1.1) or lift e4b slightly; or leave e4 alone, since it matches UB e4.
- **Moonberry e9 nightmare:** change the clock or the waves (a smaller third wave, or round 6 instead of 7 at nightmare), not the scale.
- **Lantern e10:** escort fight, so change the ally's durability, the wave arrival round, or the wave size, not the scale. It is walled at every difficulty from easy up.
- **Lantern e8:** the lopsided result is a movement-race effect. Look at whether the two-tile layout favours a small set of builds; do not raise hp scale. Hard and nightmare may be left as they are given UB e8 is similar.
- **Sealed Deep e2:** drop one enemy or one archer at medium and hard, or lower medium scale from 0.8.
- **Sealed Deep e3 and e4:** raise hp scale at hard and nightmare (e4 from 1.05 / 1.1 toward UB e4's 1.17 / 1.28, e3 slightly), the plain kill-all lever.
- **Goblinopolis e2:** give hard its own scale (it shares 1.12 with medium) or add a wave at hard.
- **Goblinopolis e11:** add pressure through waves or a loss clock at nightmare; scale is nearly inert there.
- **Sealed Deep e10 boons:** look at making the iron_resolve and seal_her_out paths closer to swift_footing and stand_with_vessa (the spread is 53% to 92% on reference parties).
- **Lantern e4 medium, Moonberry e4 (against UB), Sealed Deep e6 and e8:** no lever needed on this evidence.

### What this run did not do

- No tuning, content, engine or server changes. Nothing migrated or seeded.
- The battery samples only 8 of the classes (barbarian, cleric, fighter, ranger, rogue, sorcerer, warlock, wizard), so the four newer classes are not covered in either run.
- The Moonberry e5 loadout test used 20 random loadouts per party and the e10 boon test 60 games per party and boon pair, so those are direction, not precision.
- UB e4 was not re-run at 150, so the UB e4 comparisons use 60 builds.

---

## Original report (30 and 60 builds per cell)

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

---

## Fixes applied, 2026-12-21 (branch `balance1221`)

Same harness (150 builds x 10 games per cell). Outputs in `sim_out/2026-12-21c/` (`base/`, `r1/`..`r4/`, `run.sh`, `sum.py`, `boons.py`). Only per-fight campaign data and one Sealed Deep boon changed; UB, engine, classes and monsters untouched. Each change is logged as BAL-n in `../mobile/DECISIONS_FOR_REVIEW.md`.

| Fight | Diff | Before | After | UB target | Change |
|---|---|---|---|---|---|
| Moonberry e4 | hard | 47 | 60 | e4b 64 | scale 1.20 -> 1.10 |
| Moonberry e4 | nightmare | 19 | 30 | e4b 35 | scale 1.20 -> 1.10 |
| Moonberry e9 | nightmare | 11 | 33 | 44 | nm wave r5 -> r6, marksman dropped |
| Lantern e10 | easy | 65 | 88 | 91 | Nib HP 72 -> 96, wave r3 -> r4 |
| Lantern e10 | medium | 62 | 77 | 74 | Nib HP 72 -> 96 (wave stays r3) |
| Lantern e10 | hard | 30 | 52 | 55 | Nib HP, wave r4, scale 1.90 -> 2.00 |
| Lantern e10 | nightmare | 14 | 33 | 35 | Nib HP, wave r4 |
| Lantern e8 | hard / nm | 72 / 74 (22% walled) | unchanged | 82 / 63 | three tries reverted |
| Sealed Deep e2 | medium | 62 | 77 | 78 | one archer -> skeleton_warrior |
| Sealed Deep e2 | hard | 50 | 73 | 71 | scale 0.95 -> 0.85 |
| Sealed Deep e3 | hard | 77 | 65 | 68 | scale 1.20 -> 1.30 |
| Sealed Deep e3 | nightmare | 59 | 40 | 34 | scale 1.30 -> 1.45 |
| Sealed Deep e4 | hard | 82 | 48 | 43 | scale 1.05 -> 1.32 |
| Sealed Deep e4 | nightmare | 76 | 22 | 19 | scale 1.10 -> 1.50 |
| Goblinopolis e2 | hard | 83 | 76 | 71 (med 80) | + bellrunner wave at r4 |
| Goblinopolis e11 | nightmare | 63 | 51 | 35 (hard 67) | + nm-only wave at r3 |
| Sealed Deep e10 | medium | 70 (pairs 52-89) | 79 (pairs 72-89) | gap | seal_her_out +6 -> +12 HP |

### In plain words

- Fixed and in band: Moonberry e4 (now close to its fork twin), Lantern e10 at every difficulty, Sealed Deep e2, e3 and e4, Goblinopolis e2 hard (now between medium and nightmare).
- Better but still out: Moonberry e9 nightmare is 33, 11 under UB. The next step (a 6-round clock) jumped it to 63, above hard, so it was undone. Goblinopolis e11 nightmare is now clearly harder than hard (51 vs 67), but both are well above UB e11 (45/35); hard was not in scope.
- Not fixed: Lantern e8. A longer clock did nothing, and moving the far tile or the warden made it harder for everyone and walled more builds. The wall follows the party: parties with a barbarian are never walled, cleric/sorcerer/rogue parties about a third of the time. It needs a design look, not a number. Left as it was.
- Sealed Deep e10: the weak boon (seal_her_out) now gives +12 HP. The spread between boon paths fell from 37 points to 17. This also makes Sealed Deep e11 and e12 a little easier at medium (75 -> 81, 90 -> 95).
- Ordering easy > medium > hard > nightmare holds in every changed fight.
- Tests: `tsc` clean; vitest 779 pass. The 6 test files that fail in the worktree fail at import for lack of `.env` (DATABASE_URL); they pass on main. GFT-8 was updated to read the boon's HP value instead of a hard-coded 6.
- Mobile engine not synced; nothing merged or pushed.

### Lantern e8 redesign (owner "change it", 2026-12-21; BAL-12 to BAL-14)

The fight now has two ways to win: hold both marks at once (as before) or kill the coalgate warden. Hard and nightmare hp scale went 1.20 -> 1.60, and nightmare got an extra early wave (scrapper + slinger at round 2).

| Diff | Before mean / walled | After mean / walled | UB e8 |
|---|---|---|---|
| easy | 92 / 1% | 100 / 0% | 100 |
| medium | 78 / 11% | 98 / 0% | 95 |
| hard | 72 / 22% | 88 / 5% | 82 |
| nightmare | 74 / 22% | 86 / 11% | 63 |

Walled share by class in the party, before -> after. Hard: cleric 29 -> 7, rogue 30 -> 5, sorcerer 26 -> 6, wizard 23 -> 10, barbarian 1 -> 0. Nightmare: cleric 30 -> 16, rogue 24 -> 7, sorcerer 23 -> 16, wizard 28 -> 15, barbarian 0 -> 1.

In plain words: the wall is mostly gone at easy, medium and hard, and hard is close to UB. Nightmare is still too easy (86 against 63). Every way I tried to make it harder (scale 2.0, a 5-round clock, the extra wave) brought walls back for slow parties before it moved the average much, so I stopped at the extra wave. Nightmare stays 2 points under hard, so the order holds, but only just.

#### Nightmare follow-up (owner "try the untried ideas", BAL-15 to BAL-17)

Nightmare only. Easy, medium and hard are as in `87793c9`.

| Try | Nightmare mean / walled |
|---|---|
| start (87793c9) | 86 / 11% |
| second warden instead of the scrapper | 94 / 6% (reverted) |
| slinger on the near mark instead of the runner, round-2 wave kept | 48 / 41% |
| slinger beside the warden instead of the scrapper | 94 / 6% |
| **near-mark slinger, round-2 wave removed (scale 1.60, kept)** | **68 / 11%** |
| same, scale 1.40 | 77 / 7% |
| same, scale 1.50 (fails the difficulty-ordering test: nightmare HP below hard's 1.60) | 74 / 8% |

Walled share by class at the kept setting (before -> after): barbarian 1 -> 14, cleric 16 -> 14, fighter 10 -> 16, ranger 11 -> 8, rogue 7 -> 13, sorcerer 16 -> 3, warlock 9 -> 8, wizard 15 -> 12.

In plain words: the thing that bites is a shooter on the near mark (it pressures the marks, not the path). Nightmare now sits at 68, within 5 of UB e8 nightmare (63), with 11% of builds walled. The walls are now spread across all classes instead of landing on slow parties. Scale 1.50 gave 74 / 8%, but the difficulty-ordering test forbids nightmare HP below hard's 1.60, so 1.60 stays. Party start positions and blockers have no per-difficulty setting, so they would change every difficulty. I did not try them. Closer tiles would only make it easier.

### Moonberry e9 nightmare, second pass (BAL-18 to BAL-20)

150 builds x 50 games per cell, `buildBattery.ts moonberry --encounter e9`, mean win rate. Only `src/campaigns/moonberry.ts` e9 changed. Target 40-48, below hard, UB e8/e9 nightmare about 44.

| Try | Change | Nightmare mean / walled |
|---|---|---|
| start | wave (gate guard) at round 6, scale 1.05 | 33.4 / 13% |
| BAL-18 | nightmare gate-guard wave round 6 -> 7 | 37.6 / 13% |
| BAL-19 | plus nightmare hp scale 1.05 -> 1.00 (equal to hard) | 38.9 / 11% |
| BAL-20 (kept) | plus nightmare roster: moonhook_caller -> lantern_lifter | **41.7 / 13%** |

Hard (unchanged) re-measured at 56.5 / 2% walled, so the order holds: hard 56.5 > nightmare 41.7. tsc clean; `tests/difficultyOrdering` passes. Full vitest: 778 pass; 7 files fail, 6 for the missing DATABASE_URL in the worktree and `exploitResistance` (sponge/melee), which also fails on main (arena, not campaign).

In plain words: the wave timing and the scale each moved the cell only 1 to 4 points; swapping one dangerous enemy for a weak one was the lever that worked. Nightmare is now about 2 points under the UB yardstick (44) and inside the 40-48 target. Mobile engine not synced; nothing merged or pushed.
