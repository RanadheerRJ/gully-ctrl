import { describe, expect, it } from 'vitest';
import { CHIP_COLORS, chipsForAmount, chipLabel, denomFor, DENOMS } from '../components/ChipStack';

// ══════════════════════════════════════════════════════════════════════════════
//  Chip maths. The old ladder started at 10, so a 2-chip table minimum — and
//  any stake of 2, 5 or 7 — broke down to *zero chips* and drew an empty stack.
//  Bets at the smallest table read as "broken", which is what prompted the
//  rewrite.
// ══════════════════════════════════════════════════════════════════════════════

describe('chipsForAmount', () => {
  it('renders at least one chip for every stake from 1 to 600', () => {
    for (let amount = 1; amount <= 600; amount++) {
      const parts = chipsForAmount(amount);
      expect(parts.length, `amount ${amount} produced no chips`).toBeGreaterThan(0);
      expect(parts.every((p) => p.count > 0)).toBe(true);
    }
  });

  it('covers the amount without ever under-paying it', () => {
    for (let amount = 1; amount <= 600; amount++) {
      const total = chipsForAmount(amount).reduce((sum, p) => sum + p.denom * p.count, 0);
      expect(total, `amount ${amount}`).toBeGreaterThanOrEqual(amount);
    }
  });

  it('uses the fewest chips when the amount divides evenly', () => {
    expect(chipsForAmount(50)).toEqual([{ denom: 50, count: 1 }]);
    expect(chipsForAmount(100)).toEqual([{ denom: 100, count: 1 }]);
    expect(chipsForAmount(500)).toEqual([{ denom: 500, count: 1 }]);
    // 176 is not expressible exactly, so the leftover rounds up to one 5-chip
    // rather than being dropped (which used to draw a short stack).
    expect(chipsForAmount(176)).toEqual([
      { denom: 100, count: 1 },
      { denom: 50, count: 1 },
      { denom: 25, count: 1 },
      { denom: 5, count: 1 },
    ]);
  });

  it('handles the small table minimums exactly', () => {
    expect(chipsForAmount(2)).toEqual([{ denom: 5, count: 1 }]);
    expect(chipsForAmount(5)).toEqual([{ denom: 5, count: 1 }]);
    expect(chipsForAmount(10)).toEqual([{ denom: 10, count: 1 }]);
    expect(chipsForAmount(25)).toEqual([{ denom: 25, count: 1 }]);
  });

  it('returns nothing only for a zero stake', () => {
    expect(chipsForAmount(0)).toEqual([]);
    expect(chipsForAmount(-40)).toEqual([]);
  });
});

describe('chip faces', () => {
  it('has a colour for every denomination', () => {
    for (const d of DENOMS) expect(CHIP_COLORS[d]).toBeDefined();
  });

  it('maps any amount to a denomination we can draw', () => {
    for (const amount of [1, 2, 5, 15, 30, 99, 250, 999, 5000]) {
      expect(CHIP_COLORS[denomFor(amount)]).toBeDefined();
    }
  });

  it('keeps every label short enough to fit on a chip', () => {
    for (const amount of [5, 10, 25, 50, 100, 500, 1000, 2500]) {
      expect(chipLabel(amount).length).toBeLessThanOrEqual(4);
    }
    expect(chipLabel(1000)).toBe('1k');
    expect(chipLabel(2500)).toBe('2.5k');
  });
});
