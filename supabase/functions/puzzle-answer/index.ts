// POST /puzzle-answer { id, answer } → { correct, reward, streak, chips, bonus }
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
    !rateLimit(`answer:${user.userId}`, 40, 60_000) ||
    !rateLimit(`answer-ip:${clientIp(req)}`, 80, 60_000)
  ) {
    return fail('rate_limited', 'Slow down a little.', 429, 5);
  }

  const body = await readJson<{ id?: unknown; answer?: unknown }>(req);
  const id = typeof body?.id === 'string' ? body.id : null;
  const answer = Number(body?.answer);

  if (!id) return fail('bad_request', 'Missing puzzle id.', 422);
  if (!Number.isInteger(answer) || answer < -99999 || answer > 99999) {
    return fail('bad_answer', 'Answers are whole numbers.', 422);
  }

  const { data, error } = await asCaller(req).rpc('answer_puzzle', {
    p_id: id,
    p_answer: answer,
  });

  if (error) {
    const map: Record<string, [string, number]> = {
      P0003: ['puzzle_unavailable', 410],
      '42901': ['hourly_limit', 429],
    };
    const [code, status] = map[error.code ?? ''] ?? ['error', 500];
    return fail(code, error.message, status);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return fail('error', 'Could not check that answer.', 500);

  return json({
    correct: row.out_correct,
    reward: row.out_reward,
    streak: row.out_streak,
    chips: row.out_chips,
    bonus: row.out_bonus,
  });
});
