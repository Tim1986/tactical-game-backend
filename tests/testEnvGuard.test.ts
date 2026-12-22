import { describe, it, expect } from 'vitest';
import { assertTestEnvSafe } from '../src/config/testGuard';

const safe = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/x',
  JWT_ACCESS_SECRET: 'test-a',
  JWT_REFRESH_SECRET: 'test-r',
} as NodeJS.ProcessEnv;

describe('test env guard', () => {
  it('accepts the local fake env', () => {
    expect(() => assertTestEnvSafe(safe)).not.toThrow();
  });
  it('throws for a non-local DATABASE_URL', () => {
    expect(() => assertTestEnvSafe({ ...safe, DATABASE_URL: 'postgresql://u:p@db.example.railway.app:5432/x' })).toThrow(/not local/);
  });
  it('throws for real-looking secrets', () => {
    expect(() => assertTestEnvSafe({ ...safe, JWT_ACCESS_SECRET: 'a8f3...' })).toThrow(/test secret/);
    expect(() => assertTestEnvSafe({ ...safe, RESEND_API_KEY: 're_live' })).toThrow(/RESEND/);
  });
  it('active config is the fake env', async () => {
    const { config } = await import('../src/config');
    expect(new URL(config.db.url).hostname).toBe('localhost');
  });
});
