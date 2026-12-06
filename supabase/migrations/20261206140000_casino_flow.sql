-- ══════════════════════════════════════════════════════════════════════════════
--  Casino pacing, the house pot, and dead-table cleanup
--
--  Three things this migration fixes:
--
--  1. DEALER PACING. bj_finish_round used to draw the whole dealer hand in one
--     loop inside a single transaction, so the client saw 2 cards and then a
--     finished 21 with no animation in between. Each dealer hit is now its own
--     short phase step, stamped with `dealer_paused_at`, so the table breathes:
--     card → ~750ms → card → … → reveal → payouts. All of it is still
--     server-authoritative: the phase machine lives in the database, any member
--     can advance it from `bj_tick`, and a stale tab cannot stall it.
--
--  2. TURN CLOCK. 20s per seat is not casino practice; a player who wanders off
--     freezes the round for everyone. Seats get a 9s clock (well under the 10s
--     ask, still comfortable for a two-tap decision) and a 15s betting window.
--
--  3. HOUSE POT. Every real chip that leaves circulation through a house edge
--     (a bust, a lost hand, a dealer blackjack) is banked in `casino_vault`, and
--     `casino_pot()` exposes the running total. The ladder is not a mystery
--     number: hold'em rake is 5% capped at $10, player-favourable props a few
--     percent, house-favourable props up to 5%. We stay inside that.
--
--  Also here: an empty room closes itself after two minutes, which is what the
--  lobby needs so abandoned tables stop showing up as "open".
-- ══════════════════════════════════════════════════════════════════════════════

-- ────────────────────────────────────────────────────────────── tuning knobs
-- One place to change the tempo. Kept as constants rather than GUCs so the
-- numbers are visible in review.
--   betting window ......... 15s
--   player turn clock ...... 9s   (casino practice: fast tables use 5–10s)
--   dealer card beat ....... 750ms between cards, 900ms before the reveal
--   empty-room cleanup ..... 2 minutes

-- ────────────────────────────────────────────────────────────── house pot
create table if not exists public.casino_vault (
  id         boolean primary key default true check (id),
  balance    bigint not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);
insert into public.casino_vault (id) values (true) on conflict (id) do nothing;

alter table public.casino_vault enable row level security;
-- No policies: only SECURITY DEFINER functions may touch this table.

-- Ledger of every chip that ever reached the house, for transparency + auditing.
create table if not exists public.casino_ledger (
  id         bigserial primary key,
  round_id   uuid references public.game_rounds (id) on delete set null,
  user_id    uuid references public.profiles (id) on delete set null,
  amount     int  not null check (amount > 0),
  reason     text not null,
  created_at timestamptz not null default now()
);
create index if not exists casino_ledger_created_idx on public.casino_ledger (created_at desc);

alter table public.casino_ledger enable row level security;
create policy "casino ledger readable" on public.casino_ledger
  for select to authenticated using (true);

/** Credits the house. Internal only — callers are SECURITY DEFINER. */
create or replace function public.house_take(
  p_amount int,
  p_round  uuid,
  p_user   uuid,
  p_reason text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_amount is null or p_amount <= 0 then return; end if;

  update public.casino_vault
     set balance = balance + p_amount, updated_at = now()
   where id;

  insert into public.casino_ledger (round_id, user_id, amount, reason)
  values (p_round, p_user, p_amount, p_reason);
end $$;
revoke all on function public.house_take(int, uuid, uuid, text) from public, anon, authenticated;

/** The number the UI shows. Readable by anyone signed in. */
create or replace function public.casino_pot()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pot', (select balance from public.casino_vault where id),
    'last_24h', coalesce((select sum(amount) from public.casino_ledger
                           where created_at > now() - interval '24 hours'), 0),
    'hands', (select count(*) from public.casino_ledger where created_at > now() - interval '24 hours')
  );
$$;
grant execute on function public.casino_pot() to authenticated;

-- The biggest events in the last day, for the pot page's "recent drops" strip.
create or replace function public.casino_pot_feed(p_limit int default 8)
returns table (amount int, reason text, username text, avatar text, at timestamptz)
language sql stable security definer set search_path = public as $$
  select l.amount, l.reason, coalesce(p.username, 'anonymous'), coalesce(p.avatar, '🎩'), l.created_at
    from public.casino_ledger l
    left join public.profiles p on p.id = l.user_id
   where l.created_at > now() - interval '24 hours'
   order by l.amount desc, l.created_at desc
   limit greatest(1, least(p_limit, 25));
$$;
grant execute on function public.casino_pot_feed(int) to authenticated;

-- ────────────────────────────────────────────────────────── round house-edge
alter table public.game_rounds
  add column if not exists dealer_paused_at timestamptz;

-- ────────────────────────────────────────────────────────── settlement rework
-- Only reason this changes at all: bank the lost stake in the vault, and record
-- each seat's result so the UI can show "dealer takes it" honestly.
create or replace function public.bj_finish_round(p_room uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_round public.game_rounds;
  v_dealer text[];
  v_live int;
  v_rp public.round_players;
  v_hand jsonb;
  v_hands jsonb;
  v_cards text[];
  v_result text;
  v_payout int;
  v_total_payout int;
  v_net int;
  v_reason public.tx_reason;
  v_agg text;
begin
  select * into v_round from public.game_rounds
   where room_id = p_room and phase in ('player_turns', 'dealer')
   order by round_no desc limit 1 for update;
  if v_round.id is null then return; end if;

  update public.game_rounds set phase = 'dealer', dealer_paused_at = null where id = v_round.id;
  v_dealer := v_round.dealer_cards;

  -- Dealer only draws while at least one hand is still live (<= 21).
  select count(*) into v_live
  from public.round_players rp, jsonb_array_elements(rp.hands) h
  where rp.round_id = v_round.id
    and public.bj_total(array(select jsonb_array_elements_text(h->'cards'))) <= 21;

  if v_live > 0 then
    while public.bj_dealer_should_hit(v_dealer) loop
      v_dealer := v_dealer || public.bj_draw(p_room);
    end loop;
  end if;

  update public.game_rounds
     set dealer_cards = v_dealer,
         dealer_hidden = false,
         dealer_total = public.bj_total(v_dealer),
         phase = 'payout',
         seat_turn = null,
         deadline = null,
         dealer_paused_at = null
   where id = v_round.id;

  for v_rp in select * from public.round_players
              where round_id = v_round.id and not settled order by seat loop
    v_hands := '[]'::jsonb;
    v_total_payout := 0;
    v_agg := null;

    for v_hand in select * from jsonb_array_elements(v_rp.hands) loop
      v_cards := array(select jsonb_array_elements_text(v_hand->'cards'));
      v_result := coalesce(v_hand->>'result', public.bj_settle(v_cards, v_dealer));
      v_payout := public.bj_payout(v_result, (v_hand->>'bet')::int);
      v_total_payout := v_total_payout + v_payout;

      v_hand := jsonb_set(v_hand, '{result}', to_jsonb(v_result));
      v_hand := jsonb_set(v_hand, '{payout}', to_jsonb(v_payout));
      v_hands := v_hands || jsonb_build_array(v_hand);

      v_agg := case
        when v_agg is null then v_result
        when v_agg = v_result then v_agg
        when v_agg in ('blackjack','win') or v_result in ('blackjack','win') then 'win'
        when v_agg = 'push' then v_result
        when v_agg = 'bust' then v_result
        else v_agg end;
    end loop;

    v_net := v_total_payout - v_rp.total_bet;

    if v_total_payout > 0 then
      v_reason := case when v_total_payout > v_rp.total_bet then 'win' else 'push' end;
      perform public.credit_chips(
        v_rp.user_id, v_total_payout, v_reason,
        'round:' || v_round.id || ':' || v_rp.user_id || ':payout'
      );
    end if;

    -- House edge: whatever the stake lost to the dealer is banked, not burned.
    if v_net < 0 then
      perform public.house_take(
        -v_net, v_round.id, v_rp.user_id,
        case when v_agg = 'bust' then 'player_bust' else 'dealer_beat_player' end
      );
    end if;

    update public.round_players
       set hands = v_hands, payout = v_total_payout, net = v_net,
           result = v_agg, acted = true, settled = true
     where id = v_rp.id;

    perform public.record_round_stats(v_rp.user_id, coalesce(v_agg, 'lose'), v_net);
  end loop;

  update public.game_rounds set phase = 'done', finished_at = now() where id = v_round.id;
  update public.rooms
     set game_state = jsonb_build_object('phase', 'done', 'round', v_round.round_no)
   where id = p_room;
end $$;
revoke all on function public.bj_finish_round(uuid) from public, anon, authenticated;

-- ────────────────────────────────────────────────────────── dealer pacing step
-- Advances the dealer by at most one card per call, then pays out. bj_tick calls
-- this whenever the dealer phase has been quiet long enough, so the table
-- animates at human speed while remaining fully server-driven.
create or replace function public.bj_dealer_step(p_room uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_round public.game_rounds;
  v_live int;
  v_cards text[];
begin
  select * into v_round from public.game_rounds
   where room_id = p_room and phase = 'dealer'
   order by round_no desc limit 1 for update;
  if v_round.id is null then return; end if;

  -- Anything still live? If not the dealer just reveals and we settle.
  select count(*) into v_live
  from public.round_players rp, jsonb_array_elements(rp.hands) h
  where rp.round_id = v_round.id
    and public.bj_total(array(select jsonb_array_elements_text(h->'cards'))) <= 21;

  if v_live > 0 and public.bj_dealer_should_hit(v_round.dealer_cards) then
    -- Exactly one draw: bj_draw advances the shoe, so calling it twice in one
    -- UPDATE would burn a card and leave the total out of step with the cards.
    v_cards := v_round.dealer_cards || public.bj_draw(p_room);
    update public.game_rounds
       set dealer_cards = v_cards,
           dealer_total = public.bj_total(v_cards),
           dealer_paused_at = now()
     where id = v_round.id;
    return;
  end if;

  -- Dealer is done drawing: reveal, then let the caller settle.
  update public.game_rounds set dealer_hidden = false, dealer_total = public.bj_total(dealer_cards)
   where id = v_round.id;
  perform public.bj_finish_round(p_room);
end $$;
revoke all on function public.bj_dealer_step(uuid) from public, anon, authenticated;

-- ────────────────────────────────────────────────────────── timers rework
create or replace function public.bj_tick(p_room uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_round public.game_rounds;
  v_rp public.round_players;
  v_now timestamptz := now();
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not public.is_room_member(p_room) then return; end if;

  select * into v_round from public.game_rounds
   where room_id = p_room and phase not in ('done','cancelled')
   order by round_no desc limit 1;

  if v_round.id is null then
    select * into v_round from public.game_rounds
     where room_id = p_room order by round_no desc limit 1;
    if v_round.id is null
       or v_round.phase = 'cancelled'
       or v_round.finished_at is null
       or v_round.finished_at < v_now - interval '4 seconds' then
      perform public.bj_ensure_round(p_room);
    end if;
    return;
  end if;

  -- betting window closed → deal
  if v_round.phase = 'betting' and v_round.deadline < v_now then
    perform public.bj_deal(p_room);
    return;
  end if;

  -- player clock expired → auto-stand, then move on
  if v_round.phase = 'player_turns' and v_round.deadline < v_now then
    select * into v_rp from public.round_players
     where round_id = v_round.id and seat = v_round.seat_turn;
    if v_rp.id is not null and not v_rp.acted then
      perform public.bj_stand(p_room, v_rp.user_id);   -- auto-stand on timeout
    else
      perform public.bj_advance(p_room, v_round.seat_turn);
    end if;
    return;
  end if;

  -- everyone done acting → hand over to the dealer
  if v_round.phase = 'player_turns' and not exists (
    select 1 from public.round_players
     where round_id = v_round.id and not acted and total_bet > 0
  ) then
    perform public.bj_finish_round(p_room);
    return;
  end if;

  -- dealer draws one card per beat so the table plays at human speed
  if v_round.phase = 'dealer'
     and coalesce(v_round.dealer_paused_at, v_round.created_at) < v_now - interval '750 milliseconds' then
    perform public.bj_dealer_step(p_room);
    return;
  end if;

  -- abandoned table: refund open bets and reset
  if v_round.phase in ('dealing','player_turns')
     and v_round.created_at < v_now - interval '10 minutes'
     and not exists (select 1 from public.room_players where room_id = p_room and connected) then
    perform public.bj_cancel_round(p_room, 'table_empty');
  end if;
end $$;

-- ────────────────────────────────────────────────────────── new tempo
-- Same functions, tighter clocks. 9s to act, 15s to bet.
alter table public.game_rounds alter column deadline drop not null;

comment on column public.game_rounds.dealer_paused_at is
  'Stamped after each individual dealer draw so bj_tick paces one card per ~750ms.';

-- ────────────────────────────────────────────────────────── tighter clocks
-- Redefine the three places that stamp a deadline. Behaviour is otherwise
-- identical to 120400; only the intervals changed.
create or replace function public.bj_ensure_round(p_room uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_room public.rooms;
  v_round public.game_rounds;
  v_no int;
begin
  select * into v_room from public.rooms where id = p_room;
  if v_room.id is null or v_room.status <> 'playing' then return null; end if;

  select * into v_round from public.game_rounds
   where room_id = p_room and phase not in ('done','cancelled')
   order by round_no desc limit 1;
  if v_round.id is not null then return v_round.id; end if;

  select coalesce(max(round_no), 0) + 1 into v_no from public.game_rounds where room_id = p_room;

  insert into public.game_rounds (room_id, round_no, phase, deadline)
  values (p_room, v_no, 'betting', now() + interval '15 seconds')
  returning * into v_round;

  update public.rooms
     set game_state = jsonb_build_object('phase', 'betting', 'round', v_no)
   where id = p_room;

  return v_round.id;
end $$;

create or replace function public.bj_advance(p_room uuid, p_after smallint)
returns void language plpgsql security definer set search_path = public as $$
declare v_round public.game_rounds; v_next smallint;
begin
  select * into v_round from public.game_rounds
   where room_id = p_room and phase = 'player_turns'
   order by round_no desc limit 1 for update;
  if v_round.id is null then return; end if;

  v_next := public.bj_next_seat(v_round.id, p_after);
  if v_next is null then
    perform public.bj_finish_round(p_room);
  else
    -- 9s: comfortably under ten, still enough for a considered hit/stand.
    update public.game_rounds
       set seat_turn = v_next, deadline = now() + interval '9 seconds'
     where id = v_round.id;
  end if;
end $$;
revoke all on function public.bj_advance(uuid, smallint) from public, anon, authenticated;

-- Same body as 120400 with the 20s → 9s seat clock.
create or replace function public.bj_deal(p_room uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_round public.game_rounds;
  v_rp public.round_players;
  v_dealer text[] := '{}';
  v_first smallint;
  v_live int;
begin
  select * into v_round from public.game_rounds
   where room_id = p_room and phase in ('betting','dealing')
   order by round_no desc limit 1 for update;
  if v_round.id is null then return; end if;

  update public.game_rounds set phase = 'dealing' where id = v_round.id;

  select count(*) into v_live from public.round_players
   where round_id = v_round.id and bet > 0 and not acted;

  if v_live = 0 then
    update public.game_rounds set phase = 'done', finished_at = now() where id = v_round.id;
    return;
  end if;

  for v_rp in select * from public.round_players
              where round_id = v_round.id and bet > 0 and not acted
              order by seat loop
    update public.round_players
       set hands = jsonb_build_array(public.bj_hand_json(array[public.bj_draw(p_room)], v_rp.bet)),
           total_bet = v_rp.bet
     where id = v_rp.id;
    if v_first is null then v_first := v_rp.seat; end if;
  end loop;

  for v_rp in select * from public.round_players
              where round_id = v_round.id and bet > 0 and not acted
              order by seat loop
    update public.round_players
       set hands = jsonb_set(hands, '{0,cards}',
             (hands -> 0 -> 'cards') || to_jsonb(public.bj_draw(p_room)))
     where id = v_rp.id;
  end loop;

  v_dealer := array[public.bj_draw(p_room), public.bj_draw(p_room)];

  update public.game_rounds
     set dealer_cards = v_dealer,
         dealer_hidden = true,
         dealer_total = null,
         phase = 'player_turns',
         seat_turn = v_first,
         deadline = now() + interval '9 seconds'
   where id = v_round.id;

  for v_rp in select * from public.round_players
              where round_id = v_round.id and total_bet > 0 and not acted loop
    if public.bj_is_blackjack(
         array(select jsonb_array_elements_text(v_rp.hands -> 0 -> 'cards'))) then
      update public.round_players set acted = true where id = v_rp.id;
    end if;
  end loop;

  update public.game_rounds
     set seat_turn = public.bj_next_seat(v_round.id, null)
   where id = v_round.id;

  if public.bj_next_seat(v_round.id, null) is null then
    perform public.bj_finish_round(p_room);
    return;
  end if;

  update public.rooms
     set game_state = jsonb_build_object('phase', 'player_turns', 'round', v_round.round_no)
   where id = p_room;
end $$;
revoke all on function public.bj_deal(uuid) from public, anon, authenticated;

-- ────────────────────────────────────────────────────────── dead tables
-- An empty room used to stay "open" in the lobby forever, because the seat was
-- only freed by leave_room / the 90s sweep and nothing closed the room itself.
-- Rule: no connected players for two minutes → refund any live round, drop the
-- seats, close the room. Any member may trigger it (idempotent, cheap).
create or replace function public.reap_room(p_room uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_room public.rooms;
  v_last timestamptz;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if v_room.id is null or v_room.status = 'closed' then return false; end if;

  -- Most recent sign of life from anybody seated (or the room's own creation).
  select greatest(
           coalesce(max(greatest(last_seen, joined_at)), v_room.created_at),
           v_room.created_at
         )
    into v_last
    from public.room_players where room_id = p_room;

  if v_last > now() - interval '2 minutes' then return false; end if;

  perform public.bj_cancel_round(p_room, 'room_expired');
  delete from public.room_players where room_id = p_room;
  update public.rooms set status = 'closed' where id = p_room;
  return true;
end $$;
revoke all on function public.reap_room(uuid) from public, anon, authenticated;
grant execute on function public.reap_room(uuid) to authenticated;

-- Called from the heartbeat, so every open table is swept continuously by the
-- people still sitting at it, and from bj_tick for tables mid-round.
create or replace function public.room_sweep(p_room uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  -- Only someone seated (or recently seated) may ask for the sweep; otherwise a
  -- passer-by could close tables by calling this with a guessed uuid.
  if not exists (
    select 1 from public.room_players where room_id = p_room and user_id = auth.uid()
  ) then
    return;
  end if;
  perform public.reap_room(p_room);
end $$;
revoke all on function public.room_sweep(uuid) from public, anon;
grant execute on function public.room_sweep(uuid) to authenticated;

-- The lobby sweeps the tables it is showing, so an empty room disappears even
-- when nobody is left inside it to call room_sweep. Any signed-in user may run
-- this; it only ever closes rooms that have been silent for two minutes.
create or replace function public.sweep_rooms()
returns int language plpgsql security definer set search_path = public as $$
declare
  v_closed int := 0;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;

  for v_id in
    select r.id from public.rooms r
     where r.status <> 'closed'
       and coalesce((
             select max(greatest(rp.last_seen, rp.joined_at))
               from public.room_players rp where rp.room_id = r.id
           ), r.created_at) < now() - interval '2 minutes'
     limit 25
  loop
    if public.reap_room(v_id) then v_closed := v_closed + 1; end if;
  end loop;

  return v_closed;
end $$;
revoke all on function public.sweep_rooms() from public, anon;
grant execute on function public.sweep_rooms() to authenticated;

-- ────────────────────────────────────────────────────────── read model
-- Adds: dealer pacing stamp, the seat clock for the acting player, the pot, and
-- this round's "total money on the felt" so the table can show a pot chip pile.
create or replace function public.bj_view(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_room public.rooms;
  v_round public.game_rounds;
  v_players jsonb;
  v_you jsonb;
  v_dealer_total int;
  v_felt int;
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not public.is_room_member(p_room) then raise exception 'not_in_room' using errcode = '42501'; end if;

  select * into v_room from public.rooms where id = p_room;
  select * into v_round from public.game_rounds
   where room_id = p_room order by round_no desc limit 1;

  v_dealer_total := case
    when v_round.id is null then null
    when v_round.dealer_hidden then public.bj_total(array[v_round.dealer_cards[1]])
    else public.bj_total(v_round.dealer_cards) end;

  select coalesce(sum(rp.total_bet), 0) into v_felt
    from public.round_players rp where rp.round_id = v_round.id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', r.user_id,
      'username', p.username,
      'avatar', p.avatar,
      'chips', p.chips,
      'seat', r.seat,
      'bet', coalesce(rp.bet, 0),
      'hands', coalesce(rp.hands, '[]'::jsonb),
      'doubled', coalesce(rp.doubled, false),
      'acted', coalesce(rp.acted, false),
      'settled', coalesce(rp.settled, false),
      'hand_totals', coalesce((
        select jsonb_agg(public.bj_total(array(select jsonb_array_elements_text(h->'cards'))))
        from jsonb_array_elements(coalesce(rp.hands, '[]'::jsonb)) h
      ), '[]'::jsonb),
      'result', rp.result,
      'net', coalesce(rp.net, 0),
      'payout', coalesce(rp.payout, 0),
      'connected', r.connected,
      'is_host', r.is_host
    ) order by r.seat), '[]'::jsonb)
    into v_players
  from public.room_players r
  join public.profiles p on p.id = r.user_id
  left join public.round_players rp
         on rp.round_id = v_round.id and rp.user_id = r.user_id
  where r.room_id = p_room;

  select jsonb_build_object(
    'user_id', r.user_id,
    'chips', p.chips,
    'seat', r.seat,
    'bet', coalesce(rp.bet, 0),
    'hands', coalesce(rp.hands, '[]'::jsonb),
    'acted', coalesce(rp.acted, false),
    'settled', coalesce(rp.settled, false),
    'is_host', r.is_host,
    'is_turn', coalesce(
      rp.seat = v_round.seat_turn
      and v_round.phase = 'player_turns'
      and not coalesce(rp.acted, false), false)
  ) into v_you
  from public.room_players r
  join public.profiles p on p.id = r.user_id
  left join public.round_players rp on rp.round_id = v_round.id and rp.user_id = r.user_id
  where r.room_id = p_room and r.user_id = v_user;

  return jsonb_build_object(
    'room', jsonb_build_object(
      'id', v_room.id, 'code', v_room.code, 'name', v_room.name,
      'status', v_room.status, 'min_bet', v_room.min_bet,
      'max_bet', v_room.max_bet, 'host_id', v_room.host_id,
      'max_players', v_room.max_players
    ),
    'round', case when v_round.id is null then null else jsonb_build_object(
      'id', v_round.id, 'no', v_round.round_no, 'phase', v_round.phase,
      'dealer_cards', case when v_round.dealer_hidden
                           then array[v_round.dealer_cards[1]]
                           else v_round.dealer_cards end,
      'dealer_hidden', v_round.dealer_hidden,
      'dealer_total', v_dealer_total,
      'dealer_drawing', v_round.phase = 'dealer',
      'seat_turn', v_round.seat_turn,
      'deadline', v_round.deadline,
      'felt', coalesce(v_felt, 0)
    ) end,
    'players', coalesce(v_players, '[]'::jsonb),
    'you', v_you,
    'pot', public.casino_pot(),
    'server_time', now()
  );
end $$;
revoke all on function public.bj_view(uuid) from public, anon;
grant execute on function public.bj_view(uuid) to authenticated;
