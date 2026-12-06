import { motion } from 'framer-motion';
import { formatChips } from '../../lib/format';

/**
 * The house pot as it appears at the table — a stack of chips that grows with
 * every lost hand, plus the running total. It is deliberately small and always
 * visible: the point of a house pot is that you can watch it fill.
 */
export function PotTicker({
  pot,
  last24h,
  compact = true,
}: {
  pot: number;
  last24h?: number;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-2 rounded-full border border-gold/35 bg-night/80 backdrop-blur ${
        compact ? 'px-2.5 py-1' : 'px-4 py-2'
      }`}
      title={`House pot · ${formatChips(last24h ?? 0)} banked in the last 24h`}
    >
      <ChipPile />
      <div className="leading-none">
        <div className="text-[8px] uppercase tracking-[0.18em] text-dusty">Pot</div>
        <motion.div
          key={pot}
          initial={{ scale: 1.22, color: '#FFD772' }}
          animate={{ scale: 1, color: '#F5B335' }}
          transition={{ type: 'spring', stiffness: 300, damping: 18 }}
          className={`font-num ${compact ? 'text-sm' : 'text-lg'} font-bold`}
        >
          {formatChips(pot)}
        </motion.div>
      </div>
    </div>
  );
}

function ChipPile() {
  return (
    <div className="relative h-6 w-6 shrink-0">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="absolute left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full border border-cream/40"
          style={{
            bottom: i * 4,
            background: i === 2 ? '#F5B335' : i === 1 ? '#E63946' : '#2EC4A0',
          }}
          animate={{ y: [0, -1, 0] }}
          transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.2, ease: 'easeInOut' }}
        />
      ))}
    </div>
  );
}
