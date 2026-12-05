import { Expo, ExpoPushMessage, ExpoPushTicket } from 'expo-server-sdk';
import { query } from '../db/pool.js';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';

const expo = new Expo({
  accessToken: config.expo.accessToken || undefined,
});

export type NotificationType =
  | 'YOUR_TURN'
  | 'MATCH_FOUND'
  | 'MATCH_COMPLETED'
  | 'CHALLENGE_RECEIVED'
  | 'CHALLENGE_ACCEPTED'
  | 'ACHIEVEMENT_UNLOCKED'
  | 'FRIEND_REQUEST_RECEIVED'
  | 'FRIEND_REQUEST_ACCEPTED';

interface NotificationPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

function buildPayload(type: NotificationType, data: Record<string, string>): NotificationPayload {
  switch (type) {
    case 'YOUR_TURN':
      return { title: "It's your turn!", body: 'Your opponent has moved. Make your play.', data: { type, matchId: data.matchId ?? '' } };
    case 'MATCH_FOUND':
      return { title: 'Match found!', body: 'Your match is ready. Good luck!', data: { type, matchId: data.matchId ?? '' } };
    case 'MATCH_COMPLETED':
      return { title: data.won === 'true' ? 'Victory!' : 'Defeat', body: data.won === 'true' ? 'You won the match!' : 'You lost the match. Better luck next time.', data: { type, matchId: data.matchId ?? '' } };
    case 'CHALLENGE_RECEIVED':
      return { title: 'Challenge received!', body: (data.challengerUsername ?? 'Someone') + ' has challenged you to a match.', data: { type, challengeId: data.challengeId ?? '' } };
    case 'CHALLENGE_ACCEPTED':
      return { title: 'Challenge accepted!', body: (data.opponentUsername ?? 'Your opponent') + ' accepted your challenge.', data: { type, matchId: data.matchId ?? '' } };
    case 'ACHIEVEMENT_UNLOCKED':
      return { title: 'Achievement unlocked!', body: data.achievementName ?? 'You earned a new achievement.', data: { type, achievementSlug: data.achievementSlug ?? '' } };
    // Friends: real username only, never a nickname or note.
    case 'FRIEND_REQUEST_RECEIVED':
      return { title: 'Friend request', body: (data.fromUsername ?? 'Someone') + ' wants to be your friend.', data: { type, requestId: data.requestId ?? '' } };
    case 'FRIEND_REQUEST_ACCEPTED':
      return { title: 'Friend added', body: (data.username ?? 'Someone') + ' accepted your friend request.', data: { type, userId: data.userId ?? '' } };
  }
}

/**
 * Send a push notification. NEVER REJECTS — and that is a hard guarantee the
 * callers depend on.
 *
 * Every call site is fire-and-forget (`void notifyUser(...)`, often inside
 * setImmediate). An unhandled promise rejection is fatal in Node 20, so any
 * path out of here that throws would take the whole server down — which is
 * exactly how a Date-vs-string bug in the achievement path produced a string of
 * HTTP 502s. The token lookup below is a database call and can fail on its own,
 * so the guard has to wrap the entire body, not just the send.
 */
export async function notifyUser(userId: string, type: NotificationType, data: Record<string, string> = {}): Promise<void> {
  try {
    await sendPush(userId, type, data);
  } catch (err) {
    logger.error({ err, userId, type }, 'Push notification failed (non-fatal)');
  }
}

async function sendPush(userId: string, type: NotificationType, data: Record<string, string>): Promise<void> {
  const payload = buildPayload(type, data);
  if (!config.expo.accessToken) {
    logger.info({ userId, type, payload }, '[DEV] Push notification (not sent - no EXPO_ACCESS_TOKEN)');
    return;
  }
  const result = await query<{ token: string }>('SELECT token FROM push_tokens WHERE user_id = $1 AND is_active = TRUE', [userId]);
  if (result.rows.length === 0) { logger.debug({ userId }, 'No push tokens found for user'); return; }
  const messages: ExpoPushMessage[] = result.rows.filter((row) => Expo.isExpoPushToken(row.token)).map((row) => ({ to: row.token, sound: 'default' as const, title: payload.title, body: payload.body, data: payload.data }));
  if (messages.length === 0) { logger.warn({ userId }, 'No valid Expo push tokens found'); return; }
  try {
    const chunks = expo.chunkPushNotifications(messages);
    const tickets: ExpoPushTicket[] = [];
    for (const chunk of chunks) { const chunkTickets = await expo.sendPushNotificationsAsync(chunk); tickets.push(...chunkTickets); }
    // Tickets come back in message order, so map each to its token directly.
    const flat = chunks.flat();
    const receiptTokens = new Map<string, string>();
    for (let i = 0; i < tickets.length; i++) {
      const ticket = tickets[i];
      const to = flat[i]?.to;
      const tokenStr = typeof to === 'string' ? to : undefined;
      if (ticket.status === 'error') {
        logger.error({ ticket }, 'Push notification error');
        if (ticket.details?.error === 'DeviceNotRegistered') await deactivateToken(tokenStr ?? ticket.message);
      } else if (ticket.id && tokenStr) {
        receiptTokens.set(ticket.id, tokenStr);
      }
    }
    // Audit 10: DeviceNotRegistered mostly arrives in RECEIPTS, not tickets.
    if (receiptTokens.size > 0) scheduleReceiptCheck(receiptTokens);
    logger.info({ userId, type, count: messages.length }, 'Push notifications sent');
  } catch (err) { logger.error({ err, userId, type }, 'Failed to send push notification'); }
}

export async function notifyMatchPlayers(playerOneId: string, playerTwoId: string, type: NotificationType, data: Record<string, string> = {}): Promise<void> {
  await Promise.allSettled([notifyUser(playerOneId, type, data), notifyUser(playerTwoId, type, data)]);
}

const RECEIPT_DELAY_MS = 15 * 60 * 1000;

function scheduleReceiptCheck(receiptTokens: Map<string, string>): void {
  const t = setTimeout(() => {
    checkReceipts(receiptTokens).catch((err) => logger.warn({ err }, 'Push receipt check failed (non-fatal)'));
  }, RECEIPT_DELAY_MS);
  t.unref?.();
}

/** Fetch Expo receipts and deactivate tokens Expo reports as unregistered. */
export async function checkReceipts(receiptTokens: Map<string, string>): Promise<void> {
  const ids = [...receiptTokens.keys()];
  for (const chunk of expo.chunkPushNotificationReceiptIds(ids)) {
    const receipts = await expo.getPushNotificationReceiptsAsync(chunk);
    for (const [id, receipt] of Object.entries(receipts)) {
      if (receipt.status === 'error' && receipt.details?.error === 'DeviceNotRegistered') {
        await deactivateToken(receiptTokens.get(id) ?? receipt.message ?? '');
      }
    }
  }
}

export async function deactivateToken(errorMessage: string): Promise<void> {
  const tokenMatch = /Expo(?:nent)?PushToken\[[^\]]+\]/.exec(errorMessage);
  if (tokenMatch) { await query('UPDATE push_tokens SET is_active = FALSE WHERE token = $1', [tokenMatch[0]]); logger.info({ token: tokenMatch[0] }, 'Deactivated invalid push token'); }
}
