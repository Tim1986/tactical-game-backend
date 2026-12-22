/**
 * Online skin earning (mobile DECISIONS_FOR_REVIEW.md MODEL-9; owner 12-21: "Skins are all either
 * earned by playing online matches or with the unlock").
 *
 * RULE (draft, owner to confirm):
 *  - Only finished ONLINE matches against another person count: ranked queue, friend challenge or
 *    invite. Never AI (is_pve), puzzles or campaigns (those never reach this table).
 *  - Win, lose or draw all count: a match played is a match played.
 *  - A forfeit or timeout before turn 3 does not count (for either player).
 *  - Against the same opponent, at most 2 matches count per UTC day (stops two friends farming).
 *  - Each counted match gives +1 to EVERY class that was on your team.
 *  - Every MATCHES_PER_SKIN (3) points on a class earns that class's next skin. The app decides
 *    which skin is "next" (it knows which art exists); the server only counts.
 * The rule is applied on read, so changing it re-scores history without touching data.
 */
import type { PoolClient } from 'pg';
import { query } from '../db/pool.js';

export const MATCHES_PER_SKIN = 3;
export const MIN_TURNS_FOR_FORFEIT = 3;
export const SAME_OPPONENT_DAILY_CAP = 2;

export interface CreditRow {
  match_id: string;
  opponent_id: string;
  class_slugs: string[];
  turn_count: number;
  ended_by: 'play' | 'forfeit';
  won: boolean;
  finished_at: string | Date;
}

export interface ClassProgress { counted: number; earned: number; nextIn: number }
export interface SkinEarning {
  matchesPerSkin: number;
  countedMatches: number;
  perClass: Record<string, ClassProgress>;
}

/** Pure: apply the MODEL-9 rule to a player's credit rows (any order). */
export function computeSkinEarning(rows: readonly CreditRow[]): SkinEarning {
  const sorted = [...rows].sort((a, b) => new Date(a.finished_at).getTime() - new Date(b.finished_at).getTime()
    || a.match_id.localeCompare(b.match_id));
  const perOppDay = new Map<string, number>();
  const counts: Record<string, number> = {};
  let countedMatches = 0;
  for (const r of sorted) {
    if (r.ended_by === 'forfeit' && r.turn_count < MIN_TURNS_FOR_FORFEIT) continue;
    const day = new Date(r.finished_at).toISOString().slice(0, 10);
    const key = `${r.opponent_id}|${day}`;
    const n = perOppDay.get(key) ?? 0;
    if (n >= SAME_OPPONENT_DAILY_CAP) continue;
    perOppDay.set(key, n + 1);
    countedMatches++;
    for (const slug of new Set(r.class_slugs)) counts[slug] = (counts[slug] ?? 0) + 1;
  }
  const perClass: Record<string, ClassProgress> = {};
  for (const [slug, counted] of Object.entries(counts)) {
    perClass[slug] = { counted, earned: Math.floor(counted / MATCHES_PER_SKIN), nextIn: MATCHES_PER_SKIN - (counted % MATCHES_PER_SKIN) };
  }
  return { matchesPerSkin: MATCHES_PER_SKIN, countedMatches, perClass };
}

export async function getSkinEarning(userId: string): Promise<SkinEarning> {
  const { rows } = await query<CreditRow>(
    `SELECT match_id, opponent_id, class_slugs, turn_count, ended_by, won, finished_at
       FROM online_match_credits WHERE user_id = $1`,
    [userId],
  );
  return computeSkinEarning(rows);
}

/**
 * Called from finalizeMatch inside its transaction, after the match row is completed. Writes one
 * row per human player of an ONLINE match. The caller wraps it in a savepoint: a failure here must
 * never undo a finished match.
 */
export async function recordOnlineMatchCredits(
  client: Pick<PoolClient, 'query'>,
  m: { id: string; is_pve: boolean; player_one_id: string; player_two_id: string },
  comps: { p1: string[]; p2: string[] },
  winnerId: string | null,
  turnCount: number,
  endedBy: 'play' | 'forfeit',
): Promise<number> {
  if (m.is_pve) return 0;
  const seats = [[m.player_one_id, m.player_two_id, comps.p1], [m.player_two_id, m.player_one_id, comps.p2]] as const;
  for (const [uid, opp, slugs] of seats) {
    await client.query(
      `INSERT INTO online_match_credits (user_id, match_id, opponent_id, class_slugs, turn_count, ended_by, won)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (user_id, match_id) DO NOTHING`,
      [uid, m.id, opp, [...slugs], turnCount, endedBy, winnerId === uid],
    );
  }
  return 2;
}
