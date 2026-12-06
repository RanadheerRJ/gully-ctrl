import { motion } from 'framer-motion';

/** Denomination → colour token (10 Cream, 50 Marigold, 100 Chilli, 500 Felt, 1000 Bubblegum, 5000 Gold). */
export const CHIP_COLORS: Record<number, { face: string; edge: string; text: string }> = {
  10: { face: '#FFF4DC', edge: '#D8C9A6', text: '#3A2A10' },
  50: { face: '#FF7A1A', edge: '#B64F07', text: '#2A1204' },
  100: { face: '#E63946', edge: '#9C1D28', text: '#FFF4DC' },
  500: { face: '#0B4D3A', edge: '#052F23', text: '#FFF4DC' },
  1000: { face: '#E64A9B', edge: '#9C225F', text: '#FFF4DC' },
  5000: { face: '#F5B335', edge: '#A97612', text: '#2A1704' },
};

/** Break an amount into the fewest chip denominations. */
export function chipsForAmount(amount: number): { denom: number; count: number }[] {
  const denoms = [5000, 1000, 500, 100, 50, 10];
  let left = Math.max(0, Math.round(amount));
  const out: { denom: number; count: number }[] = [];
  for (const d of denoms) {
    const count = Math.floor(left / d);
    if (count > 0) out.push({ denom: d, count });
    left -= count * d;
  }
  return out;
}

export function Chip({ denom, size = 30 }: { denom: number; size?: number }) {
  const c = CHIP_COLORS[denom] ?? CHIP_COLORS[10]!;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <circle cx="20" cy="20" r="19" fill={c.edge} />
      <circle cx="20" cy="20" r="17" fill={c.face} />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <rect
          key={a}
          x="18.5"
          y="1.5"
          width="3"
          height="7"
          rx="1.4"
          fill={c.edge}
          transform={`rotate(${a} 20 20)`}
        />
      ))}
      <circle cx="20" cy="20" r="10.5" fill="none" stroke={c.edge} strokeWidth="1.4" strokeDasharray="2 2.6" />
      <text
        x="20"
        y="21"
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={denom >= 1000 ? 8 : 10}
        fontFamily="'Space Mono', monospace"
        fontWeight="700"
        fill={c.text}
      >
        {denom >= 1000 ? `${denom / 1000}k` : denom}
      </text>
    </svg>
  );
}

/** A neat stack of chips for an amount, with an optional "flying bet" animation. */
export function ChipStack({
  amount,
  size = 26,
  maxStacks = 4,
  label = true,
}: {
  amount: number;
  size?: number;
  maxStacks?: number;
  label?: boolean;
}) {
  const parts = chipsForAmount(amount).slice(0, maxStacks);
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex items-end">
        {parts.map((p, i) => (
          <div key={p.denom} className="-ml-1.5 first:ml-0" style={{ zIndex: i }}>
            {Array.from({ length: Math.min(p.count, 3) }, (_, k) => (
              <div
                key={k}
                style={{ marginTop: k === 0 ? 0 : -size * 0.72, zIndex: 10 - k, position: 'relative' }}
              >
                <Chip denom={p.denom} size={size} />
              </div>
            ))}
          </div>
        ))}
      </div>
      {label && amount > 0 && (
        <span className="font-num text-xs text-cream/90">{amount.toLocaleString('en-IN')}</span>
      )}
    </div>
  );
}

/** Chips that fly in when a bet is placed. */
export function FlyingChip({ amount }: { amount: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24, scale: 0.5 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -18, scale: 0.7 }}
      transition={{ type: 'spring', stiffness: 320, damping: 18 }}
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
    >
      <ChipStack amount={amount} size={22} label={false} />
    </motion.div>
  );
}
