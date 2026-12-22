-- AUD-A29: case-insensitive uniqueness for username and email.
-- Every lookup already compares LOWER(...) = LOWER(...); the original UNIQUE
-- constraints are case-sensitive, so "Tim" and "tim" could both register in a
-- race between the existence check and the INSERT. These indexes close that and
-- also serve the LOWER() lookups.
--
-- PRE-CHECK BEFORE DEPLOYING: this migration FAILS if production already holds
-- rows that differ only by case. Run the read-only query in
-- scripts/precheck_0038_case_duplicates.sql first; it must return zero rows.
-- Resolving any duplicates is an owner decision (not done here).
CREATE UNIQUE INDEX IF NOT EXISTS uniq_users_username_lower ON users (LOWER(username));
CREATE UNIQUE INDEX IF NOT EXISTS uniq_users_email_lower    ON users (LOWER(email));
