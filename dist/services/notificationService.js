"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notifyUser = notifyUser;
exports.notifyMatchPlayers = notifyMatchPlayers;
exports.checkReceipts = checkReceipts;
exports.deactivateToken = deactivateToken;
const expo_server_sdk_1 = require("expo-server-sdk");
const pool_js_1 = require("../db/pool.js");
const index_js_1 = require("../config/index.js");
const logger_js_1 = require("../utils/logger.js");
const expo = new expo_server_sdk_1.Expo({
    accessToken: index_js_1.config.expo.accessToken || undefined,
});
function buildPayload(type, data) {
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
async function notifyUser(userId, type, data = {}) {
    try {
        await sendPush(userId, type, data);
    }
    catch (err) {
        logger_js_1.logger.error({ err, userId, type }, 'Push notification failed (non-fatal)');
    }
}
async function sendPush(userId, type, data) {
    const payload = buildPayload(type, data);
    if (!index_js_1.config.expo.accessToken) {
        logger_js_1.logger.info({ userId, type, payload }, '[DEV] Push notification (not sent - no EXPO_ACCESS_TOKEN)');
        return;
    }
    const result = await (0, pool_js_1.query)('SELECT token FROM push_tokens WHERE user_id = $1 AND is_active = TRUE', [userId]);
    if (result.rows.length === 0) {
        logger_js_1.logger.debug({ userId }, 'No push tokens found for user');
        return;
    }
    const messages = result.rows.filter((row) => expo_server_sdk_1.Expo.isExpoPushToken(row.token)).map((row) => ({ to: row.token, sound: 'default', title: payload.title, body: payload.body, data: payload.data }));
    if (messages.length === 0) {
        logger_js_1.logger.warn({ userId }, 'No valid Expo push tokens found');
        return;
    }
    try {
        const chunks = expo.chunkPushNotifications(messages);
        const tickets = [];
        for (const chunk of chunks) {
            const chunkTickets = await expo.sendPushNotificationsAsync(chunk);
            tickets.push(...chunkTickets);
        }
        // Tickets come back in message order, so map each to its token directly.
        const flat = chunks.flat();
        const receiptTokens = new Map();
        for (let i = 0; i < tickets.length; i++) {
            const ticket = tickets[i];
            const to = flat[i]?.to;
            const tokenStr = typeof to === 'string' ? to : undefined;
            if (ticket.status === 'error') {
                logger_js_1.logger.error({ ticket }, 'Push notification error');
                if (ticket.details?.error === 'DeviceNotRegistered')
                    await deactivateToken(tokenStr ?? ticket.message);
            }
            else if (ticket.id && tokenStr) {
                receiptTokens.set(ticket.id, tokenStr);
            }
        }
        // Audit 10: DeviceNotRegistered mostly arrives in RECEIPTS, not tickets.
        if (receiptTokens.size > 0)
            scheduleReceiptCheck(receiptTokens);
        logger_js_1.logger.info({ userId, type, count: messages.length }, 'Push notifications sent');
    }
    catch (err) {
        logger_js_1.logger.error({ err, userId, type }, 'Failed to send push notification');
    }
}
async function notifyMatchPlayers(playerOneId, playerTwoId, type, data = {}) {
    await Promise.allSettled([notifyUser(playerOneId, type, data), notifyUser(playerTwoId, type, data)]);
}
const RECEIPT_DELAY_MS = 15 * 60 * 1000;
function scheduleReceiptCheck(receiptTokens) {
    const t = setTimeout(() => {
        checkReceipts(receiptTokens).catch((err) => logger_js_1.logger.warn({ err }, 'Push receipt check failed (non-fatal)'));
    }, RECEIPT_DELAY_MS);
    t.unref?.();
}
/** Fetch Expo receipts and deactivate tokens Expo reports as unregistered. */
async function checkReceipts(receiptTokens) {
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
async function deactivateToken(errorMessage) {
    const tokenMatch = /Expo(?:nent)?PushToken\[[^\]]+\]/.exec(errorMessage);
    if (tokenMatch) {
        await (0, pool_js_1.query)('UPDATE push_tokens SET is_active = FALSE WHERE token = $1', [tokenMatch[0]]);
        logger_js_1.logger.info({ token: tokenMatch[0] }, 'Deactivated invalid push token');
    }
}
//# sourceMappingURL=notificationService.js.map