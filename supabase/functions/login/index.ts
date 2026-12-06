// ══════════════════════════════════════════════════════════════════════════════
//  POST /login  { username, pin }
//  • rate-limited by IP and by username
//  • 5 wrong PINs → 15 minute lock (account_locks)
// ══════════════════════════════════════════════════════════════════════════════
import {
  CORS,
  admin,
  clientIp,
  derivePassword,
  fail,
  fakeEmail,
  json,
  LOCK_MINUTES,
  MAX_FAILS,
  normalizePin,
  normalizeUsername,
  preflight,
  rateLimit,
  readJson,
} from '../_shared/cors.ts';

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;

  const ip = clientIp(req);
  if (!rateLimit(`login-ip:${ip}`, 20, 10 * 60_000)) {
    return fail('rate_limited', 'Too many attempts from this network. Wait a bit.', 429, 300);
  }

  const body = await readJson<{ username?: unknown; pin?: unknown }>(req);
  const username = normalizeUsername(body?.username);
  const pin = normalizePin(body?.pin);

  if (!username || !pin) {
    return fail('invalid_input', 'Enter a username (3–16 chars) and a 4-digit PIN.', 422);
  }

  const db = admin();
  const lc = username.toLowerCase();

  // ── account lock
  const { data: lock } = await db
    .from('account_locks')
    .select('*')
    .eq('username_lc', lc)
    .maybeSingle();
  if (lock && new Date(lock.locked_until) > new Date()) {
    const seconds = Math.ceil((new Date(lock.locked_until).getTime() - Date.now()) / 1000);
    return json(
      {
        code: 'locked',
        message: `Too many wrong PINs. Try again in ${Math.ceil(seconds / 60)} min.`,
        retryAfter: seconds,
      },
      423,
    );
  }

  // ── per-username window from the audit table (survives restarts)
  const since = new Date(Date.now() - LOCK_MINUTES * 60_000).toISOString();
  const { count } = await db
    .from('login_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('username_lc', lc)
    .eq('ok', false)
    .gte('created_at', since);

  if ((count ?? 0) >= MAX_FAILS) {
    const until = new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString();
    await db.from('account_locks').upsert({ username_lc: lc, locked_until: until, fails: count });
    return json(
      {
        code: 'locked',
        message: `Too many wrong PINs. Try again in ${LOCK_MINUTES} min.`,
        retryAfter: LOCK_MINUTES * 60,
      },
      423,
    );
  }

  const password = await derivePassword(username, pin).catch(() => null);
  if (!password) return fail('server_misconfigured', 'Login is temporarily unavailable.', 500);

  // Sign in with the *anon* key (never the service key) via the GoTrue REST API.
  const authRes = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: Deno.env.get('SUPABASE_ANON_KEY')!,
      Authorization: `Bearer ${Deno.env.get('SUPABASE_ANON_KEY')!}`,
    },
    body: JSON.stringify({ email: fakeEmail(username), password }),
  });
  const authBody = authRes.ok
    ? ((await authRes.json()) as {
        access_token: string;
        refresh_token: string;
        expires_at?: number;
        user?: { id: string };
      })
    : null;

  if (!authBody?.access_token) {
    await db.from('login_attempts').insert({ username_lc: lc, ip, ok: false });

    const { count: fails } = await db
      .from('login_attempts')
      .select('id', { count: 'exact', head: true })
      .eq('username_lc', lc)
      .eq('ok', false)
      .gte('created_at', since);

    if ((fails ?? 0) >= MAX_FAILS) {
      const until = new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString();
      await db.from('account_locks').upsert({ username_lc: lc, locked_until: until, fails: fails });
      return json(
        {
          code: 'locked',
          message: `Too many wrong PINs. Locked for ${LOCK_MINUTES} min.`,
          retryAfter: LOCK_MINUTES * 60,
        },
        423,
      );
    }

    const left = Math.max(0, MAX_FAILS - (fails ?? 1));
    return json(
      {
        code: 'invalid_credentials',
        message: left > 0 ? `Wrong username or PIN. ${left} tries left.` : 'Wrong username or PIN.',
      },
      401,
    );
  }

  const userId = authBody.user?.id;
  await db.from('login_attempts').insert({ username_lc: lc, ip, ok: true });
  await db.from('account_locks').delete().eq('username_lc', lc);
  if (userId) {
    await db.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', userId);
  }

  const { data: profile } = userId
    ? await db.from('profiles').select('id, username, avatar, chips').eq('id', userId).single()
    : { data: null };

  // Repair path: an account created before the bonus existed still gets 100.
  if (profile && userId && (profile.chips === 0 || profile.chips === null)) {
    await db.rpc('ensure_signup_bonus', { p_user: userId });
  }

  return new Response(
    JSON.stringify({
      session: {
        access_token: authBody.access_token,
        refresh_token: authBody.refresh_token,
        expires_at: authBody.expires_at,
      },
      profile,
    }),
    {
      status: 200,
      headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    },
  );
});
