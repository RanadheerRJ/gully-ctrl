import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { Wordmark } from '../components/Wordmark';
import { useAuth } from '../store/auth';
import { invokeFn, supabase } from '../lib/supabase';
import { useToast } from '../components/Toast';
import { vibrate } from '../lib/sound';
import type { Profile } from '../store/auth';

interface LoginResponse {
  session: { access_token: string; refresh_token: string };
  profile: Profile | null;
}

export default function Login() {
  const navigate = useNavigate();
  const toast = useToast();
  const setSession = useAuth((s) => s.setSession);
  const refresh = useAuth((s) => s.refreshProfile);
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);

  const submit = async () => {
    setError(null);
    if (!username.trim() || pin.length !== 4) {
      setError('Enter your username and 4-digit PIN.');
      return;
    }
    setBusy(true);
    const { data, error: err } = await invokeFn<LoginResponse>('login', {
      username: username.trim(),
      pin,
    });
    setBusy(false);

    if (err || !data) {
      vibrate(24);
      setError(err?.message ?? 'Could not log in.');
      if (err?.retryAfter) setLockedUntil(Date.now() + err.retryAfter * 1000);
      return;
    }

    await supabase.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    await setSession((await supabase.auth.getSession()).data.session);
    await refresh();
    toast.push({ kind: 'success', message: `Welcome back, ${data.profile?.username ?? username}!` });
    navigate('/', { replace: true });
  };

  const secondsLeft = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000)) : 0;

  return (
    <div className="flex min-h-dvh flex-col px-5 pt-[calc(var(--safe-top)+1.5rem)]">
      <div className="mb-8 text-center">
        <Wordmark size="md" />
        <p className="mt-2 text-sm text-dusty">Back to the table, boss.</p>
      </div>

      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div>
          <label htmlFor="login-username" className="mb-1 block text-xs uppercase tracking-wider text-dusty">
            Username
          </label>
          <input
            id="login-username"
            value={username}
            onChange={(e) => setUsername(e.target.value.replace(/\s/g, '').slice(0, 16))}
            autoCapitalize="none"
            autoComplete="username"
            spellCheck={false}
            className="min-h-14 w-full rounded-2xl border-2 border-cream/15 bg-night-2 px-4 text-lg text-cream focus:border-gold focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="login-pin" className="mb-1 block text-xs uppercase tracking-wider text-dusty">
            4-digit PIN
          </label>
          <input
            id="login-pin"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric"
            type="password"
            autoComplete="current-password"
            placeholder="••••"
            className="min-h-14 w-full rounded-2xl border-2 border-cream/15 bg-night-2 px-4 text-center font-num text-2xl tracking-[0.6em] text-cream focus:border-gold focus:outline-none"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-chilli/40 bg-chilli/10 px-3 py-2 text-sm text-cream">
            {error}
            {secondsLeft > 0 && (
              <span className="mt-1 block font-num text-xs text-dusty">
                Locked for {Math.ceil(secondsLeft / 60)} min. 5 wrong PINs locks an account for 15
                minutes — it keeps everyone safe.
              </span>
            )}
          </p>
        )}

        <Button type="submit" size="lg" full loading={busy} disabled={busy || secondsLeft > 0}>
          Log in
        </Button>
      </form>

      <p className="mt-4 text-center text-sm text-dusty">
        New here?{' '}
        <Link to="/register" className="font-semibold text-gold underline underline-offset-4">
          Create a nickname
        </Link>
      </p>
      <Link to="/" className="mt-auto pt-6 text-center text-xs text-dusty underline underline-offset-4">
        Continue browsing as a guest
      </Link>
    </div>
  );
}
