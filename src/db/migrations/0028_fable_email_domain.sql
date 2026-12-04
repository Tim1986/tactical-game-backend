-- Move the Fable bot off dungeoncombat.game (owner is letting that domain lapse; anyone who
-- re-registers it could receive password-reset mail for this account). Owner-held domain instead.
UPDATE users SET email = 'fable@edenmargame.com'
WHERE id = '00000000-0000-0000-0000-000000000001' AND email = 'fable@dungeoncombat.game'
  AND NOT EXISTS (SELECT 1 FROM users WHERE email = 'fable@edenmargame.com');
