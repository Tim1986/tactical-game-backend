import { it, expect, vi } from 'vitest';
import request from 'supertest';

process.env.DATABASE_URL ||= 'postgres://fake@localhost/fake';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-0123456789abcdef';

const q = vi.fn();
vi.mock('../src/db/pool.js', () => ({
  query: (...a: unknown[]) => q(...a), withTransaction: vi.fn(), checkDatabaseConnection: vi.fn(), pingDatabase: vi.fn(),
}));
vi.mock('../src/services/email.js', async (orig) => ({
  ...(await orig<typeof import('../src/services/email.js')>()),
  isEmailEnabled: () => true,
  sendEmail: vi.fn().mockResolvedValue({ ok: true }),
}));

const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config/index.js');

it('rate limits the sign-up route to 5 an hour per client', async () => {
  (config.web as { launchNewsEnabled: boolean }).launchNewsEnabled = true;
  q.mockResolvedValue({ rows: [{ id: '1', status: 'confirmed', confirm_token: 'A'.repeat(32), unsubscribe_token: 'A'.repeat(32), recently_sent: false }] });
  const app = createApp();
  const codes: number[] = [];
  for (let i = 0; i < 7; i++) {
    codes.push((await request(app).post('/api/launch-signup').send({ email: 'a@b.io', consent: true })).status);
  }
  expect(codes.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
  expect(codes[5]).toBe(429);
  expect(codes[6]).toBe(429);
});
