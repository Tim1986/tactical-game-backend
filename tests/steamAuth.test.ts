/**
 * POST /auth/steam with a mocked Valve (no network) and a mocked repository (no DB).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ||= 'postgres://fake@localhost/fake';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-0123456789abcdef';

vi.mock('../src/db/pool.js', () => ({
  query: vi.fn(async () => { throw new Error('DB must not be touched'); }),
  withTransaction: vi.fn(async () => { throw new Error('DB must not be touched'); }),
  checkDatabaseConnection: vi.fn(), pingDatabase: vi.fn(async () => true),
}));

const STEAM_ID = '76561197960287930';
const ACCOUNT = { id: '22222222-2222-4222-8222-222222222222', username: 'Steam_123456', email: 'x', elo: 1000, accountLevel: 1, tokenVersion: 3 };
const repo = {
  findBySteamId: vi.fn(), createForSteamId: vi.fn(), touchLink: vi.fn(),
  grantSteamUnlock: vi.fn(), revokeSteamUnlock: vi.fn(),
  steamIdForUser: vi.fn(), isDisposableSteamAccount: vi.fn(), moveSteamLink: vi.fn(), insertLink: vi.fn(),
  staleSteamUnlock: vi.fn(), markSteamChecked: vi.fn(),
  isSteamOnlyAccount: vi.fn(), setCredentials: vi.fn(), unlinkSteam: vi.fn(),
};
vi.mock('../src/db/steamRepo.js', () => ({ steamRepo: repo }));

const { createApp } = await import('../src/app.js');
const pool = await import('../src/db/pool.js');
const { recheckSteamUnlock, STEAM_RECHECK_MS } = await import('../src/services/steamAuth.js');
const { scrubSecrets } = await import('../src/observability/sentry.js');
const app = createApp();
const TICKET = 'deadbeef'.repeat(30);

type Valve = { auth?: unknown; own?: unknown; status?: number; throwOwn?: boolean; demoAuth?: unknown };
let valve: Valve = {};
const urls: string[] = [];
const fetchMock = vi.fn(async (url: string) => {
  urls.push(url);
  if (url.includes('CheckAppOwnership') && valve.throwOwn) throw new Error('down');
  const body = url.includes('AuthenticateUserTicket') ? (url.includes('appid=999') ? valve.demoAuth : valve.auth) : valve.own;
  return { ok: (valve.status ?? 200) === 200, status: valve.status ?? 200, json: async () => body };
});
const okAuth = { response: { params: { result: 'OK', steamid: STEAM_ID, ownersteamid: STEAM_ID, vacbanned: false, publisherbanned: false } } };
const owns = (yes: boolean, owner = STEAM_ID) => ({ appownership: { ownsapp: yes, ownersteamid: owner, result: 'OK' } });
const post = (body: unknown = { ticket: TICKET }) => request(app).post('/auth/steam').send(body);

beforeEach(() => {
  process.env.STEAM_AUTH_ENABLED = '1'; process.env.STEAM_APP_ID = '480'; process.env.STEAM_PUBLISHER_KEY = 'TESTKEY';
  valve = { auth: okAuth, own: owns(true) }; urls.length = 0; fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  Object.values(repo).forEach(f => f.mockReset());
  repo.findBySteamId.mockResolvedValue(ACCOUNT);
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.STEAM_DEMO_APP_ID; delete process.env.STEAM_AUTH_ENABLED; delete process.env.STEAM_APP_ID; delete process.env.STEAM_PUBLISHER_KEY; });

describe('POST /auth/steam gating (fail closed)', () => {
  it('404 when the flag is off, and never calls Valve', async () => {
    delete process.env.STEAM_AUTH_ENABLED;
    expect((await post()).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('503 when app id or publisher key is missing', async () => {
    delete process.env.STEAM_PUBLISHER_KEY;
    expect((await post()).status).toBe(503);
    process.env.STEAM_PUBLISHER_KEY = 'K'; process.env.STEAM_APP_ID = 'abc';
    expect((await post()).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('422 on a non-hex ticket', async () => {
    expect((await post({ ticket: 'zz&key=evil' })).status).toBe(422);
    expect((await post({})).status).toBe(422);
  });
});

describe('ticket verification', () => {
  it('existing link: 200, normal session token, key/appid/identity sent to Valve', async () => {
    const r = await post();
    expect(r.status).toBe(200);
    expect(r.body.data.created).toBe(false);
    const payload = jwt.verify(r.body.data.tokens.accessToken, process.env.JWT_ACCESS_SECRET!) as { sub: string };
    expect(payload.sub).toBe(ACCOUNT.id);
    expect(urls[0]).toContain('ISteamUserAuth/AuthenticateUserTicket/v1/?key=TESTKEY&appid=480');
    expect(urls[0]).toContain('identity=edenmar');
    expect(repo.touchLink).toHaveBeenCalledWith(STEAM_ID);
    expect(repo.createForSteamId).not.toHaveBeenCalled();
  });
  it('new steamid: creates the account, 201', async () => {
    repo.findBySteamId.mockResolvedValue(null);
    repo.createForSteamId.mockResolvedValue(ACCOUNT);
    const r = await post();
    expect(r.status).toBe(201);
    expect(r.body.data.created).toBe(true);
    expect(repo.createForSteamId).toHaveBeenCalledWith(STEAM_ID);
  });
  it('401 on a Valve error response or non-OK result, no account touched', async () => {
    valve.auth = { response: { error: { errorcode: 101, errordesc: 'Invalid ticket' } } };
    expect((await post()).status).toBe(401);
    valve.auth = { response: { params: { result: 'FAIL', steamid: STEAM_ID } } };
    expect((await post()).status).toBe(401);
    valve.auth = { response: { params: { result: 'OK', steamid: 'not-a-steamid' } } };
    expect((await post()).status).toBe(401);
    expect(repo.findBySteamId).not.toHaveBeenCalled();
  });
  it('401 when publisher-banned', async () => {
    valve.auth = { response: { params: { ...okAuth.response.params, publisherbanned: true } } };
    expect((await post()).status).toBe(401);
  });
  it('503 when Valve is down or rejects the key', async () => {
    valve.status = 500; expect((await post()).status).toBe(503);
    valve.status = 403; expect((await post()).status).toBe(503);
  });
});

describe('Steam purchase -> full_unlock', () => {
  it('owner gets the grant', async () => {
    const r = await post();
    expect(r.body.data.ownsGame).toBe(true);
    expect(repo.grantSteamUnlock).toHaveBeenCalledWith(ACCOUNT.id, '480', STEAM_ID);
  });
  it('not owned (e.g. refunded) revokes only the steam grant', async () => {
    valve.own = owns(false);
    await post();
    expect(repo.revokeSteamUnlock).toHaveBeenCalledWith(ACCOUNT.id);
    expect(repo.grantSteamUnlock).not.toHaveBeenCalled();
  });
  it('family-shared borrower gets no grant', async () => {
    valve.own = owns(true, '76561197960287999');
    await post();
    expect(repo.grantSteamUnlock).not.toHaveBeenCalled();
  });
  it('ownership outage still signs in and changes nothing', async () => {
    valve.throwOwn = true;
    const r = await post();
    expect(r.status).toBe(200);
    expect(r.body.data.ownsGame).toBeNull();
    expect(repo.grantSteamUnlock).not.toHaveBeenCalled();
    expect(repo.revokeSteamUnlock).not.toHaveBeenCalled();
  });
});

describe('POST /auth/steam/link', () => {
  const app = createApp(); // fresh auth rate limiter for this block
  const ME = '33333333-3333-4333-8333-333333333333';
  const auth = () => `Bearer ${jwt.sign({ sub: ME, username: 'phoneuser' }, process.env.JWT_ACCESS_SECRET!)}`;
  const link = (body: unknown = { ticket: TICKET }) => request(app).post('/auth/steam/link').set('Authorization', auth()).send(body);
  beforeEach(() => { repo.findBySteamId.mockResolvedValue(null); repo.steamIdForUser.mockResolvedValue(null); });

  it('401 without a session, 404 with the flag off', async () => {
    expect((await request(app).post('/auth/steam/link').send({ ticket: TICKET })).status).toBe(401);
    delete process.env.STEAM_AUTH_ENABLED;
    expect((await link()).status).toBe(404);
  });
  it('unlinked steamid: inserts the link and grants the unlock to the phone account', async () => {
    const r = await link();
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ steamId: STEAM_ID, merged: false, ownsGame: true });
    expect(repo.insertLink).toHaveBeenCalledWith(STEAM_ID, ME);
    expect(repo.grantSteamUnlock).toHaveBeenCalledWith(ME, '480', STEAM_ID);
  });
  it('steamid on an empty auto-created account: merges it (link + entitlements move)', async () => {
    repo.findBySteamId.mockResolvedValue(ACCOUNT);
    repo.isDisposableSteamAccount.mockResolvedValue(true);
    const r = await link();
    expect(r.body.data.merged).toBe(true);
    expect(repo.moveSteamLink).toHaveBeenCalledWith(STEAM_ID, ACCOUNT.id, ME);
    expect(repo.insertLink).not.toHaveBeenCalled();
  });
  it('409 when the steamid belongs to a real (played) account', async () => {
    repo.findBySteamId.mockResolvedValue(ACCOUNT);
    repo.isDisposableSteamAccount.mockResolvedValue(false);
    const r = await link();
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('STEAM_ALREADY_LINKED');
    expect(repo.moveSteamLink).not.toHaveBeenCalled();
    expect(repo.grantSteamUnlock).not.toHaveBeenCalled();
  });
  it('409 when this account already has a different Steam account', async () => {
    repo.steamIdForUser.mockResolvedValue('76561197960287999');
    expect((await link()).body.error.code).toBe('ACCOUNT_HAS_OTHER_STEAM');
  });
  it('relinking the same steamid is a no-op success', async () => {
    repo.steamIdForUser.mockResolvedValue(STEAM_ID);
    const r = await link();
    expect(r.status).toBe(200);
    expect(repo.insertLink).not.toHaveBeenCalled();
    expect(repo.moveSteamLink).not.toHaveBeenCalled();
  });
  it('401 on a rejected ticket, nothing linked', async () => {
    valve.auth = { response: { error: { errorcode: 101 } } };
    expect((await link()).status).toBe(401);
    expect(repo.insertLink).not.toHaveBeenCalled();
  });
});

const rejected = { response: { error: { errorcode: 101, errordesc: 'Invalid ticket' } } };

describe('demo app (STEAM_DEMO_APP_ID): signs in, never grants full_unlock', () => {
  const app = createApp(); // fresh auth rate limiter for this block
  const post = () => request(app).post('/auth/steam').send({ ticket: TICKET });
  beforeEach(() => { process.env.STEAM_DEMO_APP_ID = '999'; });
  it('a demo ticket signs in without touching the unlock or asking about ownership', async () => {
    valve.auth = rejected; valve.demoAuth = okAuth;
    const r = await post();
    expect(r.status).toBe(200);
    expect(r.body.data.ownsGame).toBeNull();
    expect(urls.some(u => u.includes('AuthenticateUserTicket') && u.includes('appid=999'))).toBe(true);
    expect(urls.some(u => u.includes('CheckAppOwnership'))).toBe(false);
    expect(repo.grantSteamUnlock).not.toHaveBeenCalled();
    expect(repo.revokeSteamUnlock).not.toHaveBeenCalled();
  });
  it('a full-game ticket still grants and never tries the demo app', async () => {
    await post();
    expect(repo.grantSteamUnlock).toHaveBeenCalledWith(ACCOUNT.id, '480', STEAM_ID);
    expect(urls.some(u => u.includes('appid=999'))).toBe(false);
  });
  it('rejected for both apps: 401', async () => {
    valve.auth = rejected; valve.demoAuth = rejected;
    expect((await post()).status).toBe(401);
  });
  it('without STEAM_DEMO_APP_ID a demo ticket is just rejected', async () => {
    delete process.env.STEAM_DEMO_APP_ID;
    valve.auth = rejected; valve.demoAuth = okAuth;
    expect((await post()).status).toBe(401);
    expect(urls.some(u => u.includes('appid=999'))).toBe(false);
  });
  it('a Valve outage is not retried as a demo ticket', async () => {
    valve.status = 500;
    expect((await post()).status).toBe(503);
    expect(urls.some(u => u.includes('appid=999'))).toBe(false);
  });
});

describe('POST /auth/steam/link insert race', () => {
  const app = createApp();
  const ME = '44444444-4444-4444-8444-444444444444';
  const link = () => request(app).post('/auth/steam/link')
    .set('Authorization', `Bearer ${jwt.sign({ sub: ME, username: 'phoneuser' }, process.env.JWT_ACCESS_SECRET!)}`).send({ ticket: TICKET });
  const dup = Object.assign(new Error('duplicate key'), { code: '23505' });
  beforeEach(() => { repo.steamIdForUser.mockResolvedValue(null); });
  it('steamid linked elsewhere by a concurrent request: 409 STEAM_ALREADY_LINKED, no grant', async () => {
    repo.findBySteamId.mockResolvedValueOnce(null).mockResolvedValueOnce(ACCOUNT);
    repo.insertLink.mockRejectedValue(dup);
    const r = await link();
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('STEAM_ALREADY_LINKED');
    expect(repo.grantSteamUnlock).not.toHaveBeenCalled();
  });
  it('this user got another steamid concurrently: 409 ACCOUNT_HAS_OTHER_STEAM', async () => {
    repo.findBySteamId.mockResolvedValue(null);
    repo.insertLink.mockRejectedValue(dup);
    expect((await link()).body.error.code).toBe('ACCOUNT_HAS_OTHER_STEAM');
  });
  it('the same link landed twice (double tap): success', async () => {
    repo.findBySteamId.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...ACCOUNT, id: ME });
    repo.insertLink.mockRejectedValue(dup);
    expect((await link()).status).toBe(200);
    expect(repo.grantSteamUnlock).toHaveBeenCalledWith(ME, '480', STEAM_ID);
  });
  it('other DB errors still fail (500)', async () => {
    repo.findBySteamId.mockResolvedValue(null);
    repo.insertLink.mockRejectedValue(new Error('boom'));
    expect((await link()).status).toBe(500);
  });
});

describe('refund re-check (P1-4)', () => {
  const cfg = { appId: '480', publisherKey: 'TESTKEY' };
  const U = ACCOUNT.id;
  it('fresh or no steam row: no Valve call', async () => {
    repo.staleSteamUnlock.mockResolvedValue(null);
    expect(await recheckSteamUnlock(U, cfg, repo, fetchMock)).toBe('skipped');
    expect(repo.staleSteamUnlock).toHaveBeenCalledWith(U, STEAM_RECHECK_MS);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('stale + refunded: revokes', async () => {
    repo.staleSteamUnlock.mockResolvedValue({ steamId: STEAM_ID });
    valve.own = owns(false);
    expect(await recheckSteamUnlock(U, cfg, repo, fetchMock)).toBe('revoked');
    expect(urls[0]).toContain(`CheckAppOwnership/v4/?key=TESTKEY&steamid=${STEAM_ID}&appid=480`);
    expect(repo.revokeSteamUnlock).toHaveBeenCalledWith(U);
  });
  it('stale + still owned: stamps checked_at, keeps the unlock', async () => {
    repo.staleSteamUnlock.mockResolvedValue({ steamId: STEAM_ID });
    expect(await recheckSteamUnlock(U, cfg, repo, fetchMock)).toBe('confirmed');
    expect(repo.markSteamChecked).toHaveBeenCalledWith(U);
    expect(repo.revokeSteamUnlock).not.toHaveBeenCalled();
  });
  it('Valve outage: nothing changes', async () => {
    repo.staleSteamUnlock.mockResolvedValue({ steamId: STEAM_ID });
    valve.throwOwn = true;
    expect(await recheckSteamUnlock(U, cfg, repo, fetchMock)).toBe('skipped');
    expect(repo.revokeSteamUnlock).not.toHaveBeenCalled();
    expect(repo.markSteamChecked).not.toHaveBeenCalled();
  });

  describe('GET /entitlements runs the re-check first', () => {
    const app = createApp();
    const get = () => request(app).get('/entitlements')
      .set('Authorization', `Bearer ${jwt.sign({ sub: U, username: 'u' }, process.env.JWT_ACCESS_SECRET!)}`);
    beforeEach(() => {
      vi.mocked(pool.query).mockClear(); vi.mocked(pool.query).mockImplementation(async () => ({ rows: [], rowCount: 0 }) as never);
    });
    afterEach(() => { vi.mocked(pool.query).mockReset(); });
    it('refund found: revoked before the list is read', async () => {
      repo.staleSteamUnlock.mockResolvedValue({ steamId: STEAM_ID });
      valve.own = owns(false);
      const r = await get();
      expect(r.status).toBe(200);
      expect(repo.revokeSteamUnlock).toHaveBeenCalledWith(U);
      const revokeOrder = repo.revokeSteamUnlock.mock.invocationCallOrder[0];
      const calls = vi.mocked(pool.query).mock;
      const listIdx = calls.calls.findIndex(c => String(c[0]).includes('FROM entitlements'));
      expect(listIdx).toBeGreaterThanOrEqual(0);
      expect(revokeOrder).toBeLessThan(calls.invocationCallOrder[listIdx]);
    });
    it('Steam flag off: no re-check', async () => {
      delete process.env.STEAM_AUTH_ENABLED;
      expect((await get()).status).toBe(200);
      expect(repo.staleSteamUnlock).not.toHaveBeenCalled();
    });
    it('repo failure never breaks the list', async () => {
      repo.staleSteamUnlock.mockRejectedValue(new Error('no column checked_at'));
      expect((await get()).status).toBe(200);
    });
  });
});

describe('publisher key never reaches Sentry', () => {
  it('scrubs key= from breadcrumb URLs and nested event data', () => {
    const crumb = { category: 'http', data: { url: 'https://partner.steam-api.com/ISteamUser/CheckAppOwnership/v4/?key=SECRET123&steamid=1&appid=480' } };
    const out = scrubSecrets(crumb);
    expect(JSON.stringify(out)).not.toContain('SECRET123');
    expect(out.data.url).toContain('key=[redacted]&steamid=1');
    expect(JSON.stringify(scrubSecrets({ request: { query_string: { key: 'SECRET123' } }, message: 'x?key=SECRET123' }))).not.toContain('SECRET123');
  });
  it('Valve failures surface without the URL', async () => {
    valve.status = 500;
    const r = await post();
    expect(JSON.stringify(r.body)).not.toContain('TESTKEY');
  });
});
