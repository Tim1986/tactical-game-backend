# Security audit: own code, second pass (Edenmar)

Date 2026-12-04. Read-only. Scope: `backend/` (branch `main`, bb30b3a) and `mobile/` (branch `main`, v1.0.123).
Previous own-code pass: `SECURITY_AUDIT.md` (2026-07-26). Dependencies: `mobile/SECURITY_REVIEW_2026-12-02.md`.
Match/turn integrity is covered in `AUDIT_MATCH_INTEGRITY_2026-12-04.md` (M1-M19); only its two authorization
holes are repeated here. "Harden" = branch `harden-1204-server` (not on `main`, so not in production).

Nothing was run against the server or database. Claims marked **(verify)** rest on behaviour I could not
execute here.

## Ranked summary

| # | Sev | Finding | Where | On harden? |
|---|-----|---------|-------|-----------|
| A1 | High | `POST /matchmaking/challenge` creates a live match against any user id with no consent (= M4) | `src/routes/matchmaking.ts:41`, `src/services/matchmakingService.ts` `sendChallenge` | Fixed (route deleted) |
| A2 | High | `POST /matches/pve` never checks team ownership: read and play any user's team (= M8) | `src/services/matchService.ts:38-69` | Fixed |
| S1 | Medium-High (conditional) | Fable bot account can be taken over by password reset if `dungeoncombat.game` is not owned | `src/db/migrations/0012_pve.sql:8`, `src/services/authService.ts:278` | No |
| S2 | Medium | Password reset: 6-digit code, no per-account throttle, attempts reset on re-request; also burns the Resend quota | `src/services/authService.ts:265-331` | No |
| S3 | Medium | Express 4 does not catch async handler errors: requests hang. Malformed JSON gives a 500 that logs the raw body and is not rate limited | `src/app.ts:50`, `src/middleware/errorHandler.ts:13`, every `throw err` in `src/routes/*` | Only `/matches/:id` |
| S4 | Medium | QA flag can reach a store build through the shell environment; nothing in `deploy.sh` or `eas.json` prevents it | `deploy.sh:90,108`, `mobile/eas.json:32-35`, `mobile/src/qa/qaFlag.ts:8` | n/a |
| S5 | Medium-Low | Username squatting: `deleted_<id>` blocks a victim's account deletion; case variants and reserved names allow impersonation | `src/services/userService.ts:142`, `src/routes/auth.ts:16-21`, `0001_initial_schema.sql:17-18` | No |
| S6 | Medium-Low | `POST /leaderboard/refresh` is open to every user; its INSERT is built by string interpolation | `src/routes/leaderboard.ts:16`, `src/services/leaderboardService.ts:102-109` | No |
| S7 | Low | Refresh tokens are not rotated and logout revokes nothing; access tokens stay valid 15 min after deletion or reset | `src/services/authService.ts:214-258`, `src/middleware/auth.ts:25` | No |
| S8 | Low **(verify)** | Sentry may attach request bodies and headers to error events | `src/observability/sentry.ts:23` | No |
| S9 | Low | Push tokens: kept after logout, unbounded per user, reassignable | `src/services/authService.ts:347-362`, `src/routes/auth.ts:36-39` | No |
| S10 | Low | Rate limiting: `/auth` budget (20 per 15 min per IP) is shared with refresh and push-token; no per-account login lockout; website requests behind Cloudflare may key on the edge IP **(verify)** | `src/app.ts:24,51-52,60` | No |
| S11 | Low | Account enumeration: register conflict message, timing on login and forgot-password | `src/services/authService.ts:63-68,184-192,278-299` | No |
| S12 | Low | No email verification: an address can be registered by someone who does not own it | `src/services/authService.ts:58` | No |
| S13 | Low | `/puzzles/sync` accepts any `puzzleId` string: unbounded junk rows per user | `src/routes/puzzles.ts:21` | No |
| S14 | Low | Non-UUID path ids reach Postgres on `/users/:id/profile`, `/teams/:id`, `/challenges/:id/*` | `src/routes/users.ts:100`, `teams.ts`, `challenges.ts` | No (matches only) |
| S15 | Info | Small items: localhost CORS origin in production, tokens in logs, keystore backup in the project folder, local `.env` points at production | see section 3 | No |

Suggested order: merge harden (A1, A2), then S1 (one migration + two guards), S3 (one wrapper + one handler),
S2, S4 (three lines), S5, S6. The rest can wait for a quiet week.

---

## 1. Findings

### A1. Match against any user without consent (High; fixed on harden)
`POST /matchmaking/challenge {teamId, opponentId}` calls `sendChallenge`, which creates an **active** match
immediately, with the caller's team on both sides. The app does not use this route.
- Exploit: any logged-in user loops over user ids (visible in match and challenge payloads) and creates up to
  300 matches a minute against a victim. The victim's match list fills up and each match times out as a loss
  if the victim is the active player.
- Fix: delete the route and `sendChallenge` (done on harden, M4). Ship harden.
- Test: `POST /matchmaking/challenge` answers 404 (harden has it in `tests/httpMatchFlow.test.ts`).

### A2. PvE match with another user's team (High; fixed on harden)
`createPveMatch` loads `myTeamId` and `fableTeamId` by id only.
- Exploit: user A receives a challenge from B. `GET /challenges` returns B's `teamId`. A posts
  `/matches/pve {myTeamId: <own>, fableTeamId: <B's team>}` and the response `state` shows B's units,
  placement and loadouts before A accepts. A can also play as B's team.
- Fix: ownership check on both ids unless the id is a Fable roster (done on harden, M8). Also consider not
  returning `teamId` for received challenges; the client does not need it.
- Test: PvE create with a foreign team id answers 404 (present on harden).

### S1. Fable bot account takeover by password reset (Medium-High, conditional)
The bot user is seeded with email `fable@dungeoncombat.game` and a non-bcrypt password string, so login
fails. But `requestPasswordReset` treats it like any account: it stores a code and mails it to that address.
The project's verified domains are `dungeoncombat.org` and `edenmargame.com`; I could not confirm who owns
`dungeoncombat.game`.
- Exploit (if the domain is unregistered or lapses): register it, receive mail, `POST /auth/forgot-password`
  for the bot address, reset the password, log in as Fable. Fable is player two of every online PvE match, so
  the attacker can list and read them (`GET /matches`), submit turns or forfeit for Fable, rename the bot,
  or `DELETE /users/me`, which forfeits every active PvE match and deactivates all Fable roster teams
  (online PvE creation then fails for everyone).
- Even if the domain is owned today, a real mailbox should never be a route into a system account.
- Fix: (1) migration: set the bot's email to `fable@bot.invalid`; (2) in `login`, `requestPasswordReset`,
  `resetPassword` and `refresh`, return the generic failure for `FABLE_PLAYER_ID`; (3) same guard for the
  dev account `claude_test` if it exists in production.
- Test: `requestPasswordReset('<bot email>')` writes no row in `password_reset_codes` and sends no mail;
  `issueTokenPair` is never reachable for `FABLE_PLAYER_ID` through any `/auth` route.

### S2. Password reset can be brute-forced and abused (Medium)
The code has 1,000,000 values. Protection is 5 attempts per code and the shared 20-per-15-min IP limiter.
`requestPasswordReset` has no cooldown and sets `attempts = 0` every time (`authService.ts:294`).
- Exploit 1 (takeover): repeat "request a code, try 5 guesses". One IP manages about 16 guesses per 15
  minutes; a few thousand rotating IPs reach a useful success chance against a known email within a day.
  There is no per-account ceiling at all. The attempt check is also read-then-write (`:322` vs `:329`), so
  parallel requests get more than 5 guesses per code.
- Exploit 2 (quota and mail bombing): one IP can trigger 1,920 reset emails a day to a victim. That exhausts
  the Resend plan, and once sending fails the code is still stored (failure is swallowed by design), so
  exploit 1 continues with no warning email reaching the victim. Reset mail and the support form stop working.
- Fix: per-account throttle in `requestPasswordReset` (reuse the live code if `created_at` is under 60 s old;
  at most 5 requests per account per day); do not reset `attempts` on re-request inside the window; count
  failures atomically (`UPDATE ... SET attempts = attempts + 1 WHERE attempts < 5 RETURNING`); lock resets for
  the account for 24 h after 15 failed guesses; consider an 8-character alphanumeric code.
- Test: 6 `forgot-password` calls in a minute send one email; 6th wrong guess fails even with the right code;
  20 parallel wrong guesses increment `attempts` to at most 5.

### S3. Async errors are not handled by Express 4; malformed JSON is a logged 500 (Medium)
`express` is 4.22.2 and there is no async wrapper (`express-async-errors` or similar). All route handlers are
`async` and re-throw unknown errors.
- Effect 1: a thrown error in a handler never reaches `errorHandler`. The request gets no response (the app
  waits its 15 s timeout), the process logs "UNHANDLED REJECTION" and sends a Sentry event. Triggers a user
  controls: any non-UUID id (S14), a Postgres unique-violation race on register, a deleted team in a
  challenge. 300 a minute per IP of these burns the Sentry quota and leaves sockets open.
- Effect 2: `express.json` (`app.ts:50`) runs before the rate limiters. Invalid JSON goes to `errorHandler`,
  which answers 500, sends a Sentry event, and logs `err`. body-parser puts the raw request text in
  `err.body`, and pino serialises extra error fields, so up to 100 kB of request body per call lands in the
  Railway logs, including a password if the request was a login. No auth and no rate limit apply.
- Fix: wrap handlers (`express-async-errors` import in `app.ts`, or a 5-line `wrap(fn)`), or move to
  Express 5. In `errorHandler`: answer 400 for `err.type === 'entity.parse.failed'` and 413 for
  `entity.too.large`, without Sentry and without logging `err.body`. Mount a coarse global limiter before
  `express.json`.
- Test (supertest, no DB): `POST /auth/login` with body `{bad` answers 400 and the logger was not called
  with a `body` field; a route that throws answers 500 within 1 s.

### S4. QA hooks can be compiled into a store build (Medium)
`QA_HOOKS` is `process.env.EXPO_PUBLIC_QA_HOOKS === '1'`, inlined by Metro. `eas.json` sets it only on
`development` and `preview-android-arm64`; `production` (iOS) and `preview-android` (the shipped APK) do not
set it. That part is correct. The gap: both store builds run with `eas build --local` (`deploy.sh:90,108`),
which inherits the shell environment, and `DEVICE_TEST_PROCEDURE.md:38` tells the operator to set
`EXPO_PUBLIC_QA_HOOKS=1` in the shell for QA builds. If that variable (or `EXPO_PUBLIC_ANIMTEST`) is still
exported, or a `mobile/.env` appears, the store build gets the QA routes (`dungeoncombat://qa/scenario/<id>`,
`/qa/purge`, `/animtest`), `[qa]` logcat state dumps, and the 426 bypass. **(verify: profile env does not
override an unset key; I did not run a build.)**
- Impact if it happens: QA deep links open in a public build and the "Update Required" screen never shows.
  Note the 426 gate is not a security control in any case: it trusts the `X-App-Version` header, which any
  HTTP client can set.
- Fix: in `eas.json` add `"EXPO_PUBLIC_QA_HOOKS": "0", "EXPO_PUBLIC_ANIMTEST": "0"` to `production`,
  `preview` and `preview-android`; in `deploy.sh` add `unset EXPO_PUBLIC_QA_HOOKS EXPO_PUBLIC_ANIMTEST
  EXPO_PUBLIC_QA_PX_CHECKER` and fail if `mobile/.env*` defines them.
- Test: a vitest that reads `eas.json` and asserts the three store profiles pin both flags to `"0"`; a
  `deploy.sh` dry-run check that exits non-zero when the variable is exported.

### S5. Username squatting and impersonation (Medium-Low)
- Deletion block: `deleteAccount` renames the user to `deleted_<first 12 hex of id>`
  (`userService.ts:142`). That string matches the registration regex. User ids are public (match and
  challenge payloads). An attacker registers or renames to `deleted_<victim prefix>`; the victim's deletion
  then hits the unique index. The active matches are already forfeited at that point, the transaction rolls
  back, and (per S3) the request hangs. The victim cannot delete the account.
- Case variants: `username` and `email` are case-sensitive `TEXT UNIQUE`. `Alice` and `alice` can both
  exist; `issueChallenge` matches with `LOWER()` and takes the first row, so a challenge can go to the
  wrong one. `A@x.com` and `a@x.com` are separate accounts.
- Reserved names: `fable`, `FABLE`, `Edenmar`, `Support`, `admin` are all registrable.
- Fix: unique indexes on `LOWER(username)` and `LOWER(email)` (check for existing collisions first);
  lower-case email on register, login and reset; reject usernames starting with `deleted_` and a reserved
  list, case-insensitively, in `RegisterSchema` and `UpdateMeSchema`; or use a character the regex forbids
  for anonymised names (`deleted-...`).
- Test: registering `deleted_abc` or `FABLE` answers 422; registering `alice` after `Alice` answers 409;
  deleting an account succeeds when another user tried to take its tombstone name.

### S6. Leaderboard refresh is public and builds SQL by hand (Medium-Low)
`POST /leaderboard/refresh` ("admin use / cron") only needs a login. Each call runs a full
users-join-matches aggregate and inserts 10 rows. The INSERT concatenates values
(`leaderboardService.ts:102-109`); the earlier audit's "no interpolated SQL" statement missed this.
- Exploit: 300 calls a minute keeps a heavy query running and grows `leaderboard_snapshots` without limit.
  Injection is not possible today only because usernames are limited to `[a-zA-Z0-9_]` and quotes are
  doubled; that protection lives in a different file.
- Fix: remove the route (the daily cron already calls the function) and use a parameterised
  `INSERT ... SELECT` in one statement.
- Test: `POST /leaderboard/refresh` answers 404; a unit test passes a username containing `'` through the
  function against a mocked `query` and asserts it arrives as a parameter.

### S7. Token lifetime and revocation (Low)
- `refresh` returns a new pair but the old refresh token stays valid for its full 30 days (the mobile
  comment at `src/api/client.ts:38` says they are single-use; they are not). `logout` is a no-op on the
  server. A copied refresh token works until the user changes password or calls logout-all.
- `requireAuth` checks only the signature, so an access token works for up to 15 minutes after account
  deletion, password reset or logout-all (it can still create teams, invites, queue entries).
- Fix: on logout, bump `token_version` (or store a per-device token id and delete it); put `tokenVersion`
  in the access token and compare it in `requireAuth` using a small in-memory cache; reject deleted users in
  `refresh`.
- Test: refresh with a token from before logout answers 401; a request with a pre-deletion access token
  answers 401.

### S8. Sentry event contents (Low, verify)
`Sentry.init` (backend, `@sentry/node` 10.70) sets no `beforeSend`. The SDK's HTTP integration can attach
the request URL, headers and JSON body to events raised during a request. An error on `/auth/login`,
`/auth/reset-password` or `/api/support` could therefore carry a password, reset code, or a support
sender's name and email to Sentry. `sendDefaultPii` is off (good), and Sentry's server-side scrubber
usually masks `password` keys, but that is not a guarantee.
- Fix: `beforeSend(event) { delete event.request?.data; delete event.request?.cookies; delete
  event.request?.headers; return event; }`, or `httpIntegration({ maxIncomingRequestBodySize: 'none' })`.
- Test: unit test of the `beforeSend` function; then trigger one test error in staging and read the event.
- Mobile (`app/_layout.tsx:35`): no `setUser`, tracing off, DSN is a public key. Fine.

### S9. Push tokens (Low)
- Logout does not deactivate the device's token, so the device keeps receiving that account's pushes
  ("<name> has challenged you") until another account logs in on it.
- `PushTokenSchema.token` has no maximum length or format check and there is no cap per user; `ON CONFLICT
  (token)` moves a token to whoever submits it (needs knowledge of the token).
- Fix: `DELETE /auth/push-token` called by the app on logout; validate with `Expo.isExpoPushToken`, max 200
  chars, max 10 active tokens per user.
- Test: after logout, `push_tokens` has no active row for that token; a 5,000-char token answers 422.

### S10. Rate limiting (Low)
- `/auth` has one budget of 20 per 15 min per IP that also counts `/auth/refresh`, `/auth/push-token` and
  `/auth/logout`. Several players on one mobile-carrier or office IP can lock each other out of login.
  Fix: separate limiters; strict one for login, register, forgot and reset; looser for refresh and push-token.
- No per-account lockout on login: a distributed guesser is limited only per IP. Fix: count failures per
  account (for example 10 per hour, then a delay).
- `trust proxy 1` is right for the Railway hostname the app uses. Requests that arrive through Cloudflare
  on the website domain add a hop, so `req.ip` may be a Cloudflare edge address and all visitors share the
  support form's 8-per-hour budget **(verify with one request and a log line)**. Fix if confirmed: key web
  limiters on `CF-Connecting-IP` only when the peer is a Cloudflare range, or set the trusted hop count per
  host.
- Per-user limits on expensive routes: see the match audit, section 4.

### S11. Account enumeration (Low)
Register answers "Username or email is already taken". Login returns early when the user does not exist
(no bcrypt), and forgot-password does a bcrypt hash plus a Resend call only for existing accounts, so
response time reveals existence. Fix: run a dummy `bcrypt.compare` on the miss path; make
`requestPasswordReset` fire-and-forget after the lookup. Test: timing difference under 50 ms in a unit test
with mocked mail.

### S12. No email verification (Low)
Anyone can register with an address they do not own. The owner of the address cannot register but can take
the account with forgot-password. Typo addresses make reset impossible. Accept for now, or add a
verification mail later (the task brief listed email verification; no such flow exists in the code).

### S13. Puzzle sync accepts arbitrary ids (Low)
`puzzleId` is any 1-64 character string and stats are client-reported. A user can only affect their own
rows, but can insert up to 500 new rows per request without limit. Fix: check `puzzleId` against the known
puzzle list (`src/puzzles/index.ts`). Test: unknown id answers 400.

### S14. Path ids not validated (Low)
`/users/:id/profile`, `/teams/:id`, `/challenges/:id/accept|decline` pass the raw string to a `uuid` column.
Postgres raises 22P02 and S3 turns that into a hung request and a Sentry event. Harden fixed this for
`/matches/:id` only. Fix: the same `router.param('id', ...)` guard on the other three routers.
Test: `GET /users/abc/profile` answers 404.

## 2. Authorization matrix (user A against user B's data)

| Resource | Result |
|----------|--------|
| Profile `/users/me` (read, rename, delete) | Own id from the token only. Fine. |
| `/users/:id/profile` | Public by design: id, username, elo, level. No email. Fine. |
| Teams (list, create, update, delete) | Every query has `user_id = $token`. Fine. |
| Team used in queue, challenge, invite, accept, claim | Ownership checked. Fine. |
| Team used in `/matches/pve` | **Not checked on main (A2).** |
| Matches (read, turn, action, end-turn, events, history, forfeit) | Participant check on every path. Fine. |
| Match creation against a user | **`/matchmaking/challenge` on main (A1).** Other paths need consent. |
| Challenges accept/decline | Opponent-only. Fine. Received challenges expose the challenger's `teamId` (feeds A2). |
| Invites | 72-bit token, auth required, self-claim blocked, row lock on claim. Fine. |
| Puzzles, achievements | Token user only. Fine. |
| Campaigns, guest mode | Client-side only; no server surface. A guest has no tokens. Fine. |
| Admin/debug | `/auth/dev-login` is 404 unless `NODE_ENV=development` (Dockerfile pins production). `/leaderboard/refresh` is open (S6). `/version` shows commit and branch (acceptable). No other admin routes exist. |

## 3. Small items (Info)

- CORS allowlist contains `http://localhost:8081` in production (`app.ts:48`). Auth is by bearer token, not
  cookies, so CORS is not a boundary here; drop it outside development for tidiness.
- Invite tokens and Expo push tokens are written to info logs (`challengeService.ts:190,257`,
  `notificationService.ts:90`). Log a prefix or hash.
- Support form: `name` and `topic` can contain line breaks and go into the mail subject (`email.ts:116`).
  Resend takes JSON, so header injection is unlikely; strip control characters anyway.
- `mobile/@...bak.jks` (signing keystore backup) sits in the project root. It is git-ignored and was never
  committed, but it is not in `.easignore`, so a cloud EAS build would upload it. Move it out of the repo.
- `backend/.env` on this machine holds the production database URL and has no `NODE_ENV`, so a local
  `npm run dev` runs with dev-login enabled against production data. Local only, but one mistake away from
  writing to production; use a separate dev database or set a read-only role.
- `API_PREFIXES` in `app.ts:74` omits `/puzzles`: an unknown puzzle path returns the HTML 404, not JSON.
- `deleteAccount` leaves the user's `challenges`, `challenge_invites`, `puzzle_solves` and
  `user_achievements` rows in place. Not PII, but the privacy page should match.

## 4. Checked and fine

- Secrets: no keys, tokens, private keys or connection strings in either repo's tracked files or history; `.env` ignored; JWT secrets are 64 chars and distinct; the only committed identifiers are the public Sentry DSN and the App Store app id.
- App bundle: only `EXPO_PUBLIC_QA_HOOKS`, `EXPO_PUBLIC_ANIMTEST`, `EXPO_PUBLIC_QA_PX_CHECKER` are inlined; no secrets.
- JWT: separate secrets for access and refresh, expiry enforced, HS256 with library defaults, payload carries only id and username.
- Passwords: bcrypt cost 12; reset codes hashed; password change bumps `token_version`.
- SQL: all statements parameterised except S6.
- Input validation: zod on every body-taking route; 100 kB body limit; turn schema bounded.
- XSS, smart links `/l/:kind/:token`: token restricted to `[A-Za-z0-9_-]{1,64}`, all output escaped, per-response nonce CSP, values enter the script through `JSON.stringify`, `Referrer-Policy: no-referrer` from helmet.
- XSS, website: `site.js` uses `innerHTML` only with constants; form status uses `textContent`; site CSP is `script-src 'self'`.
- XSS, emails: support fields HTML-escaped; reset mail contains only a numeric code; the form can only mail the support inbox (no open relay); honeypot and 8-per-hour limiter present.
- Invite deep link (`/invite/[token]`): shows the challenger and requires a tap to accept; no action on open. Pending token is stored only until login.
- Puzzle and other deep links: read-only navigation; `solved` param only changes a highlight.
- QA routes (`/qa/scenario`, `/qa/purge`, `/animtest`): redirect home unless the flag is compiled in (see S4 for the build-side gap). QA scenarios create offline matches only.
- Guest mode: local flag, fixed local identity, no tokens, no push registration, no server calls that succeed.
- Token storage on device: `expo-secure-store` (Keychain/Keystore); `localStorage` only on the web dev build.
- Push notification tap: navigates to a match id; the server still enforces participation.
- Mobile Sentry: errors only, no user identity attached.
- helmet defaults (HSTS, nosniff, frame-ancestors none); `.well-known` files served only when configured.
- Fable bot login: stored password is not a bcrypt hash, so `login` always fails (reset is the gap, S1).
