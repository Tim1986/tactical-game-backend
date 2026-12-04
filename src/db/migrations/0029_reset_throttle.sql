-- Audit S2: per-account password reset throttle.
ALTER TABLE password_reset_codes ADD COLUMN IF NOT EXISTS request_count INT NOT NULL DEFAULT 0;
ALTER TABLE password_reset_codes ADD COLUMN IF NOT EXISTS window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE password_reset_codes ADD COLUMN IF NOT EXISTS failed_total INT NOT NULL DEFAULT 0;
ALTER TABLE password_reset_codes ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
