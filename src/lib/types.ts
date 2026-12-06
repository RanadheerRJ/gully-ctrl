export interface Room {
  id: string;
  code: string;
  name: string;
  game_type: string;
  host_id: string;
  min_bet: number;
  max_bet: number;
  max_players: number;
  is_private: boolean;
  status: 'waiting' | 'playing' | 'closed';
  player_count: number;
  created_at: string;
}

export interface RoomPlayerRow {
  id: string;
  room_id: string;
  user_id: string;
  seat: number;
  is_ready: boolean;
  is_host: boolean;
  connected: boolean;
  joined_at: string;
  last_seen: string;
  username: string;
  avatar: string;
  chips: number;
}

export interface ChatMessage {
  id: number;
  room_id: string;
  user_id: string;
  username: string;
  body: string;
  created_at: string;
}

export type TxReason =
  | 'signup_bonus'
  | 'puzzle_reward'
  | 'bet'
  | 'win'
  | 'push'
  | 'daily_bonus'
  | 'refund'
  | 'streak_bonus';

export interface ChipTransaction {
  id: number;
  user_id: string;
  amount: number;
  reason: TxReason;
  ref_id: string | null;
  created_at: string;
  balance_after: number;
}
