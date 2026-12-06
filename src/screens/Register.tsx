import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { AvatarPicker } from '../components/Avatar';
import { Wordmark } from '../components/Wordmark';
import { useAuth } from '../store/auth';
import { pinError, usernameError } from '../lib/validation';
import { invokeFn, supabase } from '../lib/supabase';
import { AVATARS } from '../lib/avatars';
import { useToast } from '../components/Toast';
import { vibrate } from '../lib/sound';
import type { Profile } from '../store/auth';

interface RegisterResponse {
  session?: { access_token: string; refresh_token: string };
  profile?: Profile;
  message?: string;
}

export default function Register() {
  const navigate = useNavigate();
  const toast = useToast();
  const setSession = useAuth((s) => s.setSession);
  const refresh = useAuth((s) => s.refreshProfile);

  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [avatar, setAvatar] = useState<string>(AVATARS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState({ username: false, pin: false });

  const uErr = usernameError(username);
  const pErr = pinError(pin);

  const submit = async () => {
    setError(null);
    setTouched({ username: true, pin: true });
    if (uErr || pErr) {
      vibrate([16, 60, 16]);
      return;
    }
    setBusy(true);
    const { data, error: err } = await invokeFn<RegisterResponse>('register', {
      username: username.trim(),
      pin,
      avatar,
    });
    setBusy(false);

    if (err) {
      vibrate(24);
      setError(err.message);
      return;
    }
    if (data?.session) {
      const { error: seErr } = await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      if (seErr) setError('Signed up, but could not start your session. Please log in.');
      await setSession((await supabase.auth.getSession()).data.session);
      await refresh();
      toast.push({ kind: 'success', message: '100 chips are in your pocket. Play on!' });
      navigate('/', { replace: true });
    } else {
      toast.push({ kind: 'success', message: data?.message ?? 'Account created — please log in.' });
      navigate('/login', { replace: true });
    }
  };

  return (
    <div className="flex min-h-dvh flex-col px-5 pt-[calc(var(--safe-top)+1.5rem)]">
      <div className="mb-6 text-center">
        <Wordmark size="md" />
        <p className="mt-2 text-sm text-dusty">Claim a nickname. No email, no password, no fuss.</p>
      </div>

      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div>
          <label htmlFor="username" className="mb-1 block text-xs uppercase tracking-wider text-dusty">
            Username
          </label>
          <input
            id="username"
            value={username}
            onChange={(e) => setUsername(e.target.value.replace(/\s/g, '').slice(0, 16))}
            onBlur={() => setTouched((t) => ({ ...t, username: true }))}
            autoCapitalize="none"
            autoComplete="username"
            spellCheck={false}
            placeholder="gully_king"
            aria-invalid={touched.username && !!uErr}
            aria-describedby="username-help"
            className={`min-h-14 w-full rounded-2xl border-2 bg-night-2 px-4 text-lg text-cream placeholder:text-dusty/40 focus:outline-none ${
              touched.username && uErr ? 'border-chilli' : 'border-cream/15 focus:border-gold'
            }`}
          />
          <p id="username-help" className={`mt-1 text-xs ${touched.username && uErr ? 'text-chilli' : 'text-dusty'}`}>
            {touched.username && uErr ? uErr : '3–16 letters, numbers or underscores.'}
          </p>
        </div>

        <div>
          <label htmlFor="pin" className="mb-1 block text-xs uppercase tracking-wider text-dusty">
            4-digit PIN
          </label>
          <input
            id="pin"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            onBlur={() => setTouched((t) => ({ ...t, pin: true }))}
            inputMode="numeric"
            type="password"
            autoComplete="new-password"
            placeholder="••••"
            aria-invalid={touched.pin && !!pErr}
            aria-describedby="pin-help"
            className={`min-h-14 w-full rounded-2xl border-2 bg-night-2 px-4 text-center font-num text-2xl tracking-[0.6em] text-cream placeholder:tracking-[0.3em] placeholder:text-dusty/40 focus:outline-none ${
              touched.pin && pErr ? 'border-chilli' : 'border-cream/15 focus:border-gold'
            }`}
          />
          <p id="pin-help" className={`mt-1 text-xs ${touched.pin && pErr ? 'text-chilli' : 'text-dusty'}`}>
            {touched.pin && pErr ? pErr : 'Used to log back in. Don’t forget it!'}
          </p>
        </div>

        <div>
          <span className="mb-2 block text-xs uppercase tracking-wider text-dusty">Pick your avatar</span>
          <AvatarPicker value={avatar} onChange={setAvatar} />
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-chilli/40 bg-chilli/10 px-3 py-2 text-sm text-cream">
            {error}
          </p>
        )}

        <Button type="submit" size="lg" full loading={busy} disabled={busy}>
          Start with 100 chips
        </Button>
      </form>

      <p className="mt-4 text-center text-sm text-dusty">
        Already have a nickname?{' '}
        <Link to="/login" className="font-semibold text-gold underline underline-offset-4">
          Log in
        </Link>
      </p>
      <p className="mt-auto py-6 text-center text-[11px] leading-relaxed text-dusty/80">
        Play money only — chips have no real-world value. 18+ · Play responsibly.
      </p>
    </div>
  );
}
