import { motion } from 'framer-motion';

/**
 * Chip denominations, smallest first.
 *
 * 5 is the floor because the table minimum can be as low as 2 — with a 10-only
 * ladder, amounts like 2, 5 and 7 broke down to *nothing* and rendered an empty
 * stack, which is why small bets looked broken.
 */
export const DENOMS = [5, 10, 25, 50, 100, 500] as const;

/** Denomination → colour tokens. Each face clears 4.5:1 against its label. */
export const CHIP_COLORS: Record<number, { face: string; edge: string; text: string }> = {
  5: { face: '#F2E4C4', edge: '#B09A6E', text: '#3A2A10' },
  10: { face: '#7FD8C4', edge: '#2F8F7B', text: '#04302A' },
  25: { face: '#F5B335', edge: '#A97612', text: '#2A1704' },
  50: { face: '#FF7A1A', edge: '#B64F07', text: '#2A1204' },
  100: { face: '#E63946', edge: '#9C1D28', text: '#FFF4DC' },
  500: { face: '#0B4D3A', edge: '#052F23', text: '#FFF4DC' },
};

/** Fallback face for amounts that are not a single denomination. */
const MIXED = { face: '#2A2440', edge: '#8577C9', text: '#FFF4DC' };

const ALL_DENOMS = [...DENOMS].sort((a, b) => b - a);

/**
 * Break an amount into chip denominations, largest first.
 *
 * Guarantees a readable result for *every* positive amount: the remainder is
 * rounded up to the nearest denomination that divides evenly, instead of being
 * dropped (the stack always renders) or rounded to a wildly bigger chip (a
 * 2-chip stake must not draw a 500).
 */
export function chipsForAmount(amount: number): { denom: number; count: number }[] {
  let left = Math.max(0, Math.round(amount));
  if (left === 0) return [];
  const out: { denom: number; count: number }[] = [];
  for (const d of ALL_DENOMS) {
    const count = Math.floor(left / d);
    if (count > 0) out.push({ denom: d, count });
    left -= count * d;
  }
  if (left > 0) {
    // Smallest chip that is still >= the remainder, so rounding stays honest.
    const up = [...DENOMS].filter((d) => d >= left).sort((a, b) => a - b)[0] ?? DENOMS[0]!;
    const last = out[out.length - 1];
    if (last?.denom === up) last.count += 1;
    else out.push({ denom: up, count: 1 });
  }
  return out;
}

/** The single face a chip of this value should wear. */
export function denomFor(amount: number): number {
  const parts = chipsForAmount(amount);
  return parts[0]?.denom ?? DENOMS[0]!;
}

/** Short, chip-appropriate label: 5, 25, 1k. */
export function chipLabel(amount: number): string {
  if (amount >= 1000) {
    const k = amount / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return String(amount);
}

export function Chip({ denom, size = 30 }: { denom: number; size?: number }) {
  const c = CHIP_COLORS[denom] ?? MIXED;
  // Keep the label legible at every size the app uses (16px felt chips upward).
  const fontSize = size * (chipLabel(denom).length > 3 ? 0.24 : 0.3);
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
        y="20.5"
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={fontSize}
        fontFamily="'Space Mono', monospace"
        fontWeight="700"
        fill={c.text}
      >
        {chipLabel(denom)}
      </text>
    </svg>
  );
}

/**
 * A stack of chips for an amount, with the value spelled out.
 *
 * `count` and `text` override what is derived from the amount — the table is
 * multiplier based, so "2× on a 10 table" must read as 20 chips of 25.
 */
export function ChipStack({
  amount,
  size = 26,
  maxStacks = 4,
  label = true,
  count,
  text,
}: {
  amount: number;
  size?: number;
  maxStacks?: number;
  label?: boolean;
  count?: number;
  text?: string;
}) {
  const parts = chipsForAmount(amount).slice(0, maxStacks);
  const shown = text ?? amount.toLocaleString('en-IN');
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
      <span className="font-num text-xs text-cream/90">
        {shown}
        {count !== undefined && count > 1 && (
          <span className="text-dusty"> ×{count}</span>
        )}
        {label && (
          <span className="ml-1 text-[10px] uppercase tracking-wide text-dusty">chips</span>
        )}
      </span>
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
