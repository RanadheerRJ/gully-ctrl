import type { GamePlugin } from './types';

import blackjack from './blackjack/plugin';

/** All games available in this build. Add a plugin here to ship a new game. */
export const GAME_REGISTRY: Record<string, GamePlugin> = {
  blackjack,
};

export const GAMES = Object.values(GAME_REGISTRY);

export function getGame(id: string | null | undefined): GamePlugin | null {
  if (!id) return null;
  return GAME_REGISTRY[id] ?? null;
}
