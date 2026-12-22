import { describe, it, expect, vi } from 'vitest';

process.env.DATABASE_URL ||= 'postgres://fake@localhost/fake';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-0123456789abcdef';

const q = vi.fn(async (_sql: string, _p?: unknown[]) => ({ rows: [], rowCount: 1 }));
vi.mock('../src/db/pool.js', () => ({ query: q, withTransaction: vi.fn() }));
vi.mock('expo-server-sdk', () => {
  class Expo {
    static isExpoPushToken() { return true; }
    chunkPushNotificationReceiptIds(ids: string[]) { return [ids]; }
    async getPushNotificationReceiptsAsync() {
      return { r1: { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }, r2: { status: 'ok' } };
    }
  }
  return { Expo };
});

const { checkReceipts, deactivateToken } = await import('../src/services/notificationService.js');

describe('audit 10: dead push tokens', () => {
  it('deactivates tokens reported unregistered in receipts', async () => {
    await checkReceipts(new Map([['r1', 'ExpoPushToken[dead]'], ['r2', 'ExpoPushToken[live]']]));
    expect(q).toHaveBeenCalledTimes(1);
    expect(q.mock.calls[0][1]).toEqual(['ExpoPushToken[dead]']);
  });
  it('matches both Expo token spellings', async () => {
    q.mockClear();
    await deactivateToken('ExponentPushToken[a]');
    await deactivateToken('"ExpoPushToken[b]" is not registered');
    expect(q.mock.calls.map((c) => c[1])).toEqual([['ExponentPushToken[a]'], ['ExpoPushToken[b]']]);
  });
});
