import { describe, expect, it } from 'vitest';
import { applyTransaction, type LedgerEntry, replay } from '../lib/ledger';

const tx = (amount: number, reason: LedgerEntry['reason'], ref?: string): LedgerEntry => ({
  amount,
  reason,
  refId: ref,
});

describe('chip ledger mirror', () => {
  it('credits the signup bonus exactly once', () => {
    const once = applyTransaction(0, tx(100, 'signup_bonus', 'signup'), []);
    const twice = applyTransaction(once.balance, tx(100, 'signup_bonus', 'signup'), once.entries);
    expect(once.balance).toBe(100);
    expect(twice.balance).toBe(100);
    expect(twice.entries).toHaveLength(1);
  });

  it('refuses to go below zero', () => {
    const res = applyTransaction(50, tx(-60, 'bet'), []);
    expect(res.ok).toBe(false);
    expect(res.balance).toBe(50);
    expect(res.entries).toHaveLength(0);
  });

  it('is idempotent per (reason, ref) — retries never double-charge', () => {
    const bet = tx(-50, 'bet', 'round:1:alice:bet');
    const first = applyTransaction(200, bet, []);
    const retry = applyTransaction(first.balance, bet, first.entries);
    expect(first.balance).toBe(150);
    expect(retry.balance).toBe(150);
    expect(retry.entries).toHaveLength(1);
  });

  it('settles a winning round: bet out, payout in', () => {
    let balance = 100;
    let entries: LedgerEntry[] = [];
    for (const t of [tx(-50, 'bet', 'r1:bet'), tx(125, 'win', 'r1:payout')]) {
      const res = applyTransaction(balance, t, entries);
      expect(res.ok).toBe(true);
      balance = res.balance;
      entries = res.entries;
    }
    expect(balance).toBe(175);
    expect(entries.map((e) => e.amount)).toEqual([-50, 125]);
  });

  it('replays an append-only ledger to the same balance', () => {
    const entries = [tx(100, 'signup_bonus', 'signup'), tx(-10, 'bet', 'a'), tx(20, 'win', 'b'), tx(50, 'daily_bonus', 'daily:2026-12-06')];
    expect(replay(entries)).toBe(160);
  });
});
