# backend — agent instructions (Edenmar server + game engine)

Node/TypeScript/Express server for **Edenmar** (called "Dungeon Combat" before 2026-09-26). `src/` is also the game engine:
`../mobile/engine` is a generated copy of it. The full agent guide, current state and doc map are in
**`../mobile/AGENTS.md` "START HERE"** — read that first; its hard rules apply here too. The sister game's server is
`../5ebackend` (separate rules, do not mix).

## Hard rules for this repo

1. **Never start this server locally** (`npm run dev`, `npm start`) and **never run `npm run migrate` or `npm run seed`**:
   `.env` points at the PRODUCTION database. Tests (`npx vitest run`) and `npx tsc --noEmit` are safe and need no server.
2. **Never deploy or push:** no `npm run deploy`, `npm run ship`, `npm run deploy:raw`, `railway up`, `git push`, and never
   `/Users/timot/Claude/deploy.sh`. The owner deploys. Commit locally only.
   **Branches (one rule, 2026-12-01):** work on **`main`**, always. The owner's `npm run ship` pushes `HEAD` to GitHub
   **`master`** (the GitHub default branch; remote name `standalone`) and deploys with `railway up`; a deploy is confirmed by
   `/version`'s `commit`. GitHub's `main` branch is a stale leftover (deletion pending the owner): never compare against it,
   never push to it. Do not use or recreate a local `master` branch.
3. Never touch `.env`, secrets, Railway variables, DNS or any external account.
4. After ANY change under `src/` that is engine, campaign or puzzle code: `cd ../mobile && npm run sync-engine` before
   committing mobile, or the app's offline engine drifts from the server.
5. Before committing: `npx tsc --noEmit` and `npx vitest run` here (and in `../mobile` if the change is engine-adjacent).
6. `src/game/rulebook.ts` is the single source of truth for rules. Every rule id needs a check in `src/game/rulebookSpec.ts`
   (a meta-test fails otherwise). Add the rule and its check in the same commit.
7. `buildInfo.json` is stamped by the deploy script. Do not edit or commit it by hand.

## Where things are

| Task | Read |
|---|---|
| Launch plan, task board | `../mobile/GAMEPLAN.md` (Protocol + Standing Rules) |
| Campaign content | `../mobile/CAMPAIGNS.md`, `../mobile/CAMPAIGN_BEATS.md`; code in `src/campaigns/` |
| Campaign balance | `BALANCE_STAGE2_PLAN.md` (operating doc; skill `balance`), `BALANCE_PROCESS_V2.md` |
| Encounter mechanics | `ENCOUNTER_SPEC.md` |
| Website / smart links / support form | `WEBSITE.md`; code in `web/` |
| Deploy troubleshooting (owner-run) | a deploy is confirmed by `/version`'s `commit`, never by `requiredVersion` |

Older balance notes (`AC_REWORK.md`, `REBALANCE_2026-08.md`, `*_BALANCE_NOTES.md`, `GATE1_PROPOSAL.md`) are history: read them
only when the operating doc sends you there. `README.md` is the original setup guide; its "Local Development Setup" must NOT
be followed against the checked-in `.env` (rule 1).
