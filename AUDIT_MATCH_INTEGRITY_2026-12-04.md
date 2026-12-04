# Audit: server match/turn integrity and release path (T2 + T3)

Date: 2026-12-03 (for the 12-04 review). Read-only: no code changed, no server started, no DB touched.
Repo state audited: `backend` `main` @ `bb30b3a`. Mobile checked out on `set3-qa` at audit time.
Method: read `src/`, `tests/`, `scripts/`, `/Users/timot/Claude/deploy.sh`, the mobile API client; one engine-only
proof script (pure functions, no DB) for finding M1.

Severity scale: **CORRUPT** (wrong data persisted) / **EXPLOIT** / **CRASH** (outage or 500) / **VISIBLE** (player-visible bug) / **NIT**.

Not verified (needs production access, which this audit did not use): the live values of `ROD_ONLINE_ENABLED` and
`REQUIRED_APP_VERSION`, Railway replica count, whether a Railway healthcheck is configured, and how Railway treats a
variable changed with `--skip-deploys` when an old container restarts. Findings that depend on these say so.

---

## Ranked summary

| # | Sev | Finding | Where |
|---|---|---|---|
| M1 | EXPLOIT + CORRUPT | ROD actions then legacy `/turn` on the same turn = act twice (flags reset, burn re-ticks). Proven. | `matchService.ts:151-159`, `turnProcessor.ts:633-656` |
| M2 | CORRUPT | Deadline enforcer completes matches with an unconditional, unlocked UPDATE: can overwrite a finished match's winner or kill a live one | `matchmakingService.ts:99-113` |
| M3 | EXPLOIT | Timeout on a ranked match applies no Elo/XP/analytics/achievements: stalling 72 h dodges every Elo loss | `matchmakingService.ts:108` |
| M4 | EXPLOIT | `POST /matchmaking/challenge` (unused by the app) creates an instant match against any user with no consent, with the challenger's team on both sides; farmable wins, griefing | `matchmakingService.ts:50-60`, `routes/matchmaking.ts:41` |
| M5 | EXPLOIT | Ranked Elo is farmable by two colluding accounts: queue together, one forfeits at turn 1, repeat | `matchService.ts:362-372`, `matchmakingService.ts:62-97` |
| R1 | VISIBLE (all players) | Version gate is strict equality and `deploy.sh` moves it before any store build exists; a failed later step leaves everyone locked out | `versionCheck.ts:9`, `deploy.sh:61-93` |
| R2 | VISIBLE + CORRUPT | While locked out by the gate, turn deadlines keep running; the enforcer forfeits players who cannot submit | `versionCheck.ts` + `matchmakingService.ts:99` |
| M6 | CORRUPT | Matchmaking job (and challenge accept / invite claim) create the match on a different connection than the transaction: a rollback leaves the match but keeps the queue rows, so the pair is matched again | `matchmakingService.ts:81-82`, `challengeService.ts:111,242` |
| M7 | CRASH | Online PvE runs the Fable brain synchronously inside the request and DB transaction: one slow turn (GX-014: 12.9 s) freezes the whole server; any user can trigger it at will | `matchService.ts:532-560` |
| M8 | EXPLOIT | `POST /matches/pve` never checks team ownership: play with (and read) any user's team; unknown id = 500 | `matchService.ts:38-69`, `routes/matches.ts:117` |
| M9 | VISIBLE | Queue rows never expire and keep their old `app_version`: after an update the player shows "in queue" and can never be paired | `matchmakingService.ts:15-34,78` |
| M10 | VISIBLE | Idempotent replay of an action returns `events: []` (roll result lost to the actor); `/end-turn` and a match-ending action are not idempotent | `matchService.ts:218-220` |
| R3 | CORRUPT (release) | `ship` ignores untracked files but `railway up` uploads them: an uncommitted new migration or source file ships | `ship.mjs:54`, `Dockerfile:5` |
| R4 | VISIBLE (release) | `deploy.sh` has no branch check on mobile; it pushes `main` and builds whatever is checked out (today: `set3-qa`) | `deploy.sh:22-32,75` |
| R5 | CRASH (release) | migrate + seed on every boot; a failure in either stops the server from starting; no advisory lock | `package.json:9`, `Dockerfile:17`, `migrate.ts` |
| R6 | NIT | Two migrations numbered 0011: harmless today, dangerous to "fix" by renaming | `src/db/migrations/0011_*` |
| M11-M19 | NIT/VISIBLE | Smaller items (section 4) | |

Test coverage of all of the above: effectively none. See section 6.

---

## 1. Match and turn integrity

### M1. ROD actions followed by a whole-turn submit let a player act twice (EXPLOIT + CORRUPT)

- `src/services/matchService.ts:151-159` (`submitTurn`) passes `match.match_state` straight to `processTurn`.
- `src/game/turnProcessor.ts:633-656` (`processTurn`) never checks `ws.turnContext`. It calls `beginTurnInternal`
  again, which re-applies start-of-turn burn and calls `resetUnitTurnFlags` (`turnProcessor.ts:225-226`), then
  overwrites `turnContext`.
- `beginTurn` (the ROD entry) does guard this (`turnProcessor.ts:696`, "A turn is already in progress"); the legacy
  entry does not. `/turn` is always routed (`routes/matches.ts:32`); only `/action` and `/end-turn` are behind
  `ROD_ONLINE_ENABLED`.

Scenario (needs `ROD_ONLINE_ENABLED=true`, which the shipped client's ROD flow assumes): on my turn I
`POST /matches/:id/action` with a strike. The server rolls and persists the damage. I then `POST /matches/:id/turn`
with `[strike, END_TURN]`. `hasActedThisTurn` was reset, so the strike is accepted and rolled again. Result: two
actions (and two moves) per turn, every turn, in ranked play. Variant: see a miss via `/action`, then re-roll the
same attack via `/turn`. Cooldown abilities are still blocked by their cooldown; basic attacks are not.

Proof (engine only, no DB; `Math.random` pinned): target HP 55 → 42 after `beginTurn`+`applyAction` → 29 after
`processTurn` on that same state, turn ends normally, events `ABILITY_USED, DAMAGE_DEALT, TURN_ENDED`.

Side effect on honest play: none found. The app uses `/turn` only when no ROD action was sent this turn
(`mobile/app/match/[id].tsx:6056-6082`), so rejecting it mid-ROD-turn does not affect the shipped client.

Fix: in `submitTurn`, after the status check, `if (match.match_state.turnContext) throw new TurnValidationError('A turn is already in progress — finish it with end-turn')`.
Also add the same guard in `processTurn` itself only if offline/puzzle callers never pass a state with
`turnContext` (they should not; verify with the battery, since `processTurn` must stay byte-identical for them).

Test: extend `tests/rodEventPersistence.test.ts` (it already has the fake DB): `submitRodAction(seq 0)` then
`submitTurn` with the same action + END_TURN must reject with `TurnValidationError`, and target HP must be unchanged.
Engine-level twin in `tests/rod6Integrity.test.ts`.

### M2. Deadline enforcer overwrites results without a lock or a re-check (CORRUPT)

`src/services/matchmakingService.ts:99-113`. It SELECTs expired active matches, then for each runs
`UPDATE matches SET status='completed', winner_id=$2, completed_at=NOW() WHERE id=$3`: no `FOR UPDATE`, no
`AND status='active'`, no `AND turn_deadline < NOW()`. Inside the loop it awaits `notifyUser` (a push HTTP call), so
later rows are acted on seconds after the SELECT.

Scenarios:
1. Player A (active, 72 h nearly up) submits the winning turn between the enforcer's SELECT and its UPDATE.
   `finalizeMatch` records A as winner and applies Elo; the enforcer then sets `winner_id` to B. The row now says
   B won while `elo_delta_*` and `users.elo` say A won. Leaderboard `win_count` and achievements follow `winner_id`.
2. A submits a normal turn in that window: deadline is extended and B becomes active, then the enforcer completes
   the live match with B as winner (B was "the other player" at SELECT time).
3. `finalizeMatch` and the enforcer both stamp `completed_at`; the second overwrites the first.

Fix: move the timeout into `matchService` as `timeoutMatch(matchId)`: `withTransaction`, `SELECT ... FOR UPDATE`,
re-check `status === 'active' && turn_deadline < now`, compute the winner from the locked row, call
`finalizeMatch(client, match, winnerId)`. The enforcer only lists ids and calls it. This also fixes M3 and M12.

Test: with the fake DB, make the row `completed` (or move its deadline forward) between the enforcer's SELECT and
its write; assert the row is untouched. Second test: an expired ranked match ends with Elo deltas set once.

### M3. Timeouts skip Elo, XP, analytics and achievements (EXPLOIT)

Same function, line 108. A ranked match that ends by timeout gets `status` and `winner_id` only: `elo_delta_*` stay
NULL, `users.elo` is untouched, no `match_analytics` row, `evaluateAchievements` is not called, the loser gets no
push. Scenario: a player who is losing a ranked match stops playing it. After 72 h the match closes and their Elo
is unchanged; the winner gains nothing. Forfeit (`matchService.ts:362`) does apply Elo, so abandoning is strictly
better than forfeiting. Fix and test: as M2 (route through `finalizeMatch`).

### M4. `POST /matchmaking/challenge` is a live, unused, abusable endpoint (EXPLOIT)

`src/routes/matchmaking.ts:41-52` → `sendChallenge` (`matchmakingService.ts:50-60`). The app does not call it (no
reference in `mobile/src` or `mobile/app`; the app uses `/challenges`). It:
- creates an **active match immediately** against any user id, with no acceptance step;
- passes `challengerTeamId` for **both** players (`createMatch(challengerId, opponentId, challengerTeamId, challengerTeamId, ...)`), so the victim plays a copy of the attacker's team;
- has no per-pair or per-user limit beyond the shared 300/min IP limiter.

Scenario: an attacker posts 300 challenges a minute at one user. The victim's match list (`getUserMatches`,
`LIMIT 20` newest) is filled with these, hiding their real matches, and they get a push per match. The attacker
makes one move in each; the victim is then the active player, so 72 h later the enforcer hands the attacker a win in
every one. Those wins count for `pvp_win_count` and win-streak achievements (`achievementService.ts:77-78,87-95`)
and for leaderboard `win_count` (`leaderboardService.ts:59,90`: counts every completed match, ranked or not). The
target can also be the Fable bot user (it is a real `users` row), producing matches nobody will ever move in.

Fix: delete the route and `sendChallenge`. Separately, make leaderboard/achievement win counts ignore unranked or
timed-out matches if those are meant to reflect ladder play (owner call).
Test: `supertest` `POST /matchmaking/challenge` → 404.

### M5. Ranked Elo can be traded by two accounts (EXPLOIT)

`runMatchmakingJob` pairs any two queued players in range with the same `app_version`; `forfeitMatch` applies full
Elo at any point, including before the first move. With a small population two colluding accounts that queue in the
same 30 s window are paired almost every time. One forfeits, the other gains ~16; they re-queue. Nothing limits
repeat pairings or per-pair results.

Fix (owner decision on the rule): no Elo for a match forfeited before N completed turns per side; cap ranked
results that count per opponent pair per day; do not re-pair the same two players within X minutes.
Test: service test that a forfeit at `turn_number = 1` on a ranked match leaves both Elo values unchanged.

### M6. Match creation escapes the transaction that guards it (CORRUPT)

`createMatch` uses the pool-level `query` (`matchService.ts:79`), so its INSERT commits on its own connection.
Callers wrap it in `withTransaction` and expect atomicity:
- `runMatchmakingJob` (`matchmakingService.ts:81-82`): if the queue `DELETE`, the later range `UPDATE` (line 93) or
  the COMMIT fails, the transaction rolls back, the matches already exist, and both players are still queued. The
  next tick (30 s) pairs them again. Note pg does not raise on `COMMIT` of an aborted transaction (it returns
  `ROLLBACK`), and the inner `try/catch` at line 87 swallows the first failing statement, so this path is silent.
- `acceptChallenge` (`challengeService.ts:111`) and `claimInvite` (`:242`): a failure after `createMatch` leaves an
  orphan active match and a still-pending challenge/open invite that can be accepted again.
- Each of these holds one pooled connection while asking for a second (pool max 20): 20 concurrent callers can
  deadlock the pool until the 5 s connect timeout.

Fix: give `createMatch` (and `loadTeamUnitsWithPlacement`) an optional `client` parameter and pass the
transaction's client from all three callers. In the job, do not catch inside the transaction; use a SAVEPOINT per
pair or one transaction per pair.
Test: fake DB where the queue DELETE throws once; assert no match row survives (or that the next run does not
create a second match for the same pair).

### M7. Fable's turn is computed on the request thread inside the transaction (CRASH)

`runFableTurns` (`matchService.ts:532-560`) calls `fableBrain.selectActions` synchronously, up to 20 iterations,
while the request holds a row lock and a pooled connection. Node is single-threaded: for the duration no other
request, poll, health check or cron callback runs. GX-014 measured 12.9 s for one Nightmare turn on a phone.
`POST /matches/pve` has no ownership check and no per-user cap (M8), so one authenticated account can keep the
server frozen by creating Nightmare PvE matches and submitting turns in a loop (300 requests/min allowed).
Reachability from the shipped app is dev-only (GAMEPLAN C20 hides Online Fable behind `__DEV__`), but the route is
public to any logged-in client.

Fix options: gate `/matches/pve` and PvE turn processing behind an env flag that is off in production (the app
plays Fable offline); or move the brain to a worker thread with a time budget; and cap active PvE matches per user.
Test: route test that `/matches/pve` returns 403/501 when the flag is off.

### M8. `/matches/pve` does not check team ownership (EXPLOIT)

`createPveMatch` (`matchService.ts:38-69`) loads `humanTeamId` and `fableTeamId` by id only. Any user can start a
match with another user's team id on either side and read that team's units, placement and customizations from the
returned state. A non-existent id throws a plain `Error` → 500 (and a Sentry event). Overlaps T5; listed here
because it shares the fix with M7.
Fix: require `teams.user_id = req.user.id AND is_active` for `myTeamId`; allow `fableTeamId` only if it is a Fable
roster id or one of the caller's teams. Test: supertest with a foreign team id → 404.

### M9. Queue entries are immortal and version-pinned (VISIBLE)

`enterQueue` (`matchmakingService.ts:15-34`) inserts once; a second insert is a 409. Nothing ever removes a row
except pairing, `DELETE /queue` and account deletion. Pairing requires `p1.app_version === p2.app_version`
(line 78), where `app_version` is whatever the client put in the body (optional; not the `X-App-Version` header).

Scenarios:
1. A player queues on 1.0.122 and closes the app. The gate moves to 1.0.123. Their row stays with `1.0.122`. They
   update; the Play tab reads `GET /matchmaking/queue`, shows them as in queue (`mobile/app/(tabs)/play.tsx:246`),
   and they wait forever: no 1.0.123 player can match a `1.0.122` row. Only leaving and re-entering fixes it. While
   still on the old build they cannot even leave: `DELETE /queue` is behind the gate (426).
2. A player queues and uninstalls. `elo_search_range` grows by 25 every 30 s with no cap
   (`matchmakingService.ts:93`), so within the hour they match anyone, days later, into a ranked match they never
   see. With M3 that costs them nothing; once M3 is fixed it costs Elo.
3. A queued team that later fails to load (unit definition removed) throws inside `createMatch` on every candidate
   pair on every tick, forever (caught and logged at line 87): a poison row and log spam. A soft-deleted team
   (`is_active = FALSE`) is still used.

Fix: `INSERT ... ON CONFLICT (user_id) DO UPDATE SET team_id, elo, elo_search_range, app_version, entered_at`; take
the version from the header; delete rows older than N hours and rows whose `app_version` differs from the current
gate at boot and in the job; cap the range; re-check team ownership/`is_active` at pairing and drop the row on
failure.
Test: job test with a `1.0.122` row and a `1.0.123` row (no pairing, stale row removed); re-enter updates the row.

### M10. Retry semantics on the ROD endpoints (VISIBLE)

`submitRodAction` (`matchService.ts:214-222`):
- A replay (`seq === tc.seq`) returns the stored state with `events: []`. If the first response was lost (15 s
  client timeout), the actor's retry succeeds but carries no roll, no damage events: the client's per-turn event
  list (`rodEventsRef`) is missing that action, so the actor's dice/log/replay skip it. The opponent is unaffected
  (server keeps the events on `turnContext.events`).
- The replay check does not compare the action. A desynced client that sends a different action at an
  already-used seq gets a silent success for an action that was never applied.
- If the lost response was the killing blow, the retry gets 409 "no longer active" instead of the result.
- `seq` restarts at 0 every turn and the request carries no turn number. A delayed duplicate of last turn's seq 0
  that arrives when it is this player's turn again (immediately, in online PvE) is applied as a new action.

`submitRodEndTurn` has no idempotency at all: a retry after a lost response gets 403 (PvP, not your turn) or 422
"No turn in progress" (PvE, Fable already answered). No double end-turn is possible, which is the important part,
but the client must recover by refetching.

Fix: store the last applied action's `{seq, actionHash, events}` on `turnContext` and return those events on a
replay, 409 on a hash mismatch; add `turnNumber` to both request bodies and reject a mismatch; for end-turn, if
`turn_number` has already advanced past the supplied one and the last `turn_history` row is the caller's, return
that row's result. Pairs with T6 (client side).
Test: fake-DB test: action seq 0 twice returns identical events and one roll; seq 0 with a different action → 409;
action with a stale `turnNumber` → 409; end-turn twice → second returns the stored result, state unchanged.

### What holds up

- **Two players submitting at once / double-submit on the same match**: every write path (`submitTurn`,
  `submitRodAction`, `submitRodEndTurn`, `forfeitMatch`) opens a transaction and takes `SELECT ... FOR UPDATE` on
  the match row, then re-reads status and active player from the locked row. Concurrent requests serialize; the
  second sees the first's result. READ COMMITTED is sufficient because all state lives in that one row.
- **Finish + Elo exactly once** on those four paths: guarded by the same lock plus `status !== 'active'`. The only
  writer outside the lock is the enforcer (M2).
- **Client cannot supply rolls**: schema strips unknown fields, the engine rolls with server `Math.random`
  (`rod6Integrity.test.ts` covers this).
- **Turn-history uniqueness**: `UNIQUE (match_id, turn_number)`; turn numbers are strictly increasing, and
  `finalizeMatch` uses `ON CONFLICT DO NOTHING`.
- **Reconnect/resume**: `GET /matches/:id` returns `match_state` including `turnContext` (`seq`, accumulated
  events); the client rehydrates its seq from it (`[id].tsx:2576`). Server side is sound.
- **Matchmaking job overlap**: `FOR UPDATE SKIP LOCKED` makes overlapping ticks or two instances safe against
  double pairing in the normal path (the failure path is M6). A player being in several matches at once is by
  design (comment at `matchmakingService.ts:18`).
- **Rematch**: there is no rematch endpoint on the server; nothing to audit.
- **Late submissions**: no submit path checks `turn_deadline`; a turn is accepted until the enforcer's next
  5-minute tick. Benign. Note `/action` does not extend the deadline (only end-turn does), so a player mid-turn at
  the deadline is forfeited mid-turn.

---

## 2. Version gate

### Exact behaviour today

- `src/middleware/versionCheck.ts`: if `REQUIRED_APP_VERSION` is unset, no gate. Otherwise the request passes only
  if the `X-App-Version` header **string-equals** it. Missing header, older, **or newer** → `426 VERSION_MISMATCH`
  with "Please update to version X".
- Applied to `/matches`, `/matchmaking`, `/challenges` only (`app.ts:64-66`), before auth. Not applied to `/auth`,
  `/users`, `/teams`, `/units`, `/puzzles`, `/achievements`, `/leaderboard`, `/version`.
- Client (`mobile/src/api/client.ts:149-164`): any 426 sets a global "Update Required" block
  (`versionStore.setBlocked`); the player can dismiss it into an "outdated" state and keep offline play.
- QA-hook builds (`EXPO_PUBLIC_QA_HOOKS=1`) answer a 426 by reading `/version` and re-sending with the server's
  own required version in the header. So the gate is a header check only: anyone can pass it with curl. It is a UX
  guard, not a security control, and nothing server-side should rely on it.
- The value is an env var read at process start. Changing it means a Railway variable change, which (per
  `ship.mjs` header) must go through a full rebuild (35 min observed) to avoid the stale-image bug.
- `deploy.sh` order: (1) `npm run ship -- --gate $VERSION` (backend live with the new gate) → (2) mobile preflight
  → (3) iOS build → (4) iOS submit → (5) Android APK build (`preview-android`, not submitted anywhere).

### R1. Failure modes (VISIBLE, all online players)

1. **Every existing install is locked out of online play from step 1** until that user has the new build: iOS after
   TestFlight processing / App Store review and a manual update; Android after the owner distributes the APK by
   hand. Hours at best, days in review.
2. **If step 2, 3, 4 or 5 fails, the gate has already moved** and no build exists. The script's own message says
   "Nothing after that step ran". Rolling the gate back is another full backend ship. Preflight (typecheck, engine
   sync) is the cheapest step and runs after the irreversible one.
3. **A newer client is locked out by an older server** (seen on the RC): equality cannot express "1.0.124 is fine".
4. **R2: deadlines keep running while players are locked out.** A player whose turn it is cannot submit (426);
   their 72 h clock continues; the enforcer then forfeits the match. If review takes longer than the time left on a
   deadline, players lose matches they were never able to play. They still receive "It's your turn" pushes.
5. **In-flight matches change rules under the players.** Seed runs on every boot and upserts all ability/unit
   definitions; the engine reads abilities from the DB on every action. A match started on the old numbers
   continues on the new ones, and a state object written by the old engine is processed by the new one with no
   state version or migration.
6. **Queue rows from the old version** are stranded (M9).
7. `/teams` is not gated: an old client can still save teams against new unit definitions; the server validates,
   so the worst case is a confusing validation error.
8. The skip check in `deploy.sh:51` treats "commit and gate already match" as "nothing to ship", correct, but it
   means the gate can only move together with a backend commit.

### Proposed design (for the owner's revisit; nothing changed now)

Goals: shipping the server must not lock anyone out; raising the floor must be a cheap, separate, reversible act;
a newer client must never be rejected just for being newer.

1. **Range instead of equality.** Two values: `minAppVersion` (hard floor) and optionally `maxAppVersion` (normally
   unset). Compare numerically per segment (`1.0.9 < 1.0.47 < 1.0.123`), not as strings. Below min → 426. Above max
   (if set) → 426 with a different code (`SERVER_BEHIND`) so the client can say "servers are updating" instead of
   "update your app". Missing/unparseable header → 426.
2. **Store the floor in the database, not an env var.** A one-row `app_config` table read with a 30-60 s cache.
   Raising or lowering it is one SQL statement or a small `npm run gate -- --min 1.0.123` script: no rebuild, no
   Railway variable, no stale-image risk, instant rollback.
3. **Release order.** Ship a server that accepts both N-1 and N (min stays at N-1). Build and submit the apps. When
   the store build is actually available (iOS released, APK distributed), raise `minAppVersion` to N. If the server
   change is not backward compatible with N-1 clients, that is a deliberate breaking release and the floor moves
   first, knowingly.
4. **Advertise, do not only block.** `/version` returns `{ minVersion, latestVersion, protocolVersion }`. Client:
   below `minVersion` → block online play; below `latestVersion` → soft "update available" banner, keep playing.
5. **Pair on protocol, not on app version.** Add an integer `ENGINE_PROTOCOL` constant that is bumped only when
   rules or state shape change. Queue rows store it (from the header, not the body); matchmaking pairs equal
   protocol; rows with an older protocol are deleted when the floor moves. Cosmetic app releases then share a
   queue.
6. **Protect in-flight matches when the floor moves.** On raising `minAppVersion`, extend `turn_deadline` of all
   active matches by a grace period (for example +72 h), and have the enforcer skip matches whose active player
   has not been seen on a passing version since the bump (cheap version: just the grace extension).
7. **Stamp matches** with `engine_protocol` at creation so a future breaking change can decide per match (finish on
   old rules, or void without Elo) instead of silently switching rules mid-game.
8. `deploy.sh`: run mobile preflight and the branch checks before the backend ship; drop `--gate` from the ship
   step; print the "raise the floor" command at the end as a manual step.

Tests: unit tests for the comparator (`1.0.9` vs `1.0.47`, equal, newer, garbage, missing); supertest that a newer
client passes, an older one gets 426 with `minVersion` in the body, and `/version`, `/puzzles` stay open; a test
that raising the floor extends active deadlines.

---

## 3. Release path

### R3. Untracked files ship to production (CORRUPT, release)

`scripts/ship.mjs:54` checks `git status --porcelain --untracked-files=no`. `railway up` uploads the working tree
and the Dockerfile does `COPY . .`; `.railwayignore`/`.dockerignore` exclude only `node_modules`, `dist`, `.git`,
`.env*`, logs. Scenario: an agent leaves a new, uncommitted `src/db/migrations/0028_x.sql` (or any new `.ts` under
`src/`) in the tree. `ship` passes its clean check, the file is built into the image, and the migration runs
against production on boot. It is not in git, `/version` reports a clean commit, and the next ship from another
checkout does not contain it. Fix: fail on untracked files under `src/`, `scripts/`, `web/` (or
`git status --porcelain` without the flag, minus an allowlist). Test: none practical; add the check and a comment.

### R4. `deploy.sh` branch handling (VISIBLE, release)

- Mobile: the clean-tree check (`deploy.sh:22`) passes on any branch. `git push origin main` pushes the local
  `main` ref, not `HEAD`. The EAS builds use the checked-out tree. At audit time mobile was on `set3-qa`: running
  the script now would publish a store build from `set3-qa` while pushing an unrelated `main`, and take `VERSION`
  from `set3-qa`'s `app.json`.
- Backend: `ship.mjs:50` only warns when not on `main` and deploys anyway.
Fix: hard-fail unless both repos are on `main` (override flag for deliberate QA builds), and check that mobile
`HEAD` equals what was pushed.

### R5. `npm start` = migrate, then seed, then serve, on every boot (CRASH, release)

`package.json:9` and `Dockerfile:17`: `node dist/db/migrate.js && node dist/db/seed.js && node dist/index.js`.
- **Any failure in migrate or seed keeps the server down**, on every restart, not only on deploys. Seed throws if a
  Fable roster names a unit slug that is missing (`seed.ts:219`), or on any constraint error. A container restart at
  3 am re-runs both. `ship.mjs:151-155` tells the owner "production is UNCHANGED and still serving" on
  `FAILED`/`CRASHED`; that holds for a build failure but is unverified for a container that builds and then
  crash-loops at boot (depends on a Railway healthcheck this audit could not see; there is no `railway.json` in the
  repo). The route has a `/health` endpoint; confirm it is configured as the healthcheck.
- **No migration lock.** `migrate.ts` reads `schema_migrations`, then applies. Two containers booting together
  (replicas > 1, or a restart overlapping a deploy) both try the same file. The second fails on the
  `schema_migrations` primary key and its transaction rolls back, so data is not double-applied, but that container
  exits 1 and restarts. Fix: `SELECT pg_advisory_lock(<const>)` at the start of `runMigrations`.
- **Old code runs against the new schema and new seed data** for the overlap window, and indefinitely if the new
  container migrates/seeds and then fails to start. Migrations must stay additive (expand, then contract in a later
  release). Nothing enforces or documents that.
- **Seed is "code wins" on every boot**: it upserts every status, ability, unit, achievement and Fable roster.
  Good against drift; it also means any hot-fix made directly in the DB is reverted at the next restart, and rule
  changes apply to in-flight matches (R1.5). It never deletes rows for removed slugs.
- One multi-statement migration file per transaction is fine; a migration containing `CREATE INDEX CONCURRENTLY`
  would fail inside it (note for future authors).
Fix (minimal): advisory lock; keep migrate on boot; move seed behind "only when the seed hash changed" or make it a
ship step; document expand/contract. Test: a unit test that loads the migrations directory and asserts filenames
are unique, sorted, match `^\d{4}_`, and that numeric prefixes are unique except the grandfathered `0011`.

### R6. Two migrations numbered 0011 (NIT, with a trap)

`0011_cleanup_damage_types_status_effects.sql` and `0011_queue_app_version.sql`. The runner keys on the full
filename and sorts lexically (`cleanup` before `queue`), so order is deterministic and both are recorded as applied.
No production problem. **Do not rename either file**: the runner would see a new filename and re-run it. The queue
one is idempotent (`ADD COLUMN IF NOT EXISTS`); the cleanup one re-runs data UPDATE/DELETEs on definitions (seed
would then overwrite most of it, but it is not something to do by accident). Guard with the uniqueness test above
and a one-line comment in `migrate.ts`.

### Other release notes

- `ship.mjs` sets `REQUIRED_APP_VERSION` (with `--skip-deploys`) before `railway up`. If the build then fails, the
  variable has changed while the old container still runs with the old value. Whether a later restart of that old
  deployment picks up the new value is unverified; if it does, the gate moves with old code and no new app.
- `ship.mjs` handles "still building" and "reverted" well; the settle check is sound.
- Rate limiters are in-memory: they reset on every deploy/restart and are per-process.

---

## 4. Rate limits and auth on these endpoints

- **Auth**: every `/matches`, `/matchmaking`, `/challenges` route is behind `requireAuth` (router-level). Participant
  checks are present on read and write paths (`getMatch`, `getMatchWithPlayers`, `getTurnEventsSince`, all submit
  paths, forfeit). Gaps: M8 (PvE team ownership), M4 (challenge without consent). `submitTurn` relies on the engine
  for the "is it your turn" check and returns 422 rather than 403; fine.
- **M11 (NIT/CRASH-lite)**: `:id` is never validated as a UUID. `GET /matches/abc` reaches Postgres, which raises
  `22P02`, which becomes a 500 and a Sentry event. Fix: `z.string().uuid()` on `req.params.id` in a router `param`
  handler → 404. Test: supertest `GET /matches/not-a-uuid` → 404.
- **Rate limits**: one `apiLimiter` instance (300 requests/min) is shared by all API routers and keyed by IP
  (`app.ts:52,61-72`; `trust proxy 1`). There is no per-user limit and no per-endpoint limit on match creation,
  turn submission, queue entry or forfeit. Consequences: (a) players behind one NAT/carrier IP share one budget
  with their polling; (b) 300/min is far above what the expensive endpoints should allow (M7: each PvE turn can be
  seconds of CPU; M4: 300 unsolicited matches/min). Fix: key the limiter by `req.user.id` after auth for gated
  routers, and add small dedicated limiters: `/matches/pve` (for example 10/hour), `/matchmaking/queue` POST
  (10/min), `/matches/:id/forfeit` (10/min), `/matches/:id/turn|action|end-turn` (60/min per user).
- Version gate runs before auth, so an unauthenticated old client gets 426, not 401. Acceptable.

### Smaller findings

- **M12 (VISIBLE)**: no push is sent when a match ends normally. `finalizeMatch` never calls `notifyUser`; the
  loser of a turn-submit or forfeit finds out by polling. The enforcer notifies the winner only.
- **M13 (NIT)**: pushes are scheduled with `setImmediate` inside the transaction (`matchService.ts:186,355`,
  `matchmakingService.ts:85`). If the COMMIT fails, the push still goes out.
- **M14 (NIT)**: Elo floor is not applied. `calculateElo` computes `Math.max(100, ...)` for `newLoserElo`, but
  `finalizeMatch` uses only the delta (`elo = elo + $1`, `matchService.ts:427-428`). `eloService.test.ts` "Elo
  floor is 100" passes while the stored value can go below 100. Fix: `GREATEST(100, elo + $1)`.
- **M15 (NIT)**: `account_level` is computed from an XP value read earlier without a lock
  (`matchService.ts:431-434`); two matches finishing together for one user can store a stale level. Fix: compute in
  SQL: `account_level = floor((account_xp + $1) / 200) + 1`.
- **M16 (NIT/CRASH-lite)**: `finalizeMatch` updates the two `users` rows in p1-then-p2 order. Two ranked matches
  between the same two players with seats swapped, finishing concurrently, can deadlock (Postgres aborts one with
  `40P01` → 500, turn rolled back, retry works). Fix: update in sorted id order, or one statement.
- **M17 (NIT)**: with `winnerId === null`, `loserId` resolves to player one (`matchService.ts:413`) and is written
  to `match_analytics`. Only matters if a draw is possible (`checkWinCondition` can return a null winner).
- **M18 (NIT)**: the first deadline uses `TURN_DEADLINE_HOURS`; every later one is a hardcoded 72
  (`matchService.ts:179,348`).
- **M19 (NIT, perf)**: `getUserMatches` selects `m.*` including `match_state` and `last_turn_events` for 20 rows on
  every Play-tab poll; only summary columns are returned to the client. Also `loadAbilityMap` re-reads the whole
  `ability_definitions` table on every action.
- Abandoned online PvE matches are completed by the enforcer with Fable as winner and a push addressed to the bot
  user (no tokens; harmless) and count in the human's `match_count`.

---

## 5. Suggested fix order (O-FIX on a branch, owner ships)

1. M1 (one guard + test). Smallest change, worst hole.
2. M2 + M3 + M12 together: `timeoutMatch` through `finalizeMatch` under lock.
3. M4: delete the route. M8 + M7: ownership check, flag PvE off in production.
4. M6: thread `client` through `createMatch`.
5. M9: queue upsert, expiry, header version.
6. R3 + R4 + preflight-before-ship in the scripts (no server change).
7. M10 with T6 (needs both sides).
8. Gate redesign (section 2) and M5 rule: owner decisions.

## 6. Test coverage today

| Area | Existing tests | Gap |
|---|---|---|
| ROD engine contract | `rod3Endpoints`, `rod6Integrity`, `rodEquivalence` (pure engine; seq logic is re-stated in the test, not exercised through the service) | service-level seq/replay, M1, M10 |
| ROD service | `rodEventPersistence` (one happy path with a fake DB) | match-over via action, PvE branch, errors |
| Whole-turn HTTP | `httpMatchFlow` (PvE create, turn, 422, 403, forfeit) | PvP, ranked, Elo, double submit |
| `finalizeMatch` / Elo application | none (`eloService.test` tests the pure math only) | exactly-once, ranked vs unranked, floor |
| Deadline enforcer | none | M2, M3 |
| Matchmaking job | none (`matchmakingService.test` only checks error class names and a mock) | pairing, version split, M6, M9 |
| Version gate middleware | none | equality today; comparator later |
| Migrations / boot | none | filename uniqueness (R6), lock |
| Rate limits | none | per-user keys |

The fake-DB pattern in `tests/rodEventPersistence.test.ts` and `tests/httpMatchFlow.test.ts` is enough to cover
M1, M2, M3, M6, M9 and M10 without a database.
