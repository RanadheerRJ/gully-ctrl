/**
 * Client-side *mirrors* of the pure SQL rules — used only for presentation
 * (hand totals while cards animate) and for the unit tests. The authoritative
 * engine lives in supabase/migrations/*_blackjack.sql.
 */
export type Card = string;

export function rankValue(card: Card): number {
  const r = card.slice(0, 1);
  if (r === 'A') return 11;
  if (r === 'T' || r === 'J' || r === 'Q' || r === 'K') return 10;
  const n = Number(r);
  return Number.isFinite(n) ? n : 0;
}

export function handTotal(cards: Card[]): number {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    total += rankValue(card);
    if (card.slice(0, 1) === 'A') aces += 1;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

export function isSoft(cards: Card[]): boolean {
  if (cards.length === 0) return false;
  const hard = cards.reduce((sum, c) => sum + (c.slice(0, 1) === 'A' ? 1 : rankValue(c)), 0);
  return handTotal(cards) !== hard;
}

export function isBlackjack(cards: Card[]): boolean {
  return cards.length === 2 && handTotal(cards) === 21;
}

export function isBust(cards: Card[]): boolean {
  return handTotal(cards) > 21;
}

/** Dealer hits until 17; stands on all 17s (soft or hard). */
export function dealerShouldHit(cards: Card[]): boolean {
  return handTotal(cards) < 17;
}

export type HandResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';

export function settleHand(player: Card[], dealer: Card[]): HandResult {
  const p = handTotal(player);
  const d = handTotal(dealer);
  if (p > 21) return 'bust';
  if (isBlackjack(player) && isBlackjack(dealer)) return 'push';
  if (isBlackjack(player)) return 'blackjack';
  if (isBlackjack(dealer)) return 'lose';
  if (d > 21) return 'win';
  if (p > d) return 'win';
  if (p === d) return 'push';
  return 'lose';
}

/** Cash returned including the stake: blackjack 3:2, win 1:1, push → stake. */
export function payoutFor(result: HandResult, bet: number): number {
  switch (result) {
    case 'blackjack':
      return Math.floor(bet * 2.5);
    case 'win':
      return bet * 2;
    case 'push':
      return bet;
    default:
      return 0;
  }
}

/** Build a 6-deck shoe and shuffle it (used by tests/demo only). */
export function buildShoe(decks = 6, rng: () => number = Math.random): Card[] {
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
  const suits = ['S', 'H', 'D', 'C'];
  const shoe: Card[] = [];
  for (let d = 0; d < decks; d++) for (const r of ranks) for (const s of suits) shoe.push(r + s);
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j]!, shoe[i]!];
  }
  return shoe;
}
