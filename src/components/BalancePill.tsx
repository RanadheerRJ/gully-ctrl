import { Link } from 'react-router-dom';
import { motion, useAnimationControls } from 'framer-motion';
import { useEffect, useRef } from 'react';
import { Chip } from './ChipStack';
import { formatChips } from '../lib/format';
import { useAuth } from '../store/auth';

/** Live chip balance with a little bounce whenever it changes. */
export function BalancePill({ to = '/earn' }: { to?: string }) {
  const profile = useAuth((s) => s.profile);
  const chips = profile?.chips ?? 0;
  const prev = useRef(chips);
  const controls = useAnimationControls();

  useEffect(() => {
    if (chips !== prev.current) {
      prev.current = chips;
      void controls.start({
        scale: [1, 1.12, 1],
        transition: { duration: 0.35, ease: 'easeOut' },
      });
    }
  }, [chips, controls]);

  return (
    <Link
      to={to}
      aria-label={`Chip balance ${chips}. Tap to earn more.`}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-gold/40 bg-night/80 px-3"
    >
      {/* The icon carries the *balance* on its face, so the number and the chip
          can never disagree. */}
      <Chip denom={chips} size={22} />
      <motion.span animate={controls} className="font-num text-sm font-bold text-gold">
        {formatChips(chips)}
      </motion.span>
      <span className="text-gold/70" aria-hidden>
        +
      </span>
    </Link>
  );
}
