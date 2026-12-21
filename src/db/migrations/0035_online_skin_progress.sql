-- Online skin earning (mobile DECISIONS MODEL-9). One row per human player per finished ONLINE
-- (PvP) match: who they played, which classes were on their team, how the match ended.
-- AI (is_pve), puzzle and campaign matches never write a row. The earning rule (what counts,
-- how many matches per skin) is applied when the row is READ (src/services/skinEarnService.ts),
-- so the owner can change the rule without a data migration. Additive and boot-safe.
CREATE TABLE IF NOT EXISTS online_match_credits (
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id     UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  opponent_id  UUID NOT NULL,
  class_slugs  TEXT[] NOT NULL DEFAULT '{}',
  turn_count   INTEGER NOT NULL DEFAULT 0,
  ended_by     TEXT NOT NULL CHECK (ended_by IN ('play', 'forfeit')),
  won          BOOLEAN NOT NULL DEFAULT FALSE,
  finished_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, match_id)
);
CREATE INDEX IF NOT EXISTS idx_online_match_credits_user ON online_match_credits (user_id, finished_at);
