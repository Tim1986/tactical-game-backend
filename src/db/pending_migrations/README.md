# Pending migrations (NOT run at boot)

Files here are held back on purpose. `npm start` only runs `src/db/migrations/`.

- `0038_users_lower_unique.sql`: case-insensitive unique username/email. It FAILS if production already has
  case-duplicate rows, which would break the deploy at boot. Owner: run `scripts/precheck_0038_case_duplicates.sql`
  (read-only) first; if it returns no rows, `git mv` this file into `src/db/migrations/` and deploy.
