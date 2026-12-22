/**
 * P1-5: Steam-only accounts can add email + password, delete with a fresh ticket, and support can unlink.
 * Mocked Valve (no network), mocked repo + user service (no DB).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

process.env.DATABASE_URL ||= 'postgres://fake@localhost/fake';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-0123456789abcdef';

vi.mock('../src/db/pool.js', () => ({
  query: vi.fn(async () => { throw new Error('DB must not be touched'); }),
  withTransaction: vi.fn(async () => { throw new Error('DB must not be touched'); }),
  checkDatabaseConnection: vi.fn(), pingDatabase: vi.fn(async () => true),
}));
const repo = {
  findBySteamId: vi.fn(), createForSteamId: vi.fn(), touchLink: vi.fn(), grantSteamUnlock: vi.fn(), revokeSteamUnlock: vi.fn(),
  steamIdForUser: vi.fn(), isDisposableSteamAccount: vi.fn(), moveSteamLink: vi.fn(), insertLink: vi.fn(),
  staleSteamUnlock: vi.fn(), markSteamChecked: vi.fn(), isSteamOnlyAccount: vi.fn(), setCredentials: vi.fn(), unlinkSteam: vi.fn(),
};
vi.mock('../src/db/steamRepo.js', () => ({ steamRepo: repo }));
const deleteAccountVerified = vi.fn();
const deleteAccount = vi.fn();
vi.mock('../src/services/userService.js', async (orig) => ({ ...(await orig<object>()), deleteAccountVerified, deleteAccount }));

const { createApp } = await import('../src/app.js');
const { ConflictError } = await import('../src/services/authService.js');
const { supportUnlinkSteam } = await import('../src/services/steamAuth.js');

const STEAM_ID = '76561197960287930';
const OTHER_ID = '76561197960287931';
const ME = '44444444-4444-4444-8444-444444444444';
const TICKET = 'deadbeef'.repeat(30);
const auth = () => `Bearer ${jwt.sign({ sub: ME, username: 'Steam_123456' }, process.env.JWT_ACCESS_SECRET!)}`;
let ticketSteamId = STEAM_ID;
let authResult: 'OK' | 'bad' = 'OK';
const fetchMock = vi.fn(async (url: string) => {
  const body = url.includes('AuthenticateUserTicket')
    ? { response: authResult === 'OK' ? { params: { result: 'OK', steamid: ticketSteamId, ownersteamid: ticketSteamId } } : { error: { errorcode: 3 } } }
    : { appownership: { ownsapp: true, ownersteamid: ticketSteamId, result: 'OK' } };
  return { ok: true, status: 200, json: async () => body };
});

beforeEach(() => {
  process.env.STEAM_AUTH_ENABLED = '1'; process.env.STEAM_APP_ID = '480'; process.env.STEAM_PUBLISHER_KEY = 'TESTKEY';
  ticketSteamId = STEAM_ID; authResult = 'OK'; fetchMock.mockClear(); vi.stubGlobal('fetch', fetchMock);
  Object.values(repo).forEach(f => f.mockReset()); deleteAccountVerified.mockReset(); deleteAccount.mockReset();
  repo.isSteamOnlyAccount.mockResolvedValue(true); repo.steamIdForUser.mockResolvedValue(STEAM_ID);
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.STEAM_AUTH_ENABLED; delete process.env.STEAM_APP_ID; delete process.env.STEAM_PUBLISHER_KEY; });

describe('POST /auth/steam/credentials', () => {
  const app = createApp();
  const put = (body: unknown) => request(app).post('/auth/steam/credentials').set('Authorization', auth()).send(body);
  it('401 without a session', async () => {
    expect((await request(app).post('/auth/steam/credentials').send({ email: 'a@b.co', password: 'longenough' })).status).toBe(401);
  });
  it('sets a lower-cased email and a bcrypt hash (never the plain password)', async () => {
    repo.setCredentials.mockResolvedValue(true);
    expect((await put({ email: 'Me@Example.COM', password: 'longenough' })).status).toBe(200);
    const [uid, email, hash] = repo.setCredentials.mock.calls[0];
    expect(uid).toBe(ME); expect(email).toBe('me@example.com');
    expect(hash).not.toBe('longenough'); expect(await bcrypt.compare('longenough', hash)).toBe(true);
  });
  it('422 on a short password, a bad email, or the placeholder domain', async () => {
    expect((await put({ email: 'a@b.co', password: 'short' })).status).toBe(422);
    expect((await put({ email: 'nope', password: 'longenough' })).status).toBe(422);
    expect((await put({ email: 'steam_1@steam.edenmar.invalid', password: 'longenough' })).status).toBe(422);
    expect(repo.setCredentials).not.toHaveBeenCalled();
  });
  it('409 NOT_STEAM_ONLY when the account already has a real email', async () => {
    repo.setCredentials.mockResolvedValue(false);
    const r = await put({ email: 'a@b.co', password: 'longenough' });
    expect(r.status).toBe(409); expect(r.body.error.code).toBe('NOT_STEAM_ONLY');
  });
  it('409 when the email is taken', async () => {
    repo.setCredentials.mockRejectedValue(new ConflictError('That email is already in use'));
    expect((await put({ email: 'a@b.co', password: 'longenough' })).status).toBe(409);
  });
  it('works with Steam auth switched off (ordinary account change, no Valve call)', async () => {
    delete process.env.STEAM_AUTH_ENABLED; repo.setCredentials.mockResolvedValue(true);
    expect((await put({ email: 'a@b.co', password: 'longenough' })).status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('DELETE /users/me with a Steam ticket', () => {
  const app = createApp();
  // deleteAccountLimiter allows 5 per IP per 15 min: give each request its own client IP (trust proxy = 1).
  let ip = 0;
  const del = (body: unknown) => request(app).delete('/users/me').set('Authorization', auth()).set('X-Forwarded-For', `10.9.0.${++ip}`).send(body);
  it('Steam-only account + fresh ticket for its own steamid: deleted', async () => {
    const r = await del({ steamTicket: TICKET });
    expect(r.status).toBe(200);
    expect(deleteAccountVerified).toHaveBeenCalledWith(ME);
    expect(deleteAccount).not.toHaveBeenCalled();
  });
  it('ticket for a different Steam account: 403, nothing deleted', async () => {
    ticketSteamId = OTHER_ID;
    const r = await del({ steamTicket: TICKET });
    expect(r.status).toBe(403); expect(r.body.error.code).toBe('STEAM_MISMATCH');
    expect(deleteAccountVerified).not.toHaveBeenCalled();
  });
  it('account with a real password: 409, must use the password; Valve never asked', async () => {
    repo.isSteamOnlyAccount.mockResolvedValue(false);
    const r = await del({ steamTicket: TICKET });
    expect(r.status).toBe(409); expect(r.body.error.code).toBe('NOT_STEAM_ONLY');
    expect(fetchMock).not.toHaveBeenCalled(); expect(deleteAccountVerified).not.toHaveBeenCalled();
  });
  it('rejected ticket: 401, nothing deleted', async () => {
    authResult = 'bad';
    expect((await del({ steamTicket: TICKET })).status).toBe(401);
    expect(deleteAccountVerified).not.toHaveBeenCalled();
  });
  it('Steam auth off: 404; bad ticket shape: 422', async () => {
    expect((await del({ steamTicket: 'zz' })).status).toBe(422);
    delete process.env.STEAM_AUTH_ENABLED;
    expect((await del({ steamTicket: TICKET })).status).toBe(404);
    expect(deleteAccountVerified).not.toHaveBeenCalled();
  });
  it('password path unchanged', async () => {
    expect((await del({ password: 'pw' })).status).toBe(200);
    expect(deleteAccount).toHaveBeenCalledWith(ME, 'pw');
  });
});

describe('support unlink', () => {
  it('removes the link for a valid steamid and reports the account', async () => {
    repo.unlinkSteam.mockResolvedValue(ME);
    expect(await supportUnlinkSteam(STEAM_ID, repo)).toBe(ME);
  });
  it('refuses anything but a 17-digit steamid', async () => {
    await expect(supportUnlinkSteam("1 OR 1=1", repo)).rejects.toThrow();
    expect(repo.unlinkSteam).not.toHaveBeenCalled();
  });
});
