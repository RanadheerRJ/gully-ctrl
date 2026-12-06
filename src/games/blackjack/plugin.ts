import type { GamePlugin } from '../types';

const plugin: GamePlugin = {
  id: 'blackjack',
  name: 'Blackjack',
  blurb: 'Closest to 21 wins. Dealer stands on 17. Blackjack pays 3:2.',
  emoji: '🂡',
  minPlayers: 1,
  maxPlayers: 6,
  defaultMinBet: 10,
  defaultMaxBet: 500,
  table: () => import('./BlackjackTable'),
};

export default plugin;
