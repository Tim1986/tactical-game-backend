-- Steam refund re-check (P1-4, AUDIT_STEAM_GAMEPLAN_2026-12-22). FILE ONLY: not run.
-- Depends on 0032 (entitlements) and 0033 (steam source). Additive and boot-safe.
-- checked_at = last time Valve confirmed ownership of a steam-sourced grant; NULL = never (re-checked on next read).
ALTER TABLE entitlements ADD COLUMN IF NOT EXISTS checked_at TIMESTAMPTZ;
