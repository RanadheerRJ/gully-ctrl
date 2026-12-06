/**
 * Game plugin interface.
 *
 * Adding a game = one folder under `src/games/<id>/` exporting a `GamePlugin`
 * plus one folder under `supabase/functions/_shared/games/<id>.ts` exporting the
 * server-side rules, and a registry entry in `src/games/registry.ts`.
 * `game_type` on the `rooms` table is the id below.
 */
export interface GamePlugin {
  /** Stable id stored in rooms.game_type, e.g. "blackjack". */
  id: string;
  name: string;
  /** Short pitch shown in the create-room sheet. */
  blurb: string;
  emoji: string;
  minPlayers: number;
  maxPlayers: number;
  /** Default table limits offered when creating a room. */
  defaultMinBet: number;
  defaultMaxBet: number;
  /** Lazy-loaded table UI (keeps the bundle small as games are added). */
  table: () => Promise<{ default: React.ComponentType<TableProps> }>;
  /** Extra sections rendered on the How-to-play screen. */
  rules?: () => Promise<{ default: React.ComponentType }>;
}

export interface TableProps {
  roomId: string;
}

export const SUPPORTED_BET_STEPS = [2, 10, 50, 100, 500] as const;
