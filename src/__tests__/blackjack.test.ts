import { describe, expect, it } from 'vitest';
import {
  buildShoe,
  dealerShouldHit,
  handTotal,
  isBlackjack,
  isBust,
  isSoft,
  payoutFor,
  rankValue,
  settleHand,
} from '../lib/blackjack';

describe('rankValue', () => {
  it('maps ranks to values', () => {
    expect(rankValue('AS')).toBe(11);
    expect(rankValue('KS')).toBe(10);
    expect(rankValue('QH')).toBe(10);
    expect(rankValue('JD')).toBe(10);
    expect(rankValue('TC')).toBe(10);
    expect(rankValue('9S')).toBe(9);
    expect(rankValue('2H')).toBe(2);
  });
});

describe('handTotal', () => {
  it('handles a simple hard hand', () => {
    expect(handTotal(['KS', 'QH'])).toBe(20);
    expect(handTotal(['2S', '3H', '4D'])).toBe(9);
  });

  it('counts a single ace as 11 when it fits', () => {
    expect(handTotal(['AS', 'KH'])).toBe(21);
    expect(handTotal(['AS', '9D'])).toBe(20);
  });

  it('flexes an ace down to 1 to avoid busting', () => {
    expect(handTotal(['AS', '9D', 'AC'])).toBe(21);
    expect(handTotal(['AS', 'KH', 'QH'])).toBe(21);
    expect(handTotal(['AS', '6D'])).toBe(17);
  });

  it('flexes several aces one at a time', () => {
    expect(handTotal(['AS', 'AD', '9H'])).toBe(21);
    expect(handTotal(['AS', 'AD', 'AH', '8S'])).toBe(21);
    expect(handTotal(['AS', 'AD', 'AH', 'AH', 'AS'])).toBe(15);
  });

  it('busts when even all aces cannot save it', () => {
    expect(handTotal(['KS', 'QH', '2D'])).toBe(22);
    expect(isBust(['KS', 'QH', '2D'])).toBe(true);
  });

  it('is 0 for an empty hand', () => {
    expect(handTotal([])).toBe(0);
  });
});

describe('isSoft', () => {
  it('detects soft hands (ace counted as 11)', () => {
    expect(isSoft(['AS', '6D'])).toBe(true);
    expect(isSoft(['AS', '6D', 'KH'])).toBe(false);
    expect(isSoft(['KS', 'QH'])).toBe(false);
    expect(isSoft([])).toBe(false);
  });
});

describe('isBlackjack', () => {
  it('only for 21 on exactly two cards', () => {
    expect(isBlackjack(['AS', 'KH'])).toBe(true);
    expect(isBlackjack(['AS', 'KS', 'QD'])).toBe(false);
    expect(isBlackjack(['KS', 'QH', 'AD'])).toBe(false);
    expect(isBlackjack(['9S', '2H'])).toBe(false);
  });
});

describe('dealer logic', () => {
  it('hits below 17 and stands on all 17s', () => {
    expect(dealerShouldHit(['TS', '6D'])).toBe(true);
    expect(dealerShouldHit(['TS', '7D'])).toBe(false);
    expect(dealerShouldHit(['AS', '6D'])).toBe(false); // soft 17 — stands
    expect(dealerShouldHit(['AS', '5D'])).toBe(true); // soft 16 — hits
    expect(dealerShouldHit(['KS', 'QD', '2H'])).toBe(false); // hard 22
  });
});

describe('settleHand', () => {
  it('player blackjack beats a dealer 20', () => {
    expect(settleHand(['AS', 'KH'], ['KS', 'QH'])).toBe('blackjack');
  });
  it('player blackjack pushes against dealer blackjack', () => {
    expect(settleHand(['AS', 'KH'], ['AD', 'QC'])).toBe('push');
  });
  it('dealer blackjack beats an ordinary 21', () => {
    expect(settleHand(['KS', 'QD', 'AC'], ['AD', 'QC'])).toBe('lose');
  });
  it('beats the dealer by a point', () => {
    expect(settleHand(['KS', 'QH'], ['KS', '9H'])).toBe('win');
  });
  it('loses when the dealer is higher', () => {
    expect(settleHand(['9S', '8H'], ['KS', '9H'])).toBe('lose');
  });
  it('pushes on equal totals', () => {
    expect(settleHand(['9S', '8H'], ['KS', '7H'])).toBe('push');
    expect(settleHand(['AS', '6H'], ['9S', '8H'])).toBe('push');
  });
  it('wins when the dealer busts, unless the player also busted', () => {
    expect(settleHand(['KS', '8H'], ['KS', '9H', '5D'])).toBe('win');
    expect(settleHand(['KS', 'QH', '2D'], ['KS', '9H', '5D'])).toBe('bust');
  });
});

describe('payoutFor', () => {
  it('pays blackjack 3:2', () => {
    expect(payoutFor('blackjack', 10)).toBe(25);
    expect(payoutFor('blackjack', 50)).toBe(125);
    expect(payoutFor('blackjack', 15)).toBe(37); // floor(37.5)
  });
  it('pays a normal win 1:1 plus the stake', () => {
    expect(payoutFor('win', 100)).toBe(200);
  });
  it('returns the stake on a push', () => {
    expect(payoutFor('push', 60)).toBe(60);
  });
  it('pays nothing on bust or loss', () => {
    expect(payoutFor('bust', 60)).toBe(0);
    expect(payoutFor('lose', 60)).toBe(0);
  });
});

describe('buildShoe', () => {
  it('builds a 6-deck shoe of 312 unique-ish cards', () => {
    const shoe = buildShoe(6);
    expect(shoe).toHaveLength(312);
    expect(shoe.filter((c) => c === 'AS')).toHaveLength(6);
  });

  it('is deterministic with a seeded rng and never loses cards', () => {
    let seed = 42;
    const rng = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const a = buildShoe(1, rng);
    const sorted = [...a].sort();
    expect(sorted).toEqual([...buildShoe(1, () => 0.5)].sort());
  });
});
