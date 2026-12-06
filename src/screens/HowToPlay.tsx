import { Link } from 'react-router-dom';
import { Button } from '../components/Button';
import { Card, SectionTitle } from '../components/Card';
import { PlayingCard } from '../components/PlayingCard';

export default function HowToPlay() {
  return (
    <div className="px-4 pt-[calc(var(--safe-top)+1rem)]">
      <h1 className="mb-1 text-xl text-cream">How to play</h1>
      <p className="mb-4 text-sm text-dusty">Blackjack, in plain gully language.</p>

      <Card className="mb-3">
        <SectionTitle>🎯 The goal</SectionTitle>
        <p className="text-sm leading-relaxed text-cream/90">
          Get closer to <strong className="text-gold">21</strong> than the dealer — without going
          over. Number cards are face value, face cards count 10, and an Ace is 1 or 11, whichever
          helps you.
        </p>
      </Card>

      <Card className="mb-3">
        <SectionTitle>🃏 A round</SectionTitle>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-cream/90">
          <li>
            <strong>Bet</strong> — you get 20 seconds. Bets are taken from your chips when placed.
          </li>
          <li>
            <strong>Deal</strong> — everyone gets two cards, the dealer gets two (one face-down).
          </li>
          <li>
            <strong>Your move</strong> — in seat order. <em>Hit</em> for another card, <em>Stand</em>{' '}
            to keep what you have, or <em>Double</em> to double your bet and take exactly one more
            card.
          </li>
          <li>
            <strong>Dealer plays</strong> — reveals the hidden card and keeps drawing until 17 or
            more. The dealer stands on all 17s.
          </li>
        </ol>
      </Card>

      <Card className="mb-3">
        <SectionTitle>💸 Payouts</SectionTitle>
        <ul className="space-y-1 text-sm text-cream/90">
          <li>
            Blackjack (21 on your first two cards) pays <strong className="text-gold">3:2</strong>.
          </li>
          <li>Beat the dealer by 1:1.</li>
          <li>Same total as the dealer is a push — your bet comes back.</li>
          <li>Over 21 is a bust — you lose that bet.</li>
        </ul>
      </Card>

      <Card className="mb-3">
        <SectionTitle>🧠 Hand totals</SectionTitle>
        <div className="mb-2 flex items-center gap-3">
          <div className="flex">
            <PlayingCard card="AS" size="xs" index={0} deal={false} />
            <PlayingCard card="KH" size="xs" index={1} deal={false} />
          </div>
          <p className="text-sm text-cream/90">
            <strong className="text-gold">21</strong> — Ace + King. That’s Blackjack!
          </p>
        </div>
        <div className="mb-2 flex items-center gap-3">
          <div className="flex">
            <PlayingCard card="AS" size="xs" index={0} deal={false} />
            <PlayingCard card="9D" size="xs" index={1} deal={false} />
            <PlayingCard card="AC" size="xs" index={2} deal={false} />
          </div>
          <p className="text-sm text-cream/90">
            <strong>21</strong> — the second Ace counts 1 instead of 11.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex">
            <PlayingCard card="KS" size="xs" index={0} deal={false} />
            <PlayingCard card="QH" size="xs" index={1} deal={false} />
            <PlayingCard card="2D" size="xs" index={2} deal={false} />
          </div>
          <p className="text-sm text-chilli">22 — bust. Too greedy.</p>
        </div>
      </Card>

      <Card className="mb-3">
        <SectionTitle>⏱️ Timers & reconnects</SectionTitle>
        <p className="text-sm leading-relaxed text-cream/90">
          Each turn has 20 seconds — run out and you auto-stand. Refresh or lose signal and your
          seat is held for 60 seconds. Bets and payouts are saved server-side, so a crash can never
          lose you chips.
        </p>
      </Card>

      <Card className="mb-4 border-marigold/30 bg-marigold/5">
        <p className="text-sm text-cream/90">
          <strong className="text-marigold">Play money only.</strong> Chips have no real-world
          value and can’t be bought or cashed out. 18+ · Play responsibly.
        </p>
      </Card>

      <Link to="/lobby" className="block pb-6">
        <Button full size="lg">
          Find a table
        </Button>
      </Link>
    </div>
  );
}
