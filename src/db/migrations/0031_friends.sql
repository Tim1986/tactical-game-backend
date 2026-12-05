-- Friends list (mobile/FRIENDS_DESIGN.md section 4). Additive and boot-safe:
-- every statement is IF NOT EXISTS / idempotent; ADD COLUMN with a constant
-- default is a metadata-only change. 0030 is skipped on purpose (see the doc).

CREATE TABLE IF NOT EXISTS friendships (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nickname   TEXT CHECK (nickname IS NULL OR char_length(nickname) BETWEEN 1 AND 24),
  note       TEXT CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, friend_id),
  CHECK (user_id <> friend_id)
);
CREATE INDEX IF NOT EXISTS idx_friendships_friend ON friendships (friend_id);

CREATE TABLE IF NOT EXISTS friend_requests (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','accepted','declined','cancelled','expired')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at  TIMESTAMPTZ,
  expires_at   TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  CHECK (from_user_id <> to_user_id)
);
-- At most ONE pending request per pair, whichever way it points.
CREATE UNIQUE INDEX IF NOT EXISTS uq_friend_requests_pair_pending
  ON friend_requests (LEAST(from_user_id, to_user_id), GREATEST(from_user_id, to_user_id))
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_friend_requests_to   ON friend_requests (to_user_id, status);
CREATE INDEX IF NOT EXISTS idx_friend_requests_from ON friend_requests (from_user_id, status);

CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_id);

ALTER TABLE users ADD COLUMN IF NOT EXISTS show_online           BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS allow_friend_requests BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS challenge_policy      TEXT    NOT NULL DEFAULT 'everyone'
  CHECK (challenge_policy IN ('everyone','friends'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS friend_link_token TEXT UNIQUE;

-- Gap 4: LOWER(username) lookups. Not unique: prod never checked for case dupes.
CREATE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));

-- Challenges can be cancelled by the sender. The inline CHECK from 0004 has a
-- Postgres-generated name that was never verified against production, so drop
-- every CHECK on challenges that mentions status by catalog lookup, whatever
-- its name, then add the widened one. Idempotent on re-run.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'challenges'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE challenges DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE challenges ADD CONSTRAINT challenges_status_check
  CHECK (status IN ('pending','accepted','declined','expired','cancelled'));
