/**
 * Support unlink (STEAM_AUTH.md "Support: unlink"). OWNER ONLY, by hand, against the database in DATABASE_URL:
 *   npx tsx scripts/steam-unlink.ts <17-digit steamid>          (dry run: shows the linked account)
 *   npx tsx scripts/steam-unlink.ts <17-digit steamid> --yes    (removes the link)
 * Removes the steam_accounts row and that account's steam-sourced unlock; the account, its progress and other grants stay.
 * Never run by an agent.
 */
import { query } from '../src/db/pool.js';
import { steamRepo } from '../src/db/steamRepo.js';
import { supportUnlinkSteam } from '../src/services/steamAuth.js';

const [steamId, flag] = process.argv.slice(2);
if (!steamId || !/^\d{17}$/.test(steamId)) { console.error('usage: steam-unlink.ts <17-digit steamid> [--yes]'); process.exit(2); }
const { rows } = await query<{ user_id: string; username: string; email: string }>(
  'SELECT s.user_id, u.username, u.email FROM steam_accounts s JOIN users u ON u.id = s.user_id WHERE s.steam_id = $1', [steamId]);
if (!rows[0]) { console.log(`steamid ${steamId} is not linked to any account.`); process.exit(0); }
console.log(`steamid ${steamId} -> user ${rows[0].user_id} (${rows[0].username}, ${rows[0].email})`);
if (flag !== '--yes') { console.log('Dry run. Add --yes to unlink.'); process.exit(0); }
const was = await supportUnlinkSteam(steamId, steamRepo);
console.log(was ? `Unlinked from ${was}.` : 'Already unlinked.');
process.exit(0);
