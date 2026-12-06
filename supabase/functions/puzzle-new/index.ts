// POST /puzzle-new { difficulty: 1|2|3 } → { id, question, reward, seconds, streak }
// The correct answer is generated and hashed inside Postgres and never returned.
import {
  asCaller,
  clientIp,
  fail,
  json,
  preflight,
  rateLimit,
  readJson,
  requireUser,
} from '../_shared/cors.ts';

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;

  const user = await requireUser(req);
  if (!user) return fail('unauthorized', 'Log in first.', 401);

  if (
    !rateLimit(`puzzle:${user.userId}`, 40, 60_000) ||
    !rateLimit(`puzzle-ip:${clientIp(req)}`, 80, 60_000)
  ) {
    return fail('rate_limited', 'Easy there — one puzzle at a time.', 429, 5);
  }

  const body = await readJson<{ difficulty?: unknown }>(req);
  const difficulty = Number(body?.difficulty ?? 1);
  if (![1, 2, 3].includes(difficulty)) {
    return fail('invalid_difficulty', 'Difficulty must be 1, 2 or 3.', 422);
  }

  const { data, error } = await asCaller(req).rpc('create_puzzle', {
    p_difficulty: difficulty,
  });

  if (error) {
    const code =
      error.code === '42901' ? 'hourly_limit' : error.code === '42902' ? 'cooldown' : 'error';
    return fail(
      code,
      error.message,
      code === 'error' ? 500 : 429,
      code === 'cooldown' ? 2 : undefined,
    );
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return fail('error', 'Could not fetch a puzzle.', 500);

  // Rename out_* columns to clean client-facing names.
  return json({
    puzzle: {
      id: row.out_id,
      question: row.out_question,
      kind: row.out_kind,
      difficulty: row.out_difficulty,
      reward: row.out_reward,
      streak: row.out_streak,
      seconds: row.out_seconds,
    },
  });
});
