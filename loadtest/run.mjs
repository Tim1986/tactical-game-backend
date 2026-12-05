#!/usr/bin/env node
// Edenmar load test: N virtual players with turn-based think times, stepped ramp until thresholds trip.
// node loadtest/run.mjs --target http://localhost:3000 [--start 10 --step 10 --max 300 --stage-secs 60]
//   [--p95-ms 800 --p99-ms 2000 --err-rate 0.02] [--think-scale 1] [--app-version 1.0.123]
import { assertSafeHost } from './guard.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const target = assertSafeHost(arg('--target'), '--target').origin;
const cfg = {
  start: +arg('--start', 10), step: +arg('--step', 10), max: +arg('--max', 300), stageSecs: +arg('--stage-secs', 60),
  p95: +arg('--p95-ms', 800), p99: +arg('--p99-ms', 2000), errRate: +arg('--err-rate', 0.02),
  think: +arg('--think-scale', 1), appVersion: arg('--app-version', '99.0.0'),
  password: process.env.LT_PASSWORD || 'loadtest-pass-123', users: +arg('--users', 1000), timeoutMs: +arg('--timeout-ms', 10000),
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * cfg.think));
const rnd = (a, b) => a + Math.random() * (b - a);
let stats; const resetStats = () => (stats = { lat: {}, all: [], ok: 0, err: 0, codes: {} });
resetStats();

async function req(name, method, path, { token, body } = {}) {
  const t0 = performance.now(); let status = 0, json = null;
  try {
    const r = await fetch(target + path, {
      method, signal: AbortSignal.timeout(cfg.timeoutMs),
      headers: { 'content-type': 'application/json', 'x-app-version': cfg.appVersion, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    status = r.status; json = await r.json().catch(() => null);
  } catch { status = 0; }
  const ms = performance.now() - t0;
  (stats.lat[name] ||= []).push(ms); stats.all.push(ms);
  // 4xx on game moves (illegal action, not your turn, 404 empty queue) are normal; count 5xx, 429, timeouts as errors.
  const bad = status === 0 || status >= 500 || status === 429;
  bad ? stats.err++ : stats.ok++; stats.codes[status] = (stats.codes[status] || 0) + 1;
  return { status, data: json?.data };
}

async function player(i, stopAt) {
  const s = { user: `lt_user_${i % cfg.users}` };
  const login = await req('login', 'POST', '/auth/login', { body: { usernameOrEmail: s.user, password: cfg.password } });
  s.access = login.data?.accessToken ?? login.data?.tokens?.accessToken; s.refresh = login.data?.refreshToken ?? login.data?.tokens?.refreshToken;
  const t = { token: s.access };
  const teams = await req('teams', 'GET', '/teams', t); s.teamId = (Array.isArray(teams.data) ? teams.data : teams.data?.teams)?.[0]?.id;
  await req('users_me', 'GET', '/users/me', t);
  await req('puzzles_me', 'GET', '/puzzles/me', t);
  let lastRefresh = Date.now();
  while (Date.now() < stopAt) {
    if (Date.now() - lastRefresh > 120_000 * cfg.think && s.refresh) {
      const r = await req('refresh', 'POST', '/auth/refresh', { body: { refreshToken: s.refresh } });
      t.token = r.data?.accessToken ?? t.token; s.refresh = r.data?.refreshToken ?? s.refresh; lastRefresh = Date.now();
    }
    const roll = Math.random();
    if (roll < 0.45) { // in a match: poll state, act, end turn
      const list = await req('matches_list', 'GET', '/matches', t);
      const m = (Array.isArray(list.data) ? list.data : list.data?.matches)?.[0];
      const id = m?.id || '00000000-0000-4000-8000-000000000000';
      for (let k = 0; k < 3; k++) { await req('match_poll', 'GET', `/matches/${id}`, t); await sleep(rnd(2000, 5000)); }
      await req('rod_action', 'POST', `/matches/${id}/action`, { ...t, body: { action: { type: 'END_TURN' }, seq: Math.floor(Math.random() * 50) } });
      await sleep(rnd(1000, 3000));
      await req('end_turn', 'POST', `/matches/${id}/end-turn`, { ...t, body: {} });
    } else if (roll < 0.6) { // daily puzzle
      await req('puzzles_me', 'GET', '/puzzles/me', t); await sleep(rnd(20000, 60000));
      const day = new Date().toISOString().slice(0, 10);
      await req('puzzles_sync', 'POST', '/puzzles/sync', { ...t, body: { solves: [{ puzzleId: `p${i % 50}`, attempts: 1 + (i % 3), stars: 3, solvedOnAttempt: 1, dailyDates: [day] }] } });
    } else if (roll < 0.72) {
      await req('leaderboard', 'GET', '/leaderboard', t);
    } else if (roll < 0.87 && s.teamId) { // queue then give up
      await req('mm_join', 'POST', '/matchmaking/queue', { ...t, body: { teamId: s.teamId, appVersion: cfg.appVersion } });
      for (let k = 0; k < 3; k++) { await sleep(rnd(3000, 5000)); await req('mm_status', 'GET', '/matchmaking/queue', t); }
      await req('mm_leave', 'DELETE', '/matchmaking/queue', t);
    } else {
      await req('challenges_list', 'GET', '/challenges', t);
      if (s.teamId && Math.random() < 0.3)
        await req('challenge_issue', 'POST', '/challenges', { ...t, body: { opponentUsername: `lt_user_${(i + 1) % cfg.users}`, teamId: s.teamId } });
    }
    await sleep(rnd(5000, 15000)); // menu / reading time between activities
  }
}

const pct = (arr, p) => { if (!arr.length) return 0; const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]; };
console.log(`target ${target}  ramp ${cfg.start}..${cfg.max} step ${cfg.step}, ${cfg.stageSecs}s/stage; trip at p95>${cfg.p95}ms p99>${cfg.p99}ms err>${cfg.errRate * 100}%`);
console.log('VUs  reqs  rps    p50   p95   p99   err%   codes');
let tripped = null, results = [];
for (let n = cfg.start; n <= cfg.max; n += cfg.step) {
  resetStats(); const t0 = Date.now(); const stopAt = t0 + cfg.stageSecs * 1000;
  // stagger arrivals over the first 20% of the stage
  await Promise.all(Array.from({ length: n }, (_, i) => new Promise((r) => setTimeout(r, Math.random() * cfg.stageSecs * 200)).then(() => player(i, stopAt))));
  const secs = (Date.now() - t0) / 1000, total = stats.ok + stats.err, er = total ? stats.err / total : 0;
  const row = { vus: n, reqs: total, rps: total / secs, p50: pct(stats.all, 50), p95: pct(stats.all, 95), p99: pct(stats.all, 99), err: er,
    perEndpoint: Object.fromEntries(Object.entries(stats.lat).map(([k, v]) => [k, { n: v.length, p50: Math.round(pct(v, 50)), p95: Math.round(pct(v, 95)), p99: Math.round(pct(v, 99)) }])), codes: stats.codes };
  results.push(row);
  console.log(`${String(n).padEnd(4)} ${String(total).padEnd(5)} ${row.rps.toFixed(1).padEnd(6)} ${row.p50.toFixed(0).padEnd(5)} ${row.p95.toFixed(0).padEnd(5)} ${row.p99.toFixed(0).padEnd(5)} ${(er * 100).toFixed(2).padEnd(6)} ${JSON.stringify(stats.codes)}`);
  const why = [row.p95 > cfg.p95 && `p95 ${row.p95.toFixed(0)}ms`, row.p99 > cfg.p99 && `p99 ${row.p99.toFixed(0)}ms`, er > cfg.errRate && `err ${(er * 100).toFixed(2)}%`].filter(Boolean);
  if (why.length) { tripped = { vus: n, why }; break; }
}
const out = new URL(`./results-${Date.now()}.json`, import.meta.url);
(await import('node:fs')).writeFileSync(out, JSON.stringify({ target, cfg: { ...cfg, password: undefined }, results, tripped }, null, 2));
console.log(tripped ? `TRIPPED at ${tripped.vus} VUs: ${tripped.why.join(', ')}` : `no threshold tripped up to ${cfg.max} VUs`);
console.log(`per-endpoint detail: ${out.pathname}`);
