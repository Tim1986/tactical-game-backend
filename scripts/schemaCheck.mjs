#!/usr/bin/env node
/**
 * Real-schema check for every SQL statement in src/.
 *
 * The unit tests use a fake DB, so a missing column or bad cast only shows up
 * in production. This script extracts every SQL string passed to query(...),
 * client.query(...) or q(...) (string literals, template literals, same-file
 * string consts) and runs PREPARE against a real Postgres with all migrations
 * applied, so Postgres resolves every table, column, type and cast.
 *
 * Usage (scratch DB ONLY, never production):
 *   SCHEMA_CHECK_DATABASE_URL=postgres://postgres@localhost:55432/sc node scripts/schemaCheck.mjs [--migrate]
 * --migrate applies src/db/migrations/*.sql first (empty DB expected).
 * Refuses any host other than localhost unless --allow-remote. Exit 1 on any failure.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.SCHEMA_CHECK_DATABASE_URL;
if (!url) { console.error('Set SCHEMA_CHECK_DATABASE_URL to a scratch Postgres.'); process.exit(2); }
const host = new URL(url).hostname;
if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(host) && !process.argv.includes('--allow-remote')) {
  console.error(`Refusing non-local host ${host}.`); process.exit(2);
}

const QUERY_FNS = new Set(['query', 'q']);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['migrations', '__tests__', 'ai'].includes(e.name)) walk(p, out); }
    else if (/\.ts$/.test(e.name) && e.name !== 'migrate.ts' && !/\.(test|spec)\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Render SQL text. `$${expr}` becomes a positional param ($99, renumbered);
 *  other substitutions resolve from same-file string consts when possible. */
function render(node, consts, depth = 0) {
  if (depth > 10) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isIdentifier(node) && consts.has(node.text)) return render(consts.get(node.text), consts, depth + 1);
  if (ts.isParenthesizedExpression(node)) return render(node.expression, consts, depth + 1);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const a = render(node.left, consts, depth + 1), b = render(node.right, consts, depth + 1);
    return a == null || b == null ? null : a + b;
  }
  if (ts.isTemplateExpression(node)) {
    let s = node.head.text;
    for (const span of node.templateSpans) {
      if (s.endsWith('$')) s += '99';
      else {
        const v = render(span.expression, consts, depth + 1);
        if (v == null) return null;
        s += v;
      }
      s += span.literal.text;
    }
    return s;
  }
  return null;
}

function renumber(sql) {
  let max = 0;
  for (const m of sql.matchAll(/\$(\d+)/g)) if (m[1] !== '99') max = Math.max(max, +m[1]);
  return sql.replace(/\$99\b/g, () => `$${++max}`);
}

const statements = [];
const skipped = [];
for (const file of walk(path.join(root, 'src'))) {
  const src = fs.readFileSync(file, 'utf8');
  if (!/\b(query|q)\(/.test(src)) continue;
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
  const consts = new Map();
  const visitConsts = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer &&
        (ts.isStringLiteral(n.initializer) || ts.isTemplateExpression(n.initializer) ||
         ts.isNoSubstitutionTemplateLiteral(n.initializer) || ts.isBinaryExpression(n.initializer))) {
      consts.set(n.name.text, n.initializer);
    }
    ts.forEachChild(n, visitConsts);
  };
  visitConsts(sf);
  const visit = (n) => {
    if (ts.isCallExpression(n) && n.arguments.length) {
      const c = n.expression;
      const name = ts.isIdentifier(c) ? c.text : ts.isPropertyAccessExpression(c) ? c.name.text : null;
      if (name && QUERY_FNS.has(name)) {
        const arg = n.arguments[0];
        const loc = `${path.relative(root, file)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
        const sql = render(arg, consts);
        if (sql == null) skipped.push(`${loc}  (${arg.getText().slice(0, 60)})`);
        else if (/^\s*(select|insert|update|delete|with)\b/i.test(sql)) statements.push({ loc, sql: renumber(sql) });
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

// Statements assembled at runtime that the extractor cannot see. Keep in sync.
const EXTRA = [
  { loc: 'src/services/authService.ts deactivatePushToken (all filters)',
    sql: 'UPDATE push_tokens SET is_active = FALSE, updated_at = NOW() WHERE token = $1 AND user_id = $2 AND updated_at <= $3::timestamptz' },
];

const client = new pg.Client({ connectionString: url });
await client.connect();
if (process.argv.includes('--migrate')) {
  const dir = path.join(root, 'src/db/migrations');
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await client.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  }
}

let fail = 0, i = 0;
for (const s of [...statements, ...EXTRA]) {
  try {
    await client.query(`PREPARE schema_check_${++i} AS ${s.sql}`);
    await client.query(`DEALLOCATE schema_check_${i}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${s.loc}\n  ${e.message}\n  ${s.sql.replace(/\s+/g, ' ').trim().slice(0, 300)}\n`);
  }
}
await client.end();
console.log(`${i} statements prepared, ${fail} failed, ${skipped.length} not statically resolvable:`);
for (const s of skipped) console.log(`  skip ${s}`);
process.exit(fail ? 1 : 0);
