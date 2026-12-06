// POST /daily-bonus → { amount, chips, next_at, streak }
import {
  asCaller,
  clientIp,
  fail,
  json,
  preflight,
  rateLimit,
  requireUser,
} from '../_shared/cors.ts';

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;

  const user = await requireUser(req);
  if (!user) return fail('unauthorized', 'Log in first.', 401);
  if (!rateLimit(`daily:${user.userId}`, 6, 60_000) || !rateLimit(`daily-ip:${clientIp(req)}`, 20, 60_000)) {
    return fail('rate_limited', 'Slow down a little.', 429, 5);
  }

  const { data, error } = await asCaller(req).rpc('claim_daily_bonus');

  if (error) {
    if (error.code === '42903') {
      return fail('daily_taken', 'Already claimed today — come back in 24 hours.', 429);
    }
    return fail('error', error.message, 500);
  }

  const row = Array.isArray(data) ? data[0] : data;
  return json(row);
});
