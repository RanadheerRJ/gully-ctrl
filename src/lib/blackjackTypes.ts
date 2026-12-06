/** Shapes returned by `bj_view()` / `blackjack-action`. */

export interface BjHand {
  cards: string[];
  bet: number;
  result: string | null;
  payout: number;
  doubled: boolean;
}

export interface BjPlayer {
  user_id: string;
  username: string;
  avatar: string;
  chips: number;
  seat: number;
  bet: number;
  hands: BjHand[];
  hand_totals: number[];
  doubled: boolean;
  acted: boolean;
  settled: boolean;
  result: string | null;
  net: number;
  payout: number;
  connected: boolean;
  is_host: boolean;
}

export interface BjRound {
  id: string;
  no: number;
  phase: 'betting' | 'dealing' | 'player_turns' | 'dealer' | 'payout' | 'done' | 'cancelled';
  dealer_cards: string[];
  dealer_hidden: boolean;
  dealer_total: number | null;
  seat_turn: number | null;
  deadline: string | null;
}

export interface BjView {
  room: {
    id: string;
    code: string;
    name: string;
    status: 'waiting' | 'playing' | 'closed';
    min_bet: number;
    max_bet: number;
    host_id: string;
    max_players: number;
  };
  round: BjRound | null;
  players: BjPlayer[];
  you: {
    user_id: string;
    chips: number;
    seat: number;
    bet: number;
    hands: BjHand[];
    acted: boolean;
    settled: boolean;
    is_host: boolean;
    is_turn: boolean;
  };
  server_time: string;
}
