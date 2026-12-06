-- ══════════════════════════════════════════════════════════════════════════════
--  Blackjack — server-authoritative engine
--
--  Flow (timers enforced server-side, so a backgrounded tab cannot stall a table):
--    betting (20s) → dealing → player_turns (20s each, in seat order) → dealer
--    → payout → done → next betting window
--
--  The client never receives the sleeve order, the hole card, or any total that
--  depends on hidden information. `bj_view()` is the only read path.
--
--  Two independent flags on round_players:
--    acted   – this seat has finished acting (stood / busted / doubled)
--    settled – chips for this seat have been paid out
-- ══════════════════════════════════════════════════════════════════════════════

-- ────────────────────────────────────────────────────────────── pure rules
-- visible card = 'AS', 'TH', '5D', … (rank + suit)
create or replace function public.bj_rank_value(p_card text)
returns int language sql immutable as $$
  select case substr(p_card, 1, 1)
    when 'A' then 11 when 'K' then 10 when 'Q' then 10
    when 'J' then 10 when 'T' then 10
    else substr(p_card, 1, 1)::int end;
$$;

-- Best total: count aces as 11, then flex as many aces down to 1 as needed.
create or replace function public.bj_total(p_cards text[])
returns int language sql immutable as $$
  select case when coalesce(array_length(p_cards, 1), 0) = 0 then 0 else
    t.raw - 10 * least(t.aces, greatest(0, ceil((t.raw - 21) / 10.0)::int))
  end
  from (
    select coalesce(sum(public.bj_rank_value(c)), 0)::int as raw,
           count(*) filter (where substr(c, 1, 1) = 'A')::int as aces
    from unnest(p_cards) c
  ) t;
$$;

create or replace function public.bj_is_blackjack(p_cards text[])
returns boolean language sql immutable as $$
  select coalesce(array_length(p_cards, 1), 0) = 2 and public.bj_total(p_cards) = 21;
$$;

create or replace function public.bj_is_soft(p_cards text[])
returns boolean language sql immutable as $$
  select coalesce(array_length(p_cards, 1), 0) > 0
         and public.bj_total(p_cards) <> public.bj_total(
           array(select case when substr(c, 1, 1) = 'A' then '1' || substr(c, 2) else c end
                 from unnest(p_cards) c));
$$;

-- Dealer hits below 17 and stands on all 17s (soft or hard).
create or replace function public.bj_dealer_should_hit(p_cards text[])
returns boolean language sql immutable as $$ select public.bj_total(p_cards) < 17; $$;

-- Settlement for one hand: blackjack | win | push | lose | bust
create or replace function public.bj_settle(p_player text[], p_dealer text[])
returns text language sql immutable as $$
  select case
    when public.bj_total(p_player) > 21 then 'bust'
    when public.bj_is_blackjack(p_player) and public.bj_is_blackjack(p_dealer) then 'push'
    when public.bj_is_blackjack(p_player) then 'blackjack'
    when public.bj_is_blackjack(p_dealer) then 'lose'
    when public.bj_total(p_dealer) > 21 then 'win'
    when public.bj_total(p_player) > public.bj_total(p_dealer) then 'win'
    when public.bj_total(p_player) = public.bj_total(p_dealer) then 'push'
    else 'lose' end;
$$;

-- Cash returned for a settled hand (stake included): blackjack 3:2, win 1:1, push stake.
create or replace function public.bj_payout(p_result text, p_bet int)
returns int language sql immutable as $$
  select case p_result
    when 'blackjack' then floor(p_bet * 2.5)::int
    when 'win' then p_bet * 2
    when 'push' then p_bet
    else 0 end;
$$;

-- ────────────────────────────────────────────────────────────── shoe
-- 6 decks, crypto-shuffled by Postgres, reshuffled at 75% penetration.
create or replace function public.bj_draw(p_room uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_deck public.decks;
  v_card text;
begin
  select * into v_deck from public.decks
   where room_id = p_room order by shuffled_at desc limit 1 for update;

  if v_deck.id is null
     or v_deck.cursor + 1 > floor(array_length(v_deck.cards, 1) * v_deck.penetration)::int then
    insert into public.decks (room_id, cards, cursor)
    values (
      p_room,
      (select array_agg(c order by extensions.gen_random_uuid())
         from (
           select r || s as c
           from unnest(array['A','2','3','4','5','6','7','8','9','T','J','Q','K']) r,
                unnest(array['S','H','D','C']) s,
                generate_series(1, 6)
         ) all_cards),
      0
    )
    returning * into v_deck;
    delete from public.decks where room_id = p_room and id <> v_deck.id;
  end if;

  v_card := v_deck.cards[v_deck.cursor + 1];
  update public.decks set cursor = cursor + 1 where id = v_deck.id;
  return v_card;
end $$;
revoke all on function public.bj_draw(uuid) from public, anon, authenticated;

-- ────────────────────────────────────────────────────────────── helpers
-- Next seat after p_after that still has to act; null when everyone is done.
create or replace function public.bj_next_seat(p_round uuid, p_after smallint)
returns smallint language plpgsql stable security definer set search_path = public as $$
declare v_seat smallint;
begin
  select seat into v_seat from public.round_players
   where round_id = p_round and not acted and total_bet > 0
     and (p_after is null or seat > p_after)
   order by seat limit 1;
  return v_seat;
end $$;

create or replace function public.bj_hand_json(p_cards text[], p_bet int)
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'cards', to_jsonb(p_cards), 'bet', p_bet, 'result', null,
    'payout', 0, 'doubled', false
  );
$$;

-- Refund every open bet in the room's live round (interrupted game).
create or replace function public.bj_cancel_round(p_room uuid, p_reason text default 'cancelled')
returns void language plpgsql security definer set search_path = public as $$
declare v_round public.game_rounds; v_rp public.round_players;
begin
  select * into v_round from public.game_rounds
   where room_id = p_room and phase not in ('done','cancelled')
   order by round_no desc limit 1 for update;
  if v_round.id is null then return; end if;

  for v_rp in select * from public.round_players
              where round_id = v_round.id and not settled and total_bet > 0 loop
    perform public.credit_chips(v_rp.user_id, v_rp.total_bet, 'refund',
      'refund:' || v_round.id || ':' || v_rp.user_id);
    update public.round_players
       set acted = true, settled = true, payout = v_rp.total_bet, net = 0
     where id = v_rp.id;
  end loop;

  update public.game_rounds set phase = 'cancelled', finished_at = now(),
         dealer_hidden = true, deadline = null, seat_turn = null
   where id = v_round.id;
end $$;
revoke all on function public.bj_cancel_round(uuid, text) from public, anon, authenticated;

-- Opens the next betting window if the room is playing and no round is live.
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
  values (p_room, v_no, 'betting', now() + interval '20 seconds')
  returning * into v_round;

  update public.rooms
     set game_state = jsonb_build_object('phase', 'betting', 'round', v_no)
   where id = p_room;

  return v_round.id;
end $$;

-- ────────────────────────────────────────────────────────────── dealing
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
    -- nobody bet: close quietly; the next tick opens a fresh betting window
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

  -- second card to each player, then the dealer's up-card + hole card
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
         deadline = now() + interval '20 seconds'
   where id = v_round.id;

  -- Auto-stand anyone holding a natural blackjack: they cannot improve, and
  -- leaving it to a 20s timer only stalls the table. (Insurance is out of scope.)
  for v_rp in select * from public.round_players
              where round_id = v_round.id and total_bet > 0 and not acted loop
    if public.bj_is_blackjack(
         array(select jsonb_array_elements_text(v_rp.hands -> 0 -> 'cards'))) then
      update public.round_players set acted = true where id = v_rp.id;
    end if;
  end loop;

  -- Re-anchor the turn to the first seat that still has to act.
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

-- ────────────────────────────────────────────────────────────── dealer + payouts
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
  v_guard int := 0;
begin
  select * into v_round from public.game_rounds
   where room_id = p_room and phase = 'player_turns'
   order by round_no desc limit 1 for update;
  if v_round.id is null then return; end if;

  update public.game_rounds set phase = 'dealer' where id = v_round.id;
  v_dealer := v_round.dealer_cards;

  -- Dealer only draws while at least one hand is still live (<= 21).
  select count(*) into v_live
  from public.round_players rp, jsonb_array_elements(rp.hands) h
  where rp.round_id = v_round.id
    and public.bj_total(array(select jsonb_array_elements_text(h->'cards'))) <= 21;

  if v_live > 0 then
    while public.bj_dealer_should_hit(v_dealer) and v_guard < 20 loop
      v_guard := v_guard + 1;
      v_dealer := v_dealer || public.bj_draw(p_room);
    end loop;
  end if;

  update public.game_rounds
     set dealer_cards = v_dealer,
         dealer_hidden = false,
         dealer_total = public.bj_total(v_dealer),
         phase = 'payout',
         seat_turn = null,
         deadline = null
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

-- Move to the next seat, or settle the round when nobody is left to act.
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
    update public.game_rounds
       set seat_turn = v_next, deadline = now() + interval '20 seconds'
     where id = v_round.id;
  end if;
end $$;
revoke all on function public.bj_advance(uuid, smallint) from public, anon, authenticated;

create or replace function public.bj_stand(p_room uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_round public.game_rounds; v_rp public.round_players;
begin
  select * into v_round from public.game_rounds
   where room_id = p_room and phase = 'player_turns'
   order by round_no desc limit 1 for update;
  if v_round.id is null then return; end if;

  select * into v_rp from public.round_players
   where round_id = v_round.id and user_id = p_user;
  if v_rp.id is null or v_rp.acted then return; end if;

  update public.round_players set acted = true where id = v_rp.id;
  perform public.bj_advance(p_room, v_rp.seat);
end $$;
revoke all on function public.bj_stand(uuid, uuid) from public, anon, authenticated;

-- ────────────────────────────────────────────────────────────── tick (timers)
-- Called from any member's heartbeat/action; advances every expired phase.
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

  if v_round.phase = 'betting' and v_round.deadline < v_now then
    perform public.bj_deal(p_room);
    return;
  end if;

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

  if v_round.phase = 'player_turns' and not exists (
    select 1 from public.round_players
     where round_id = v_round.id and not acted and total_bet > 0
  ) then
    perform public.bj_finish_round(p_room);
    return;
  end if;

  -- abandoned table: refund open bets and reset
  if v_round.phase in ('dealing','player_turns')
     and v_round.created_at < v_now - interval '10 minutes'
     and not exists (select 1 from public.room_players where room_id = p_room and connected) then
    perform public.bj_cancel_round(p_room, 'table_empty');
  end if;
end $$;

-- ────────────────────────────────────────────────────────────── player intents
create or replace function public.bj_action(p_room uuid, p_action text, p_amount int default 0)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_room public.rooms;
  v_round public.game_rounds;
  v_rp public.round_players;
  v_hand jsonb;
  v_cards text[];
  v_seat smallint;
  v_max int;
  v_balance int;
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '42501'; end if;

  select * into v_room from public.rooms where id = p_room;
  if v_room.id is null then raise exception 'room_not_found' using errcode = 'P0002'; end if;
  if not public.is_room_member(p_room) then raise exception 'not_in_room' using errcode = '42501'; end if;

  perform public.bj_tick(p_room);

  select * into v_round from public.game_rounds
   where room_id = p_room and phase not in ('done','cancelled')
   order by round_no desc limit 1;

  if v_round.id is not null then
    select * into v_rp from public.round_players
     where round_id = v_round.id and user_id = v_user;
  end if;

  -- ── bet ───────────────────────────────────────────────────────────────────
  if p_action = 'bet' then
    if v_room.status <> 'playing' then raise exception 'game_not_started' using errcode = 'P0007'; end if;
    if v_round.id is null or v_round.phase <> 'betting' then
      raise exception 'betting_closed' using errcode = 'P0006';
    end if;

    if p_amount < v_room.min_bet then raise exception 'bet_too_low' using errcode = 'BET_LOW'; end if;
    v_max := coalesce(nullif(v_room.max_bet, 0), v_room.min_bet * 20);
    if p_amount > v_max then raise exception 'bet_too_high' using errcode = 'BET_HIGH'; end if;

    select chips into v_balance from public.profiles where id = v_user for update;
    if v_balance < p_amount then raise exception 'insufficient_chips' using errcode = 'NO_CHIPS'; end if;

    -- Idempotent: re-sending the same bet is a no-op (double-tap / retry safe).
    if v_rp.id is not null and v_rp.bet > 0 then
      if v_rp.bet = p_amount then return; end if;
      raise exception 'bet_already_placed' using errcode = 'P0008';
    end if;

    perform public.credit_chips(v_user, -p_amount, 'bet',
      'round:' || v_round.id || ':' || v_user || ':bet');

    if v_rp.id is null then
      -- Seat inside the round MUST come from the seat the player already holds
      -- in the room: two players who both asked for a "free" seat in the lobby
      -- would otherwise be handed the same number and the turn order breaks.
      select seat into v_seat from public.room_players
       where room_id = p_room and user_id = v_user;
      if v_seat is null then raise exception 'not_seated' using errcode = 'P0016'; end if;
      insert into public.round_players (round_id, user_id, seat, bet, total_bet)
      values (v_round.id, v_user, v_seat, p_amount, p_amount);
    else
      update public.round_players set bet = p_amount, total_bet = p_amount where id = v_rp.id;
    end if;
    return;
  end if;

  -- The round can settle between the client rendering a button and the tap
  -- landing (another seat doubling, a timeout, a natural blackjack auto-standing).
  -- Late actions are no-ops, not errors: the poll picks up the settled table.
  if v_round.id is null then return; end if;
  if v_rp.id is null then raise exception 'no_bet_this_round' using errcode = 'P0009'; end if;

  v_hand := v_rp.hands -> 0;
  if v_hand is null then raise exception 'not_dealt_yet' using errcode = 'P0010'; end if;
  v_cards := array(select jsonb_array_elements_text(v_hand->'cards'));

  if p_action in ('hit', 'stand', 'double') then
    if v_round.phase <> 'player_turns' then raise exception 'not_your_turn' using errcode = 'P0011'; end if;
    if v_round.seat_turn is distinct from v_rp.seat then
      raise exception 'not_your_turn' using errcode = 'P0011';
    end if;
    if v_rp.acted then return; end if;   -- already stood / busted / auto-played
  end if;

  -- ── hit ───────────────────────────────────────────────────────────────────
  if p_action = 'hit' then
    if coalesce((v_hand->>'doubled')::boolean, false) then
      raise exception 'doubled_cannot_hit' using errcode = 'P0013';
    end if;
    v_cards := v_cards || public.bj_draw(p_room);
    v_hand := jsonb_set(v_hand, '{cards}', to_jsonb(v_cards));
    update public.round_players set hands = jsonb_build_array(v_hand) where id = v_rp.id;

    if public.bj_total(v_cards) >= 21 then
      perform public.bj_stand(p_room, v_user);
    end if;
    return;
  end if;

  -- ── stand ─────────────────────────────────────────────────────────────────
  if p_action = 'stand' then
    perform public.bj_stand(p_room, v_user);
    return;
  end if;

  -- ── double down ───────────────────────────────────────────────────────────
  if p_action = 'double' then
    if array_length(v_cards, 1) <> 2 then raise exception 'double_first_two_only' using errcode = 'P0014'; end if;
    if v_rp.total_bet <> v_rp.bet then raise exception 'already_doubled' using errcode = 'P0015'; end if;

    select chips into v_balance from public.profiles where id = v_user for update;
    if v_balance < v_rp.bet then raise exception 'insufficient_chips' using errcode = 'NO_CHIPS'; end if;

    perform public.credit_chips(v_user, -v_rp.bet, 'bet',
      'round:' || v_round.id || ':' || v_user || ':double');

    v_cards := v_cards || public.bj_draw(p_room);
    v_hand := jsonb_set(v_hand, '{cards}', to_jsonb(v_cards));
    v_hand := jsonb_set(v_hand, '{bet}', to_jsonb(v_rp.bet * 2));
    v_hand := jsonb_set(v_hand, '{doubled}', 'true');

    update public.round_players
       set hands = jsonb_build_array(v_hand), total_bet = v_rp.bet * 2, doubled = true
     where id = v_rp.id;

    perform public.bj_stand(p_room, v_user);
    return;
  end if;

  raise exception 'unknown_action' using errcode = '22023';
end $$;

-- ────────────────────────────────────────────────────────────── read model
create or replace function public.bj_view(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_room public.rooms;
  v_round public.game_rounds;
  v_players jsonb;
  v_you jsonb;
  v_dealer_total int;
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
      'seat_turn', v_round.seat_turn,
      'deadline', v_round.deadline
    ) end,
    'players', coalesce(v_players, '[]'::jsonb),
    'you', v_you,
    'server_time', now()
  );
end $$;

revoke all on function public.bj_action(uuid, text, int) from public, anon;
revoke all on function public.bj_view(uuid) from public, anon;
revoke all on function public.bj_tick(uuid) from public, anon;

grant execute on function public.bj_action(uuid, text, int) to authenticated;
grant execute on function public.bj_view(uuid) to authenticated;
grant execute on function public.bj_tick(uuid) to authenticated;

-- Personal round history (audit trail shown in Profile).
create or replace function public.my_rounds(p_limit int default 20)
returns table (
  round_id uuid, round_no int, room_name text, bet int,
  payout int, net int, result text, created_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select g.id, g.round_no, r.name, rp.total_bet, rp.payout, rp.net, rp.result, rp.created_at
  from public.round_players rp
  join public.game_rounds g on g.id = rp.round_id
  join public.rooms r on r.id = g.room_id
  where rp.user_id = auth.uid() and rp.settled
  order by rp.created_at desc
  limit least(greatest(p_limit, 1), 100);
$$;
grant execute on function public.my_rounds(int) to authenticated;
