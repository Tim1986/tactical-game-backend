#!/usr/bin/env node
// Seed N load-test accounts (lt_user_0..N-1, password from LT_PASSWORD) each with a default team.
// Usage: node loadtest/seed.mjs --db postgres://postgres:pw@localhost:5433/edenmar_lt --count 200
// Only accepts localhost / 127.0.0.1 DB hosts unless --allow-host <host> names a staging DB explicitly.
import { assertSafeHost } from './guard.mjs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../package.json', import.meta.url));
const pg = require('pg'); const bcrypt = require('bcryptjs');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const dbUrl = arg('--db');
const count = Number(arg('--count', '100'));
const allow = arg('--allow-host');
const password = process.env.LT_PASSWORD || 'loadtest-pass-123';
const u = assertSafeHost(dbUrl, '--db (Postgres URL)');
if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname) && u.hostname !== allow) {
  console.error(`REFUSED: DB host ${u.hostname} is not local. Pass --allow-host ${u.hostname} if it is a throwaway staging DB.`);
  process.exit(3);
}
if (process.env.DATABASE_URL && process.env.DATABASE_URL === dbUrl && !allow) console.warn('note: --db equals DATABASE_URL in your env; make sure that is a test DB.');

const client = new pg.Client({ connectionString: dbUrl });
await client.connect();
const hash = await bcrypt.hash(password, 4); // low rounds: seeding speed only; login still verifies
const units = await client.query(`SELECT id FROM unit_definitions WHERE slug = ANY($1)`, [['fighter', 'barbarian', 'ranger', 'rogue']]);
if (units.rowCount < 4) { console.error('unit_definitions missing default slugs: run migrations + seed on this test DB first'); process.exit(1); }
const unitIds = JSON.stringify(units.rows.map((r) => r.id));
let made = 0;
for (let i = 0; i < count; i++) {
  const name = `lt_user_${i}`;
  const r = await client.query(
    `INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING RETURNING id`, [name, `${name}@loadtest.invalid`, hash]);
  if (r.rowCount) { await client.query(`INSERT INTO teams (user_id, name, unit_ids) VALUES ($1, 'Default Team', $2)`, [r.rows[0].id, unitIds]); made++; }
}
console.log(`seeded ${made} new accounts (${count - made} already existed). password: $LT_PASSWORD or default`);
await client.end();
