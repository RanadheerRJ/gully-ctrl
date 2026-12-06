import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../components/Button';
import { Card, SectionTitle } from '../components/Card';
import { Avatar, AvatarPicker } from '../components/Avatar';
import { Modal } from '../components/Modal';
import { InstallButton, InstallInstructions } from '../components/InstallCard';
import { useToast } from '../components/Toast';
import { useAuth } from '../store/auth';
import { usePrefs } from '../store/prefs';
import { supabase } from '../lib/supabase';
import { formatChips, timeAgo } from '../lib/format';
import { isMuted, setMuted } from '../lib/sound';
import type { ChipTransaction } from '../lib/types';

interface Stats {
  rounds_played: number;
  rounds_won: number;
  rounds_lost: number;
  rounds_pushed: number;
  blackjacks: number;
  biggest_win: number;
  win_rate: number;
}

const REASON_LABEL: Record<string, string> = {
  signup_bonus: 'Welcome bonus',
  puzzle_reward: 'Puzzle reward',
  bet: 'Bet placed',
  win: 'Win',
  push: 'Push returned',
  daily_bonus: 'Daily bonus',
  refund: 'Refund',
  streak_bonus: 'Streak bonus',
  adjustment: 'Adjustment',
};

export default function Profile() {
  const profile = useAuth((s) => s.profile);
  const logout = useAuth((s) => s.logout);
  const refresh = useAuth((s) => s.refreshProfile);
  const showIntro = usePrefs((s) => s.showIntro);
  const toast = useToast();

  const [stats, setStats] = useState<Stats | null>(null);
  const [ledger, setLedger] = useState<ChipTransaction[]>([]);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [avatar, setAvatar] = useState(profile?.avatar ?? '🦁');
  const [muted, setMutedState] = useState(isMuted());

  useEffect(() => {
    if (!profile) return;
    void (async () => {
      const [{ data: s }, { data: l }] = await Promise.all([
        supabase.rpc('my_stats'),
        supabase
          .from('chip_transactions')
          .select('id, user_id, amount, reason, ref_id, balance_after, created_at')
          .order('id', { ascending: false })
          .limit(25),
      ]);
      const row = Array.isArray(s) ? s[0] : s;
      setStats((row as Stats) ?? null);
      if (l) setLedger(l as ChipTransaction[]);
    })();
  }, [profile]);

  if (!profile) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="text-5xl">🫵</div>
        <h1 className="text-xl text-gold-gradient">No account yet</h1>
        <Link to="/register">
          <Button size="lg">Create a nickname</Button>
        </Link>
        <Link to="/login" className="text-sm text-dusty underline underline-offset-4">
          I already have one
        </Link>
      </div>
    );
  }

  const saveAvatar = async () => {
    const { error } = await supabase.from('profiles').update({ avatar }).eq('id', profile.id);
    if (error) {
      toast.push({ kind: 'error', message: 'Could not save your avatar.' });
      return;
    }
    await refresh();
    setAvatarOpen(false);
    toast.push({ kind: 'success', message: 'Avatar updated!' });
  };

  return (
    <div className="px-4 pt-[calc(var(--safe-top)+1rem)]">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="text-xl text-cream">Your profile</h1>
        <button
          type="button"
          onClick={() => {
            setMuted(!muted);
            setMutedState(!muted);
          }}
          className="min-h-10 rounded-full border border-cream/15 px-3 text-sm"
          aria-pressed={muted}
        >
          {muted ? '🔇 Muted' : '🔊 Sound on'}
        </button>
      </header>

      <Card className="mb-3 flex items-center gap-4">
        <button type="button" onClick={() => setAvatarOpen(true)} aria-label="Change avatar">
          <Avatar avatar={profile.avatar} size={64} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-lg text-cream">{profile.username}</div>
          <div className="text-xs text-dusty">joined {timeAgo(profile.created_at)}</div>
          <div className="mt-1 font-num text-2xl font-bold text-gold">{formatChips(profile.chips)}</div>
          <div className="text-[10px] uppercase tracking-widest text-dusty">chips</div>
        </div>
      </Card>

      <div className="mb-3 grid grid-cols-3 gap-2">
        <Stat label="Rounds" value={stats?.rounds_played ?? 0} />
        <Stat label="Win rate" value={`${stats?.win_rate ?? 0}%`} />
        <Stat label="Biggest win" value={formatChips(stats?.biggest_win ?? 0)} />
        <Stat label="Wins" value={stats?.rounds_won ?? 0} />
        <Stat label="Blackjacks" value={stats?.blackjacks ?? 0} accent="text-bubblegum" />
        <Stat label="Losses" value={stats?.rounds_lost ?? 0} accent="text-chilli" />
      </div>

      <Card className="mb-3">
        <SectionTitle
          action={
            <Link to="/earn" className="text-xs font-semibold text-gold underline underline-offset-4">
              Earn
            </Link>
          }
        >
          Chip history
        </SectionTitle>
        <ul className="divide-y divide-cream/5">
          {ledger.length === 0 && <li className="py-2 text-sm text-dusty">No transactions yet.</li>}
          {ledger.map((t) => (
            <li key={t.id} className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm text-cream">{REASON_LABEL[t.reason] ?? t.reason}</div>
                <div className="text-[10px] text-dusty">
                  {timeAgo(t.created_at)} · bal {formatChips(t.balance_after)}
                </div>
              </div>
              <span className={`font-num text-sm ${t.amount > 0 ? 'text-mint' : 'text-chilli'}`}>
                {t.amount > 0 ? '+' : ''}
                {t.amount}
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <div className="mb-3 space-y-2">
        <InstallButton full label="Install app" />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => setInstallOpen(true)}>
            How to install
          </Button>
          <Button variant="secondary" onClick={showIntro}>
            Show intro again
          </Button>
        </div>
        <Link to="/how-to-play" className="block">
          <Button variant="ghost" full>
            How to play Blackjack
          </Button>
        </Link>
        <Button variant="danger" full onClick={() => void logout()}>
          Log out
        </Button>
      </div>

      <p className="pb-6 text-center text-[11px] leading-relaxed text-dusty/70">
        Chips are play money with no real-world value. 18+ · Play responsibly.
      </p>

      <Modal open={avatarOpen} onClose={() => setAvatarOpen(false)} title="Choose your avatar">
        <AvatarPicker value={avatar} onChange={setAvatar} />
        <Button full className="mt-4" onClick={saveAvatar}>
          Save
        </Button>
      </Modal>

      <Modal open={installOpen} onClose={() => setInstallOpen(false)} title="Install Gully Ctrl">
        <InstallInstructions />
      </Modal>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string | number; accent?: string }) {
  return (
    <div className="rounded-xl border border-cream/10 bg-night/70 px-2 py-2 text-center">
      <div className={`font-num text-base font-bold ${accent ?? 'text-cream'}`}>{value}</div>
      <div className="text-[9px] uppercase tracking-wider text-dusty">{label}</div>
    </div>
  );
}
