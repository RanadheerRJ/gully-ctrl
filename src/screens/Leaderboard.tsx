import { useEffect, useState } from 'react';
import { Avatar } from '../components/Avatar';
import { Card } from '../components/Card';
import { useAuth } from '../store/auth';
import { supabase } from '../lib/supabase';
import { formatChips } from '../lib/format';

interface ChipRow {
  rank: number;
  user_id: string;
  username: string;
  avatar: string;
  chips: number;
}
interface WeekRow {
  rank: number;
  user_id: string;
  username: string;
  avatar: string;
  biggest_win: number;
}

export default function Leaderboard() {
  const profile = useAuth((s) => s.profile);
  const [tab, setTab] = useState<'chips' | 'week'>('chips');
  const [chips, setChips] = useState<ChipRow[]>([]);
  const [week, setWeek] = useState<WeekRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      const [{ data: c }, { data: w }] = await Promise.all([
        supabase.rpc('leaderboard_chips', { p_limit: 25 }),
        supabase.rpc('leaderboard_week', { p_limit: 25 }),
      ]);
      setChips((c as ChipRow[]) ?? []);
      setWeek((w as WeekRow[]) ?? []);
      setLoading(false);
    })();
  }, []);

  const rows = tab === 'chips' ? chips : week;
  const top3 = rows.slice(0, 3);
  const rest = rows.slice(3);

  return (
    <div className="px-4 pt-[calc(var(--safe-top)+1rem)]">
      <h1 className="mb-3 text-xl text-cream">Leaderboard</h1>

      <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-cream/10 bg-night/60 p-1">
        {(
          [
            ['chips', '💰 Top chips'],
            ['week', '🔥 Biggest win'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            aria-pressed={tab === id}
            className={`min-h-11 rounded-lg text-sm font-semibold transition ${
              tab === id ? 'bg-gold text-[#2A1704]' : 'text-dusty'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-gold/30 border-t-gold" />
        </div>
      ) : rows.length === 0 ? (
        <Card className="text-center text-sm text-dusty">No one on the board yet — be the first!</Card>
      ) : (
        <>
          <div className="mb-4 flex items-end justify-center gap-2">
            {[1, 0, 2].map((i) => {
              const row = top3[i];
              if (!row) return null;
              const medal = ['🥇', '🥈', '🥉'][i]!;
              const height = i === 0 ? 'h-24' : i === 1 ? 'h-16' : 'h-12';
              return (
                <div key={row.user_id} className="flex w-1/3 flex-col items-center">
                  <div className="text-2xl">{medal}</div>
                  <Avatar avatar={row.avatar} size={i === 0 ? 52 : 42} />
                  <div className="mt-1 w-full truncate text-center text-[11px] font-semibold text-cream">
                    {row.username}
                  </div>
                  <div
                    className={`mt-1 flex w-full ${height} flex-col items-center justify-center rounded-t-xl border-x border-t border-gold/25 bg-gradient-to-b from-gold/20 to-transparent`}
                  >
                    <span className="font-num text-xs text-gold">
                      {tab === 'chips'
                        ? formatChips((row as ChipRow).chips)
                        : formatChips((row as WeekRow).biggest_win)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <ul className="space-y-1.5">
            {rest.map((row) => (
              <li
                key={row.user_id}
                className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${
                  row.user_id === profile?.id
                    ? 'border-gold/50 bg-gold/10'
                    : 'border-cream/10 bg-night/60'
                }`}
              >
                <span className="w-5 font-num text-xs text-dusty">{row.rank}</span>
                <Avatar avatar={row.avatar} size={30} ring={false} />
                <span className="flex-1 truncate text-sm text-cream">{row.username}</span>
                <span className="font-num text-sm text-gold">
                  {tab === 'chips'
                    ? formatChips((row as ChipRow).chips)
                    : `+${formatChips((row as WeekRow).biggest_win)}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="py-6 text-center text-[11px] text-dusty/70">
        {tab === 'chips' ? 'All-time chip balance' : 'Largest single win in the last 7 days'}
      </p>
    </div>
  );
}
