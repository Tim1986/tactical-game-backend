-- Campaign progress on the account (AUD-A22, mobile docs/agents/AUTONOMOUS_WORK_LIST_2026-12-22.md #2).
-- FILE ONLY: not run by the agent that wrote it; applied by the boot migrator on the next deploy.
-- One row per account. data = the merged progress document (src/services/campaignProgress.ts):
-- completions per campaign + difficulty, campaign achievements, reward skins, local trophies.
-- Never in-progress runs. Merge is additive (union / earliest unlock), so rows only grow.
-- Additive and boot-safe; the routes stay 404 until CAMPAIGN_PROGRESS_SYNC=1.
CREATE TABLE IF NOT EXISTS campaign_progress (
  user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data       JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
