import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';

process.env.DATABASE_URL ||= 'postgres://fake@localhost/fake';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-0123456789abcdef';

const ping = vi.fn();
vi.mock('../src/db/pool.js', () => ({
  query: vi.fn().mockRejectedValue(new Error('db down')),
  withTransaction: vi.fn(),
  checkDatabaseConnection: vi.fn(),
  pingDatabase: (...a: unknown[]) => ping(...a),
}));

const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config/index.js');
const { fallbackUrl } = await import('../src/routes/web.js');

describe('audit WEB 1: /health checks the DB', () => {
  it('200 when SELECT 1 answers', async () => {
    ping.mockResolvedValueOnce(true);
    const res = await request(createApp()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.data.db).toBe('ok');
  });
  it('503 when the DB is down', async () => {
    ping.mockResolvedValueOnce(false);
    const res = await request(createApp()).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.data.db).toBe('down');
  });
});

describe('audit WEB 2: smart links pick the store by device', () => {
  it('Android → Play, iPhone → App Store', () => {
    const w = config.web as { appStoreUrl: string; playStoreUrl: string };
    const saved = { a: w.appStoreUrl, p: w.playStoreUrl };
    w.appStoreUrl = 'https://apps.apple.com/x'; w.playStoreUrl = 'https://play.google.com/y';
    try {
      expect(fallbackUrl('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe('https://play.google.com/y');
      expect(fallbackUrl('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('https://apps.apple.com/x');
      expect(fallbackUrl('')).toBe('https://apps.apple.com/x');
    } finally { w.appStoreUrl = saved.a; w.playStoreUrl = saved.p; }
  });
  it('/l/ CSP has no unsafe-inline and blocks framing', async () => {
    const res = await request(createApp()).get('/l/i/ABC123');
    const csp = String(res.headers['content-security-policy']);
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("form-action 'self'");
  });
});

describe('audit WEB 3: support honeypot', () => {
  it('a filled honeypot gets a fake 200', async () => {
    const res = await request(createApp()).post('/api/support')
      .send({ name: 'Bot', email: 'b@x.io', message: 'spam', website: 'http://spam' });
    expect(res.status).toBe(200);
    expect(res.body.data.sent).toBe(true);
  });
});
