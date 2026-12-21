-- Launch-news email list (double opt-in). Written 2026-12-21; NOT yet applied.
-- The owner runs migrations. Feature is behind LAUNCH_NEWS_ENABLED (default off).
CREATE TABLE IF NOT EXISTS launch_signups (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email            TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'unsubscribed')),
  source           TEXT NOT NULL DEFAULT 'site',
  confirm_token    TEXT NOT NULL UNIQUE,
  unsubscribe_token TEXT NOT NULL UNIQUE,
  consent_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),   -- when the visitor submitted the form
  confirmed_at     TIMESTAMPTZ,                          -- when they clicked the email link
  unsubscribed_at  TIMESTAMPTZ,
  last_confirm_sent_at TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One row per address, case-insensitive.
CREATE UNIQUE INDEX IF NOT EXISTS idx_launch_signups_email ON launch_signups (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_launch_signups_status ON launch_signups (status);
