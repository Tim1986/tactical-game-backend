# Edenmar load test

Plain Node 18+ (built-in `fetch`), no k6, no paid services. Never point it at production:
`run.mjs` and `seed.mjs` hard-refuse `dungeoncombat.org`, `edenmargame.com`, any `*.railway.app` / `*.rlwy.net` host
(staging on Railway included; use a local copy or a non-Railway staging host) and anything with "prod" in the hostname.

## Files
- `run.mjs`: ramps N virtual players (stepped) until p95 / p99 / error-rate thresholds trip. Writes `results-<ts>.json` (gitignored) with per-endpoint p50/p95/p99.
- `seed.mjs`: creates `lt_user_0..N-1` (+ default team) directly in a **local** Postgres. Other hosts need `--allow-host <host>`.
- `mock-server.mjs`: localhost-only fake API for a dry run of the harness.
- `guard.mjs`: the production-host refusal.

## Traffic model (per player, turn-based think times)
login, `/teams`, `/users/me`, `/puzzles/me`, then loops: 45% match (3 polls of `GET /matches/:id` 2-5s apart, ROD `POST /action`, `POST /end-turn`),
15% daily puzzle (fetch, 20-60s solve, `POST /puzzles/sync`), 12% leaderboard, 15% matchmaking (join, 3 status polls, leave),
13% challenges (list, 30% issue one). 5-15s menu time between activities; token refresh every ~2 min.
Errors = 5xx, 429 and timeouts. 4xx on game moves (no real match, not your turn) is expected and not counted.
`--think-scale 0.1` compresses think times to push harder per VU.

## Running against a throwaway local copy
1. Throwaway Postgres (separate port so it can't collide with anything real):
   `docker run --rm -d --name edenmar-lt -e POSTGRES_PASSWORD=lt -p 5433:5432 -c max_connections=100 postgres:16`
   (`-c` goes after the image: `postgres:16 -c max_connections=100`)
2. A **test env file, never the repo's `.env`**, e.g. `loadtest/.env.loadtest` (do not commit):
   `DATABASE_URL=postgres://postgres:lt@localhost:5433/postgres`, `NODE_ENV=development`, dummy JWT secrets,
   no Resend/push keys, and `RATE_LIMIT_AUTH_MAX=100000`, `RATE_LIMIT_API_MAX=100000` (all VUs share one IP).
   Note the global limiter in `src/app.ts` is hardcoded at 600 req/min per IP; expect 429s above that unless you
   relax it in a local-only build. A 429 wall is the limiter, not capacity.
3. Migrate + seed reference data with that env loaded (e.g. `env $(cat loadtest/.env.loadtest | xargs) npm run migrate`, then the repo seed),
   start the server the same way (`env $(...) npm start`).
4. `node loadtest/seed.mjs --db postgres://postgres:lt@localhost:5433/postgres --count 500`
5. `node loadtest/run.mjs --target http://localhost:3000 --users 500 --start 10 --step 20 --max 400 --stage-secs 60`
   Thresholds: `--p95-ms 800 --p99-ms 2000 --err-rate 0.02`. Send `--app-version` matching the server's minimum if needed.
6. `docker stop edenmar-lt` when done (container is `--rm`, data goes with it).

## What to watch while it ramps
- **DB pool = 20** (`src/db/pool.ts` `max: 20`). Once 20 queries are in flight others queue inside node-postgres: p95 climbs with flat CPU.
  `SELECT count(*), state FROM pg_stat_activity GROUP BY state;` on the test DB.
- **Postgres `max_connections`** (`SHOW max_connections;`): pool 20 x server instances + migrations/psql must stay under it.
- **Server CPU and memory**: `docker stats` / `top -pid <node pid>`; watch RSS growth across stages (leaks) and event-loop saturation (CPU ~100% of one core).
- **Postgres CPU / slow queries**: `docker stats edenmar-lt`, `pg_stat_statements` if enabled.
- Login is bcrypt-heavy (12 rounds in the real register path): login bursts at stage start show up as CPU spikes.
