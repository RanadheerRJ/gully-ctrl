import { Link } from 'react-router-dom';
import { BalancePill } from '../components/BalancePill';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { InstallButton } from '../components/InstallCard';
import { Tagline, Wordmark } from '../components/Wordmark';
import { useAuth } from '../store/auth';
import { isSupabaseConfigured } from '../lib/supabase';
import { isStandalone } from '../lib/install';

export default function Home() {
  const profile = useAuth((s) => s.profile);
  const ready = useAuth((s) => s.ready);

  return (
    <div className="flex min-h-dvh flex-col px-4 pb-6 pt-[calc(var(--safe-top)+1.25rem)]">
      <header className="flex items-center justify-between">
        <div className="font-display text-sm tracking-widest text-dusty">GC</div>
        {profile ? <BalancePill /> : <span />}
      </header>

      <div className="mt-10 flex flex-col items-center text-center">
        <div className="relative mb-5">
          <div className="absolute inset-0 -z-10 animate-pulse-ring rounded-full" />
          <svg width="128" height="128" viewBox="0 0 128 128" aria-hidden>
            <defs>
              <linearGradient id="homeGold" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FFD772" />
                <stop offset="60%" stopColor="#F5B335" />
                <stop offset="100%" stopColor="#FF7A1A" />
              </linearGradient>
            </defs>
            <circle cx="64" cy="64" r="60" fill="#1A1529" stroke="url(#homeGold)" strokeWidth="4" />
            <circle
              cx="64"
              cy="64"
              r="46"
              fill="#141021"
              stroke="url(#homeGold)"
              strokeWidth="2"
              strokeDasharray="8 6"
            />
            <circle
              cx="64"
              cy="64"
              r="30"
              fill="none"
              stroke="url(#homeGold)"
              strokeWidth="14"
              strokeDasharray="136 188"
              transform="rotate(120 64 64)"
            />
            <rect x="66" y="57" width="34" height="14" rx="2" fill="url(#homeGold)" />
          </svg>
        </div>
        <Wordmark size="xl" showChip={false} />
        <div className="mt-2">
          <Tagline />
        </div>
        <p className="mt-5 max-w-xs text-balance text-sm text-dusty">
          Private rooms, real-casino vibes, zero real money. Grab your friends and deal.
        </p>
      </div>

      <div className="mt-auto space-y-3 pt-8">
        {!isSupabaseConfigured && (
          <Card className="border-marigold/50 bg-marigold/10 text-sm text-cream">
            <strong className="text-marigold">Supabase not configured.</strong> Add{' '}
            <span className="font-num text-xs">VITE_SUPABASE_URL</span> and{' '}
            <span className="font-num text-xs">VITE_SUPABASE_ANON_KEY</span> to <code>.env</code> to
            play online.
          </Card>
        )}
        {ready && !profile && (
          <>
            <Link to="/register" className="block">
              <Button size="lg" full>
                Play →
              </Button>
            </Link>
            <Link to="/login" className="block">
              <Button variant="secondary" size="md" full>
                I already have an account
              </Button>
            </Link>
          </>
        )}
        {profile && (
          <>
            <Link to="/lobby" className="block">
              <Button size="lg" full>
                Play →
              </Button>
            </Link>
            <div className="grid grid-cols-2 gap-3">
              <Link to="/earn">
                <Button variant="secondary" full>
                  🪙 Earn chips
                </Button>
              </Link>
              <Link to="/how-to-play">
                <Button variant="secondary" full>
                  📖 How to play
                </Button>
              </Link>
            </div>
          </>
        )}
        {!isStandalone() && <InstallButton full label="Install Gully Ctrl" />}
      </div>
    </div>
  );
}
