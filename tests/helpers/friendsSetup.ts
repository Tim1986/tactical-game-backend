import jwt from 'jsonwebtoken';
import { addUser, resetDb } from './friendsFakeDb.js';

export const A = 'aaaaaaaa-0000-4000-8000-000000000001';
export const B = 'bbbbbbbb-0000-4000-8000-000000000002';
export const C = 'cccccccc-0000-4000-8000-000000000003';
export const D = 'dddddddd-0000-4000-8000-000000000004';
export const BOT = '00000000-0000-0000-0000-000000000001';
export const TEAM_A = 'aaaa0000-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

export function seed(): void {
  resetDb();
  addUser(A, 'alice'); addUser(B, 'bob'); addUser(C, 'carol'); addUser(D, 'dave');
  addUser(BOT, 'Fable');
}

export function auth(userId: string): string {
  return `Bearer ${jwt.sign({ sub: userId, username: 'x' }, process.env.JWT_ACCESS_SECRET!, { expiresIn: '15m' })}`;
}

export const flush = async (): Promise<void> => { for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r)); };
