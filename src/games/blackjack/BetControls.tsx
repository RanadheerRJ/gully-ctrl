import { motion, useReducedMotion } from 'framer-motion';
import { Button } from '../../components/Button';
import { ChipStack } from '../../components/ChipStack';
import { playUi, vibrate } from '../../lib/sound';
import { formatChips } from '../../lib/format';

/** One-tap stake shortcuts, as multiples of the table minimum. */
const QUICK = [1, 2, 5, 10] as const;

/**
 * Bet sizing for one hand.
 *
 * The table is minimum-stake based ("10 a hand"), so the stakes are multiples
 * of the table minimum rather than a ladder of absolute chip values — that
 * keeps every button meaningful whatever the host set the minimum to. The bet
 * is always visible as chips and as a number, and the button says exactly how
 * much will leave the balance.
 */
export function BetControls({
  bet,
  setBet,
  min,
  max,
  balance,
  seconds,
  onBet,
  busy,
}: {
  bet: number;
  setBet: (n: number) => void;
  min: number;
  max: number;
  balance: number;
  seconds: number | null;
  onBet: () => void;
  busy: boolean;
}) {
  const reduced = useReducedMotion();

  // Round stakes down to the table minimum, and only offer what is affordable.
  const largest = Math.max(1, Math.floor(max / min));
  const quick: { mult: number; amount: number }[] = QUICK.filter((m) => m <= largest).map(
    (m) => ({ mult: m, amount: m * min }),
  );
  const top = { mult: largest, amount: largest * min };
  const merged = [...quick];
  if (!merged.some((q) => q.amount === top.amount)) merged.push(top);

  const step = (dir: 1 | -1) => {
    const next = bet + dir * min;
    const clamped = Math.min(max, Math.max(min, next));
    if (clamped === bet) return;
    setBet(clamped);
    playUi('chips');
    vibrate(6);
  };

  const pick = (amount: number) => {
    if (amount === bet) return;
    setBet(amount);
    playUi('chips');
    vibrate(6);
  };

  const canRaise = bet + min <= max;
  const canLower = bet - min >= min;

  return (
    <div className="px-3">
      {/* ── stake readout: chips, amount, and what is left afterwards ── */}
      <div className="mb-2 rounded-2xl border-2 border-gold/35 bg-night-2/90 px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ChipStack amount={bet} size={26} label={false} />
            <div className="leading-tight">
              <div className="font-num text-lg font-bold text-cream">{formatChips(bet)}</div>
              <div className="text-[10px] uppercase tracking-wider text-dusty">
                chips · {bet / min}× the {formatChips(min)} minimum
              </div>
            </div>
          </div>
          {seconds !== null && (
            <span
              className={`rounded-full px-2 py-0.5 font-num text-[11px] ${
                seconds <= 5 ? 'bg-chilli/20 text-chilli' : 'bg-gold/15 text-gold'
              }`}
            >
              {seconds}s to bet
            </span>
          )}
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[11px]">
          <span className="text-dusty">
            Balance <span className="font-num text-cream/80">{formatChips(balance)}</span>
          </span>
          <span className={balance - bet < 0 ? 'text-chilli' : 'text-dusty'}>
            After bet{' '}
            <span className={`font-num ${balance - bet < 0 ? 'text-chilli' : 'text-cream/80'}`}>
              {formatChips(balance - bet)}
            </span>
          </span>
        </div>
      </div>

      {/* ── - / + with the table minimum as the step ── */}
      <div className="mb-2 flex items-stretch gap-2">
        <button
          type="button"
          onClick={() => step(-1)}
          disabled={!canLower}
          aria-label={`Bet ${formatChips(Math.max(min, bet - min))} — one minimum less`}
          className="flex min-h-14 w-16 items-center justify-center rounded-2xl border-2 border-cream/20 bg-night-2 font-num text-2xl text-cream active:scale-95 disabled:opacity-35"
        >
          −
        </button>
        <div className="flex flex-1 items-center justify-center rounded-2xl border-2 border-cream/10 bg-night px-2 text-center">
          <span className="text-[11px] leading-tight text-dusty">
            Tap <span className="text-cream">−</span> / <span className="text-cream">+</span> to
            change by <span className="font-num text-cream">{formatChips(min)}</span>
          </span>
        </div>
        <button
          type="button"
          onClick={() => step(1)}
          disabled={!canRaise}
          aria-label={`Bet ${formatChips(Math.min(max, bet + min))} — one minimum more`}
          className="flex min-h-14 w-16 items-center justify-center rounded-2xl border-2 border-cream/20 bg-night-2 font-num text-2xl text-cream active:scale-95 disabled:opacity-35"
        >
          +
        </button>
      </div>

      {/* ── quick stakes ── */}
      <div className="mb-2 flex gap-1.5">
        {merged.map((q) => {
          const active = q.amount === bet;
          return (
            <button
              key={q.amount}
              type="button"
              onClick={() => pick(q.amount)}
              aria-pressed={active}
              className={`min-h-11 flex-1 rounded-xl border-2 px-1 font-num text-xs transition ${
                active
                  ? 'border-gold bg-gold/15 text-gold'
                  : 'border-cream/12 bg-night-2 text-dusty active:scale-95'
              }`}
            >
              {q.mult === largest && q.mult !== 1 ? 'All in' : `${q.mult}×`}
              <span className={`block text-[10px] ${active ? 'text-gold/80' : 'text-dusty/80'}`}>
                {formatChips(q.amount)}
              </span>
            </button>
          );
        })}
      </div>

      <motion.div
        animate={reduced ? {} : { scale: [1, 1.015, 1] }}
        transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
      >
        <Button full size="lg" onClick={onBet} loading={busy} disabled={busy || bet > max}>
          Bet {formatChips(bet)} chips
        </Button>
      </motion.div>
      <p className="mt-1 text-center text-[10px] text-dusty">
        Pays 1:1 · blackjack 3:2 · table limit {formatChips(max)}
      </p>
    </div>
  );
}
