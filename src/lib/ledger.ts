/**
 * A tiny, dependency-free mirror of the server-side chip ledger rules.
 *
 * The real ledger lives in Postgres (`credit_chips`, append-only
 * `chip_transactions`, `profiles.chips >= 0`). This module exists so the same
 * invariants are unit-tested in CI and can be reused for optimistic UI updates:
 *
 *   • balances can never go below zero
 *   • a (reason, refId) pair is applied at most once — retries are no-ops
 *   • the balance is always the replay of the append-only history
 */

export type TxReason =
  | 'signup_bonus'
  | 'puzzle_reward'
  | 'bet'
  | 'win'
  | 'push'
  | 'daily_bonus'
  | 'refund'
  | 'streak_bonus'
  | 'adjustment';

export interface LedgerEntry {
  amount: number;
  reason: TxReason;
  refId?: string;
}

export interface ApplyResult {
  ok: boolean;
  balance: number;
  entries: LedgerEntry[];
}

const keyOf = (e: LedgerEntry) => `${e.reason}::${e.refId ?? ''}`;

/** Apply one transaction on top of a balance + history (idempotent per ref). */
export function applyTransaction(
  balance: number,
  entry: LedgerEntry,
  entries: LedgerEntry[],
): ApplyResult {
  if (!Number.isInteger(entry.amount) || entry.amount === 0) {
    return { ok: false, balance, entries };
  }

  if (entry.refId) {
    const key = keyOf(entry);
    if (entries.some((e) => keyOf(e) === key)) {
      return { ok: true, balance, entries }; // already applied — no-op
    }
  }

  const next = balance + entry.amount;
  if (next < 0) return { ok: false, balance, entries };

  return { ok: true, balance: next, entries: [...entries, entry] };
}

/** Rebuild a balance from history only (used to verify the stored total). */
export function replay(entries: LedgerEntry[]): number {
  return entries.reduce((sum, e) => sum + e.amount, 0);
}
