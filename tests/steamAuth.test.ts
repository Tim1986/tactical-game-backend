/**
 * POST /auth/steam with a mocked Valve (no network) and a mocked repository (no DB).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ||= 'postgres://fake/fake';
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
};
vi.mock('../src/db/steamRepo.js', () => ({ steamRepo: repo }));

const { createApp } = await import('../src/app.js');
const app = createApp();
const TICKET = 'deadbeef'.repeat(30);

type Valve = { auth?: unknown; own?: unknown; status?: number; throwOwn?: boolean };
let valve: Valve = {};
const urls: string[] = [];
const fetchMock = vi.fn(async (url: string) => {
  urls.push(url);
  if (url.includes('CheckAppOwnership') && valve.throwOwn) throw new Error('down');
  const body = url.includes('AuthenticateUserTicket') ? valve.auth : valve.own;
  return { ok: (valve.status ?? 200) === 200, status: valve.status ?? 200, json: async () => body };
});
const okAuth = { response: { params: { result: 'OK', steamid: STEAM_ID, ownersteamid: STEAM_ID, vacbanned: false, publisherbanned: false } } };
const owns = (yes: boolean, owner = STEAM_ID) => ({ appownership: { ownsapp: yes, ownersteamid: owner, result: 'OK' } });
const post = (body: unknown = { ticket: TICKET }) => request(app).post('/auth/steam').send(body);

beforeEach(() => {
  process.env.STEAM_AUTH_ENABLED = '1'; process.env.STEAM_APP_ID = '480'; process.env.STEAM_PUBLISHER_KEY = 'TESTKEY';
  valve = { auth: okAuth, own: owns(true) }; urls.length = 0;
  vi.stubGlobal('fetch', fetchMock);
  Object.values(repo).forEach(f => f.mockReset());
  repo.findBySteamId.mockResolvedValue(ACCOUNT);
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.STEAM_AUTH_ENABLED; delete process.env.STEAM_APP_ID; delete process.env.STEAM_PUBLISHER_KEY; });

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
