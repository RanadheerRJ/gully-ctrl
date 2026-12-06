import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { BalancePill } from '../components/BalancePill';
import { supabase } from '../lib/supabase';
import { formatChips, timeAgo } from '../lib/format';
import { playUi } from '../lib/sound';

interface PotRow {
  amount: number;
  reason: string;
  username: string;
  avatar: string;
  at: string;
}

const REASON_LABEL: Record<string, string> = {
  player_bust: 'busted out',
  dealer_beat_player: 'lost to the dealer',
};

/**
 * The casino pot, in the open. Every chip the house has taken, and the biggest
 * drops of the last day — nothing hidden, because there is no real money here
 * and watching a number go up is half the fun.
 */
export default function Pot() {
  const [pot, setPot] = useState<{ pot: number; last_24h: number; hands: number } | null>(null);
  const [feed, setFeed] = useState<PotRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [potRes, feedRes] = await Promise.all([
        supabase.rpc('casino_pot'),
        supabase.rpc('casino_pot_feed', { p_limit: 10 }),
      ]);
      if (!alive) return;
      if (potRes.data) setPot(potRes.data as typeof pot);
      if (feedRes.data) setFeed(feedRes.data as PotRow[]);
      setLoading(false);
    };
    void load();
    const id = setInterval(() => void load(), 15000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  return (
    <div className="px-4 pb-8 pt-[calc(var(--safe-top)+1rem)]">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="text-xl text-cream">The pot</h1>
        <BalancePill />
      </header>

      <Card className="relative overflow-hidden border-gold/40 text-center">
        <div className="pointer-events-none absolute inset-0 opacity-20 [background-image:radial-gradient(circle_at_50%_0%,#F5B335_0%,transparent_60%)]" />
        <p className="text-[10px] uppercase tracking-[0.3em] text-dusty">House pot</p>
        <motion.div
          key={pot?.pot ?? 0}
          initial={{ scale: 1.1 }}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 18 }}
          className="mt-1 font-display text-5xl text-gold-gradient"
        >
          {loading ? '—' : formatChips(pot?.pot ?? 0)}
        </motion.div>
        <p className="mt-1 text-xs text-dusty">
          {formatChips(pot?.last_24h ?? 0)} in the last 24h · {pot?.hands ?? 0} drops
        </p>
      </Card>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Card className="text-center">
          <div className="text-[10px] uppercase tracking-wider text-dusty">House edge</div>
          <div className="mt-1 font-num text-lg text-cream">~2.5%</div>
          <div className="text-[10px] text-dusty">per hand</div>
        </Card>
        <Card className="text-center">
          <div className="text-[10px] uppercase tracking-wider text-dusty">Play money</div>
          <div className="mt-1 font-num text-lg text-mint">100%</div>
          <div className="text-[10px] text-dusty">never cashable</div>
        </Card>
      </div>

      <h2 className="mb-2 mt-5 text-sm uppercase tracking-wider text-dusty">Biggest drops today</h2>
      {loading ? (
        <p className="text-sm text-dusty">Loading…</p>
      ) : feed.length === 0 ? (
        <Card className="text-center text-sm text-dusty">
          Nothing yet — the pot grows every time the dealer wins.
        </Card>
      ) : (
        <ul className="space-y-1.5">
          {feed.map((row, i) => (
            <motion.li
              key={`${row.at}-${i}`}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.04 }}
            >
              <div className="flex items-center gap-2 rounded-xl border border-cream/10 bg-night-2 px-3 py-2">
                <span className="text-lg leading-none">{row.avatar}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-cream">{row.username}</div>
                  <div className="text-[10px] text-dusty">
                    {REASON_LABEL[row.reason] ?? row.reason} · {timeAgo(row.at)}
                  </div>
                </div>
                <span className="font-num text-sm font-bold text-gold">
                  +{formatChips(row.amount)}
                </span>
              </div>
            </motion.li>
          ))}
        </ul>
      )}

      <p className="mt-5 text-center text-[11px] leading-relaxed text-dusty/80">
        The pot is the chips the house has won — busts and losses only, refunds never. Every table
        is play money, and this number is public so you can see exactly what the house is holding.
      </p>

      <div className="mt-4">
        <Link to="/lobby">
          <Button full size="lg" onClick={() => playUi('tap')}>
            Back to the tables
          </Button>
        </Link>
      </div>
    </div>
  );
}
