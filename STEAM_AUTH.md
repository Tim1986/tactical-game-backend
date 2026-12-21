# Steam sign-in + Steam purchase unlock (branch `steamauth`, not merged)

Plan: `../mobile/STEAM_PLAN.md` (cross-play, cross-unlock). Status: server code + tests only. Flag OFF by default.

## Route
`POST /auth/steam`  body `{ "ticket": "<hex>" }` (auth rate limiter, like login)
- 404 unless `STEAM_AUTH_ENABLED=1`. 503 `STEAM_NOT_CONFIGURED` if `STEAM_APP_ID` / `STEAM_PUBLISHER_KEY` missing.
- 422 bad ticket shape; 401 `STEAM_TICKET_REJECTED` (Valve says no, or publisher-banned); 503 `STEAM_UNAVAILABLE`.
- 200 (existing link) / 201 (new account): `{ user, tokens: { accessToken, refreshToken }, created, ownsGame }`.
  Tokens are the normal pair; `/auth/refresh` etc. work unchanged.

Server steps: `ISteamUserAuth/AuthenticateUserTicket/v1` (identity `edenmar`) -> find `steam_accounts` row or create a
user (`Steam_NNNNNN`, undeliverable `steam_<id>@steam.edenmar.invalid`, random password, default team) -> 
`ISteamUser/CheckAppOwnership/v4`: owns it (not family-shared) = grant `full_unlock` source `steam`; not owned =
revoke only the steam-sourced grant (refund); Valve outage = sign in, change nothing.

Code: `src/services/steamAuth.ts`, `src/db/steamRepo.ts`, route in `src/routes/auth.ts`, test `tests/steamAuth.test.ts`.
Migration `src/db/migrations/0033_steam_accounts.sql` (FILE ONLY, not run) needs `0032` from the unmerged `commerce`
branch: entitlements are NOT on main. Product id `full_unlock` per mobile PURCHASES.md (the commerce test uses
`full_version` as a sample string; align).

## Env (Railway, owner only)
`STEAM_AUTH_ENABLED=1`, `STEAM_APP_ID` (real app id; 480 Spacewar for dev tests only), `STEAM_PUBLISHER_KEY`
(Steamworks > Users & Permissions > Manage Groups > Web API key; partner.steam-api.com only accepts publisher keys).

## Client stub plan (Electron + steamworks.js)
1. Main process: `const client = require('steamworks.js').init(APP_ID)`; on failure (Steam not running) show
   "Start Steam" and stop.
2. `const t = await client.auth.getAuthTicketForWebApi('edenmar')` (identity must match the server);
   `ticketHex = t.getBytes().toString('hex')`. (Older `getSessionTicket()` tickets work without identity; use the
   WebApi call.)
3. Expose via preload IPC `steam.getTicketHex()`; renderer POSTs `/auth/steam`, stores tokens like email login.
4. Sign in on every launch (refreshes the entitlement sync); call `t.cancel()` after the response.
5. "Link Steam" button (signed-in email account): get a fresh ticket, POST `/auth/steam/link` with the Bearer token.

## Linking: buy once, play everywhere
`POST /auth/steam/link` (Bearer token + `{ ticket }`) -> `{ steamId, merged, ownsGame }`.
- steamid unlinked: linked to this user. Same steamid already on this user: no-op success.
- steamid on an auto-created `Steam_` account with the placeholder email and no matches: the link and its live
  entitlements move to this user (one transaction); the empty account is left unlinked, not deleted.
- steamid on a real account: 409 `STEAM_ALREADY_LINKED`. This user already has another steamid: 409 `ACCOUNT_HAS_OTHER_STEAM`.
- Ownership is re-synced onto this user afterwards.

Phone side (the reverse story): the phone signs in with email + password as today. A Steam-first player has no
usable email/password (placeholder address), so to play on phone they: sign up / log in on the phone with email,
then on Steam log into that same email account and press Link Steam (merges the empty Steam_ account into it).
After that both devices use the same account and `GET /entitlements` returns `full_unlock` on the phone too.
Not built: letting a Steam-first account add an email + password in place (would avoid the merge step).
