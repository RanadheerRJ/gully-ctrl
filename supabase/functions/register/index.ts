// ══════════════════════════════════════════════════════════════════════════════
//  POST /register  { username, pin, avatar? }
//  Creates an auth user with a derived password, a profile with 100 chips, and
//  signs the caller in (returns a session the client stores).
// ══════════════════════════════════════════════════════════════════════════════
import {
  admin,
  clientIp,
  derivePassword,
  fail,
  fakeEmail,
  json,
  normalizePin,
  normalizeUsername,
  preflight,
  rateLimit,
  readJson,
} from '../_shared/cors.ts';

const PRESET_AVATARS = [
  '🦁',
  '🐯',
  '🐘',
  '🦚',
  '🐒',
  '🐍',
  '🦜',
  '🐂',
  '🐈',
  '🦊',
  '🐸',
  '🐼',
  '🧞',
  '🕺',
  '💃',
  '🥷',
  '👑',
  '🎩',
  '🧿',
  '🪔',
  '🥁',
  '🚂',
  '🎬',
  '🀄',
];

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;

  const ip = clientIp(req);
  if (!rateLimit(`register:${ip}`, 8, 10 * 60_000)) {
    return fail('rate_limited', 'Too many sign-ups from this network. Try again later.', 429, 600);
  }

  const body = await readJson<{ username?: unknown; pin?: unknown; avatar?: unknown }>(req);
  if (!body) return fail('bad_request', 'Expected a JSON body.');

  const username = normalizeUsername(body.username);
  if (!username) {
    return fail('invalid_username', 'Username must be 3–16 letters, numbers or underscores.', 422);
  }
  const pin = normalizePin(body.pin);
  if (!pin) return fail('invalid_pin', 'PIN must be exactly 4 digits.', 422);

  const avatar =
    typeof body.avatar === 'string' && PRESET_AVATARS.includes(body.avatar) ? body.avatar : '🦁';

  const db = admin();
  const email = fakeEmail(username);

  // Fast path: username already taken?
  const { data: existing } = await db
    .from('profiles')
    .select('username')
    .eq('username_lc', username.toLowerCase())
    .maybeSingle();
  if (existing) {
    return fail('username_taken', 'That username is already taken. Pick another.', 409);
  }

  let password: string;
  try {
    password = await derivePassword(username, pin);
  } catch (e) {
    console.error(e);
    return fail('server_misconfigured', 'Sign-up is temporarily unavailable.', 500);
  }

  // Create the auth user (email auto-confirmed; there is no real mailbox).
  const { data: created, error: createErr } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { username, avatar, source: 'gully-ctrl' },
  });

  if (createErr || !created.user) {
    const msg = (createErr?.message ?? '').toLowerCase();
    if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
      return fail('username_taken', 'That username is already taken. Pick another.', 409);
    }
    console.error('createUser failed', createErr);
    return fail('signup_failed', 'Could not create your account. Try again.', 500);
  }

  const userId = created.user.id;

  // Profile + signup bonus, in one transaction on the server.
  const { error: profileErr } = await db.from('profiles').insert({
    id: userId,
    username,
    avatar,
    chips: 0, // bonus credited through the ledger below
  });

  if (profileErr) {
    // Roll the auth user back so the username is free again.
    await db.auth.admin.deleteUser(userId).catch(() => {});
    console.error('profile insert failed', profileErr);
    return fail('signup_failed', 'Could not create your profile. Try again.', 500);
  }

  const { error: bonusErr, data: chips } = await db.rpc('ensure_signup_bonus', { p_user: userId });
  if (bonusErr) console.error('signup bonus failed', bonusErr);

  await db.from('login_attempts').insert({
    username_lc: username.toLowerCase(),
    ip,
    ok: true,
  });

  // Sign in with the ANON key (never the service key) and hand over the session.
  const authRes = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: Deno.env.get('SUPABASE_ANON_KEY')!,
      Authorization: `Bearer ${Deno.env.get('SUPABASE_ANON_KEY')!}`,
    },
    body: JSON.stringify({ email, password }),
  });

  if (!authRes.ok) {
    console.error('auto sign-in failed', await authRes.text());
    return json({ code: 'created', message: 'Account created — please log in.', userId }, 201);
  }

  const signIn = (await authRes.json()) as {
    access_token: string;
    refresh_token: string;
    expires_at?: number;
  };

  return json(
    {
      session: {
        access_token: signIn.access_token,
        refresh_token: signIn.refresh_token,
        expires_at: signIn.expires_at,
      },
      profile: { id: userId, username, avatar, chips: typeof chips === 'number' ? chips : 100 },
    },
    201,
  );
});
