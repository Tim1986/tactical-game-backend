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

const { createApp } = await import('../src/app.js');
const { isReservedUsername } = await import('../src/utils/username.js');

describe('audit S3: async errors and malformed JSON', () => {
  it('malformed JSON answers 400, not 500', async () => {
    const res = await request(createApp()).post('/auth/login').set('Content-Type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });
  it('a rejected async handler answers 500 instead of hanging', async () => {
    const res = await request(createApp()).post('/auth/login').send({ usernameOrEmail: 'a', password: 'b' }).timeout(2000);
    expect(res.status).toBe(500);
  });
});

describe('audit S5: reserved usernames', () => {
  it('blocks reserved names and the tombstone prefix in any case', () => {
    for (const n of ['FABLE', 'Edenmar', 'support', 'deleted_abc', 'DELETED_x']) expect(isReservedUsername(n)).toBe(true);
    expect(isReservedUsername('deletedgamer')).toBe(false);
    expect(isReservedUsername('alice')).toBe(false);
  });
});
