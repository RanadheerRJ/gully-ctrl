// ══════════════════════════════════════════════════════════════════════════════
//  POST /blackjack-action { roomId, action: "bet"|"hit"|"stand"|"double", amount? }
//
//  A thin, audited wrapper: every rule lives in Postgres so the same checks
//  apply no matter how the request arrives. The function validates the intent
//  shape, applies a per-user rate limit, then returns the fresh table view.
// ══════════════════════════════════════════════════════════════════════════════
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

const ACTIONS = new Set(['bet', 'hit', 'stand', 'double', 'tick']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;

  const user = await requireUser(req);
  if (!user) return fail('unauthorized', 'Log in first.', 401);

  if (
    !rateLimit(`bj:${user.userId}`, 45, 10_000) ||
    !rateLimit(`bj-ip:${clientIp(req)}`, 120, 10_000)
  ) {
    return fail('rate_limited', 'Too many actions — wait a second.', 429, 2);
  }

  const body = await readJson<{ roomId?: unknown; action?: unknown; amount?: unknown }>(req);
  const roomId = typeof body?.roomId === 'string' ? body.roomId : '';
  const action = typeof body?.action === 'string' ? body.action : '';

  if (!UUID_RE.test(roomId)) return fail('bad_request', 'Invalid room id.', 422);
  if (!ACTIONS.has(action)) return fail('bad_request', 'Unknown action.', 422);

  const amount = Number(body?.amount ?? 0);
  if (action === 'bet' && (!Number.isInteger(amount) || amount <= 0 || amount > 100_000)) {
    return fail('bad_bet', 'Bet must be a positive whole number.', 422);
  }

  const client = asCaller(req);

  if (action === 'tick') {
    // Advances expiring timers (server-authoritative clock).
    const { error: tickErr } = await client.rpc('bj_tick', { p_room: roomId });
    if (tickErr && tickErr.code !== '42501') console.error('bj_tick failed', tickErr);
  } else {
    const { error } = await client.rpc('bj_action', {
      p_room: roomId,
      p_action: action,
      p_amount: action === 'bet' ? amount : 0,
    });

    if (error) {
      // Map Postgres error codes to friendly, non-leaky client codes.
      const map: Record<string, [string, number, string]> = {
        '42501': ['forbidden', 403, 'You are not at this table.'],
        P0002: ['room_not_found', 404, 'That room no longer exists.'],
        P0001: ['insufficient_chips', 402, 'Not enough chips for that.'],
        NO_CHIPS: ['insufficient_chips', 402, 'Not enough chips for that.'],
        BET_LOW: ['bet_too_low', 422, 'Below the table minimum.'],
        BET_HIGH: ['bet_too_high', 422, 'Above the table maximum.'],
        P0005: ['room_full', 409, 'Every seat is taken.'],
        P0006: ['betting_closed', 409, 'Betting for this round is closed.'],
        P0007: ['game_not_started', 409, 'The host has not started the game yet.'],
        P0008: ['bet_already_placed', 409, 'You already bet this round.'],
        P0011: ['not_your_turn', 409, 'It is not your turn.'],
        P0012: ['hand_finished', 409, 'That hand is already finished.'],
        P0013: ['doubled_cannot_hit', 409, 'You doubled — no more cards.'],
        P0014: ['double_first_two_only', 409, 'You can only double on the first two cards.'],
        P0015: ['already_doubled', 409, 'You already doubled.'],
        P0009: ['no_bet_this_round', 409, 'Place a bet first.'],
        P0010: ['not_dealt_yet', 409, 'Cards are still being dealt.'],
        P0016: ['not_seated', 409, 'Re-join the table to grab a seat.'],
        '22023': ['bad_request', 422, 'That move is not allowed.'],
      };
      const [code, status, message] = map[error.code ?? ''] ?? [
        'error',
        500,
        'Something went wrong.',
      ];
      return fail(code, message, status);
    }
  }

  const { data: view, error: viewErr } = await client.rpc('bj_view', { p_room: roomId });
  if (viewErr) {
    const status = viewErr.code === '42501' ? 403 : 500;
    return fail('error', 'Could not load the table.', status);
  }
  return json({ view });
});
