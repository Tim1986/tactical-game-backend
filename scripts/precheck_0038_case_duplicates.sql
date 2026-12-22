-- READ-ONLY pre-check for migration 0038_users_lower_unique.sql.
-- Lists usernames and emails that collide when lower-cased. Zero rows = safe to
-- deploy 0038. Any rows: the migration would fail; the owner decides how to
-- resolve them (rename / merge / leave) before deploying.
SELECT 'username' AS field, LOWER(username) AS value, COUNT(*) AS n,
       ARRAY_AGG(id ORDER BY created_at) AS user_ids,
       ARRAY_AGG(deleted_at IS NOT NULL ORDER BY created_at) AS deleted
  FROM users GROUP BY LOWER(username) HAVING COUNT(*) > 1
UNION ALL
SELECT 'email', LOWER(email), COUNT(*),
       ARRAY_AGG(id ORDER BY created_at),
       ARRAY_AGG(deleted_at IS NOT NULL ORDER BY created_at)
  FROM users GROUP BY LOWER(email) HAVING COUNT(*) > 1
ORDER BY field, value;
