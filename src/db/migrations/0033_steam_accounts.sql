-- Steam sign-in link (STEAM_AUTH.md). FILE ONLY: not run. Depends on 0032_entitlements_usage_events.sql
-- from the unmerged `commerce` branch (entitlements table); merge commerce first.
-- Additive and boot-safe.

-- One Steam account <-> one Edenmar account. steam_id is the 64-bit SteamID as decimal text.
CREATE TABLE IF NOT EXISTS steam_accounts (
  steam_id      TEXT PRIMARY KEY CHECK (steam_id ~ '^[0-9]{17}$'),
  user_id       UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  linked_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Let entitlements record Steam as a source.
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('apple', 'google', 'revenuecat', 'qa', 'gift', 'steam'));
