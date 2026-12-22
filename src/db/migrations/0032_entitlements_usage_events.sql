-- Store-agnostic ownership record + anonymous usage counters (mobile docs/agents/PURCHASES.md,
-- docs/agents/USAGE_COUNTERS.md). Additive and boot-safe: IF NOT EXISTS everywhere.

-- What an account owns. One row per (account, product). A store purchase, a restore, a QA grant
-- or a tester gift all land here; revoked_at is set on a refund instead of deleting the row.
CREATE TABLE IF NOT EXISTS entitlements (
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id     TEXT NOT NULL CHECK (char_length(product_id) BETWEEN 1 AND 64),
  source         TEXT NOT NULL CHECK (source IN ('apple', 'google', 'revenuecat', 'qa', 'gift')),
  store_txn_id   TEXT,
  granted_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at     TIMESTAMPTZ,
  PRIMARY KEY (user_id, product_id)
);
-- A store transaction can only ever be credited to one account.
CREATE UNIQUE INDEX IF NOT EXISTS idx_entitlements_store_txn
  ON entitlements (source, store_txn_id) WHERE store_txn_id IS NOT NULL;

-- Anonymous counters. NO user id, NO IP, NO device id: install_id is a random id the app
-- makes on first open and drops when the player opts out.
CREATE TABLE IF NOT EXISTS usage_events (
  id           BIGSERIAL PRIMARY KEY,
  install_id   TEXT NOT NULL CHECK (char_length(install_id) BETWEEN 8 AND 64),
  event        TEXT NOT NULL CHECK (char_length(event) BETWEEN 1 AND 48),
  props        JSONB NOT NULL DEFAULT '{}'::jsonb,
  app_version  TEXT,
  platform     TEXT,
  occurred_at  TIMESTAMPTZ NOT NULL,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_usage_events_event_time ON usage_events (event, occurred_at);
