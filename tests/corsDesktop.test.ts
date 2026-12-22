import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';

process.env.DATABASE_URL ||= 'postgres://fake@localhost/fake';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-0123456789abcdef';

vi.mock('../src/db/pool.js', () => ({
  query: vi.fn().mockRejectedValue(new Error('db down')),
  withTransaction: vi.fn(),
  checkDatabaseConnection: vi.fn(),
}));

const { createApp, DESKTOP_APP_ORIGIN } = await import('../src/app.js');

const preflight = (origin: string) => request(createApp()).options('/auth/steam')
  .set('Origin', origin).set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', 'content-type');

describe('CORS: Steam desktop origin', () => {
  it('allows the Electron app origin', async () => {
    const res = await preflight(DESKTOP_APP_ORIGIN);
    expect(res.headers['access-control-allow-origin']).toBe('app://edenmar');
  });
  it('still allows the local web dev origin', async () => {
    expect((await preflight('http://localhost:8081')).headers['access-control-allow-origin']).toBe('http://localhost:8081');
  });
  it.each(['null', 'https://evil.example', 'app://evil', 'app://edenmar.evil.example', 'http://app.edenmar'])('refuses %s', async (o) => {
    const res = await preflight(o);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
