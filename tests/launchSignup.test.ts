import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

process.env.DATABASE_URL ||= 'postgres://fake@localhost/fake';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-0123456789abcdef';

const q = vi.fn();
vi.mock('../src/db/pool.js', () => ({
  query: (...a: unknown[]) => q(...a),
  withTransaction: vi.fn(),
  checkDatabaseConnection: vi.fn(),
  pingDatabase: vi.fn(),
}));
const send = vi.fn();
const mailState = { enabled: true };
vi.mock('../src/services/email.js', async (orig) => ({
  ...(await orig<typeof import('../src/services/email.js')>()),
  isEmailEnabled: () => mailState.enabled,
  sendEmail: (...a: unknown[]) => send(...a),
}));

const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config/index.js');
const web = config.web as { launchNewsEnabled: boolean };
const good = { email: 'Ann@Example.com', consent: true, source: 'home' };
const TOKEN = 'A'.repeat(32);
let ipn = 0;
const nextIp = (): string => `10.1.${Math.floor(ipn / 250)}.${(ipn++ % 250) + 1}`;

beforeEach(() => {
  q.mockReset(); send.mockReset(); mailState.enabled = true; web.launchNewsEnabled = true;
  send.mockResolvedValue({ ok: true });
});

describe('launch signup', () => {
  it('answers 503/404 while the flag is off (config default is false)', async () => {
    web.launchNewsEnabled = false;
    const res = await request(createApp()).post('/api/launch-signup').set('X-Forwarded-For', nextIp()).send(good);
    expect(res.status).toBe(503);
    expect(q).not.toHaveBeenCalled();
    expect((await request(createApp()).get(`/launch-news/confirm/${TOKEN}`)).status).toBe(404);
  });
  it('site-config exposes the flag', async () => {
    web.launchNewsEnabled = true;
    const res = await request(createApp()).get('/site-config.js');
    expect(res.text).toContain('"launchNewsEnabled":true');
  });
  it('rejects bad email or missing consent', async () => {
    expect((await request(createApp()).post('/api/launch-signup').set('X-Forwarded-For', nextIp()).send({ ...good, email: 'nope' })).status).toBe(422);
    expect((await request(createApp()).post('/api/launch-signup').set('X-Forwarded-For', nextIp()).send({ ...good, consent: false })).status).toBe(422);
    expect((await request(createApp()).post('/api/launch-signup').set('X-Forwarded-For', nextIp()).send({ email: 'a@b.io' })).status).toBe(422);
    expect(q).not.toHaveBeenCalled();
  });
  it('honeypot gets a fake success and stores nothing', async () => {
    const res = await request(createApp()).post('/api/launch-signup').set('X-Forwarded-For', nextIp()).send({ ...good, website: 'http://spam' });
    expect(res.status).toBe(200);
    expect(q).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });
  it('new address: stores lowercased row and sends a confirmation with both links', async () => {
    q.mockResolvedValueOnce({ rows: [] }).mockResolvedValue({ rows: [], rowCount: 1 });
    const res = await request(createApp()).post('/api/launch-signup').set('X-Forwarded-For', nextIp()).send(good);
    expect(res.status).toBe(200);
    const insert = q.mock.calls.find((c) => String(c[0]).includes('INSERT INTO launch_signups'))!;
    expect(insert[1][0]).toBe('ann@example.com');
    expect(insert[1][1]).toBe('home');
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail.to).toBe('ann@example.com');
    expect(mail.text).toContain('/launch-news/confirm/');
    expect(mail.text).toContain('/launch-news/unsubscribe/');
  });
  it('already-confirmed address gets the same answer and no email', async () => {
    q.mockResolvedValueOnce({ rows: [{ id: '1', status: 'confirmed', confirm_token: TOKEN, unsubscribe_token: TOKEN, recently_sent: false }] });
    const res = await request(createApp()).post('/api/launch-signup').set('X-Forwarded-For', nextIp()).send(good);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ pending: true });
    expect(send).not.toHaveBeenCalled();
  });
  it('re-request within the cooldown does not resend', async () => {
    q.mockResolvedValueOnce({ rows: [{ id: '1', status: 'pending', confirm_token: TOKEN, unsubscribe_token: TOKEN, recently_sent: true }] });
    expect((await request(createApp()).post('/api/launch-signup').set('X-Forwarded-For', nextIp()).send(good)).status).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });
  it('502 when the confirmation email fails; 503 when mail is off', async () => {
    q.mockResolvedValueOnce({ rows: [] }).mockResolvedValue({ rows: [], rowCount: 1 });
    send.mockResolvedValueOnce({ ok: false });
    expect((await request(createApp()).post('/api/launch-signup').set('X-Forwarded-For', nextIp()).send(good)).status).toBe(502);
    mailState.enabled = false;
    expect((await request(createApp()).post('/api/launch-signup').set('X-Forwarded-For', nextIp()).send(good)).status).toBe(503);
  });
  it('confirm and unsubscribe links', async () => {
    q.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: '1' }] });
    const ok = await request(createApp()).get(`/launch-news/confirm/${TOKEN}`);
    expect(ok.status).toBe(200);
    expect(ok.text).toContain('on the list');
    q.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    expect((await request(createApp()).get(`/launch-news/confirm/${TOKEN}`)).status).toBe(404);
    q.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: '1' }] });
    const un = await request(createApp()).get(`/launch-news/unsubscribe/${TOKEN}`);
    expect(un.status).toBe(200);
    expect(un.text).toContain('Unsubscribed');
    expect((await request(createApp()).get('/launch-news/unsubscribe/short')).status).toBe(404);
  });
});

describe('press page and privacy', () => {
  it('serves /press with the required claims and no banned references', async () => {
    const res = await request(createApp()).get('/press');
    expect(res.status).toBe(200);
    expect(res.text).toContain('pay-to-win');
    expect(res.text).toContain('Steam');
    expect(res.text).not.toMatch(/Wizards of the Coast|Dungeons (&|and) Dragons|D&amp;D|Fable/i);
  });
  it('privacy policy covers the email list', async () => {
    const res = await request(createApp()).get('/privacy.html');
    expect(res.text).toContain('Launch news email list');
  });
});
