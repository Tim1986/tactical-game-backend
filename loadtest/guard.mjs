// Shared production guard. Refuses any host that could be production.
const BLOCKED = [/dungeoncombat\.org$/i, /edenmargame\.com$/i, /\.railway\.app$/i, /\.up\.railway\.app$/i, /\.rlwy\.net$/i];
export function assertSafeHost(raw, what) {
  if (!raw) { console.error(`REFUSED: ${what} is required.`); process.exit(2); }
  let u; try { u = new URL(raw); } catch { console.error(`REFUSED: ${what} is not a valid URL: ${raw}`); process.exit(2); }
  const host = u.hostname.toLowerCase();
  if (BLOCKED.some((re) => re.test(host)) || /prod/i.test(host)) {
    console.error(`REFUSED: ${host} looks like production. Load tests and seeding only run against local/staging copies.`);
    process.exit(3);
  }
  return u;
}
