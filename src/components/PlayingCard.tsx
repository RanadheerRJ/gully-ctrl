import { motion } from 'framer-motion';

export type Suit = 'S' | 'H' | 'D' | 'C';

const SUIT_GLYPH: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_RED: Record<Suit, boolean> = { S: false, H: true, D: true, C: false };

/** Parses 'TS' → { rank: '10', suit: 'S' }. */
export function parseCard(card: string): { rank: string; suit: Suit; red: boolean } {
  const rank = card.slice(0, 1).replace('T', '10');
  const suit = (card.slice(1, 2) || 'S') as Suit;
  return { rank, suit, red: SUIT_RED[suit] ?? false };
}

const SIZES = {
  xs: { w: 40, h: 56, rank: 'text-[13px]', suit: 'text-[12px]' },
  sm: { w: 52, h: 74, rank: 'text-sm', suit: 'text-sm' },
  md: { w: 66, h: 94, rank: 'text-lg', suit: 'text-lg' },
  lg: { w: 84, h: 120, rank: 'text-2xl', suit: 'text-2xl' },
};

export function PlayingCard({
  card,
  index = 0,
  size = 'md',
  faceDown = false,
  deal = true,
}: {
  card?: string;
  index?: number;
  size?: keyof typeof SIZES;
  faceDown?: boolean;
  deal?: boolean;
}) {
  const s = SIZES[size];
  const face = card ? parseCard(card) : null;

  return (
    <motion.div
      initial={deal ? { x: 40, y: -70, rotate: 12, opacity: 0, scale: 0.8 } : false}
      animate={{ x: 0, y: 0, rotate: 0, opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 22, delay: index * 0.07 }}
      style={{ width: s.w, height: s.h, marginLeft: index === 0 ? 0 : -s.w * 0.32 }}
      className="relative shrink-0 rounded-[7px] shadow-[0_4px_12px_rgba(0,0,0,0.45)]"
      aria-label={faceDown ? 'Hidden card' : card ? `${face!.rank} of ${face!.suit}` : 'Empty'}
    >
      {faceDown || !face ? (
        <div className="absolute inset-0 overflow-hidden rounded-[7px] border-2 border-gold/60 bg-gradient-to-br from-[#1E1A2E] to-[#0B4D3A]">
          <div className="absolute inset-[3px] rounded-[4px] border border-gold/25 [background-image:repeating-linear-gradient(45deg,rgba(245,179,53,0.16)_0_4px,transparent_4px_8px)]" />
          <span className="absolute inset-0 flex items-center justify-center font-display text-gold/70" style={{ fontSize: s.w * 0.36 }}>
            G
          </span>
        </div>
      ) : (
        <div className="absolute inset-0 rounded-[7px] border border-black/15 bg-[#FFFDF6] text-[#1B1B1B]">
          <div className="absolute left-[5%] top-[3%] flex flex-col items-center leading-none">
            <span className={`font-num font-bold ${s.rank}`}>{face.rank}</span>
            <span className={s.suit}>{SUIT_GLYPH[face.suit]}</span>
          </div>
          <div
            className={`absolute inset-0 flex items-center justify-center ${face.red ? 'text-[#C8102E]' : 'text-[#171717]'}`}
            style={{ fontSize: s.w * 0.46 }}
            aria-hidden
          >
            {SUIT_GLYPH[face.suit]}
          </div>
          <div className="absolute bottom-[3%] right-[5%] rotate-180 leading-none">
            <span className={`block text-center font-num font-bold ${s.rank}`}>{face.rank}</span>
            <span className={`block text-center ${s.suit}`}>{SUIT_GLYPH[face.suit]}</span>
          </div>
        </div>
      )}
    </motion.div>
  );
}

export function CardRow({
  cards,
  hidden,
  size = 'md',
}: {
  cards: string[];
  hidden?: boolean;
  size?: keyof typeof SIZES;
}) {
  return (
    <div className="flex items-start pl-2">
      {cards.map((c, i) => (
        <PlayingCard key={`${c}-${i}`} card={c} index={i} size={size} />
      ))}
      {hidden && <PlayingCard key="hole" index={cards.length} size={size} faceDown />}
    </div>
  );
}

/** A small pill showing a hand total, coloured by bust / blackjack. */
export function HandTotal({ total, cards, hidden }: { total: number; cards: string[]; hidden?: boolean }) {
  if (cards.length === 0) return null;
  const bust = total > 21;
  const blackjack = cards.length === 2 && total === 21 && !hidden;
  return (
    <motion.span
      key={total}
      initial={{ scale: 0.8, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      className={`inline-flex min-h-6 items-center rounded-full px-2 font-num text-xs font-bold ${
        bust
          ? 'bg-chilli text-white'
          : blackjack
            ? 'bg-gold text-[#2A1704]'
            : 'bg-midnight/80 text-cream ring-1 ring-cream/20'
      }`}
    >
      {bust ? `${total} BUST` : blackjack ? 'BJ 21' : hidden ? `${total} +` : total}
    </motion.span>
  );
}
