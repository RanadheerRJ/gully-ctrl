import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { parseCard, type Suit } from '../../components/PlayingCard';

/**
 * A CSS-3D dealer figure. No model files, no WebGL: a handful of transformed
 * planes in a perspective container, which keeps the bundle tiny, works offline
 * and degrades to a static portrait when the user prefers reduced motion.
 *
 * The figure reacts to table state:
 *   idle      – breathing, blinking, hands on the baize
 *   dealing   – right arm sweeps toward the shoe
 *   drawing   – leans in, arm reaches for a card
 *   reveal    – straightens up and opens the hole card
 *   bust      – slumps and puts a hand to their head
 */

export type DealerMood = 'idle' | 'dealing' | 'drawing' | 'reveal' | 'bust' | 'win';

const SUIT_GLYPH: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SKIN = '#5B3A21';
const SKIN_SHADOW = '#45291A';
const JACKET = '#1A1529';
const JACKET_HI = '#2A2340';
const SHIRT = '#F7F1E3';
const GOLD = '#F5B335';

export function Dealer({ mood, card }: { mood: DealerMood; card?: string }) {
  const reduced = useReducedMotion();
  const [blink, setBlink] = useState(false);

  // A dealer who never blinks looks like a prop; one who blinks at random looks
  // alive. Cheap, and it does more for the illusion than any extra polygon.
  useEffect(() => {
    if (reduced) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = () => {
      if (!alive) return;
      setBlink(true);
      setTimeout(() => alive && setBlink(false), 140);
      timer = setTimeout(loop, 2600 + Math.random() * 3200);
    };
    timer = setTimeout(loop, 1800);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [reduced]);

  const lean = mood === 'drawing' ? -8 : mood === 'bust' ? 6 : mood === 'reveal' ? -3 : 0;
  const armSwing =
    mood === 'dealing'
      ? { rotate: -38, y: -6 }
      : mood === 'drawing'
        ? { rotate: -26, y: -2 }
        : { rotate: 0, y: 0 };

  return (
    <div
      className="relative select-none"
      style={{ width: 132, height: 150, perspective: '520px' }}
      aria-label={`Dealer, ${mood}`}
      role="img"
    >
      <motion.div
        className="absolute inset-0"
        style={{ transformStyle: 'preserve-3d' }}
        animate={
          reduced
            ? { rotateX: 0, rotateY: 0 }
            : {
                rotateX: lean,
                rotateY: [0, 2.5, 0, -2.5, 0],
                y: mood === 'drawing' ? 3 : [0, -1.5, 0],
              }
        }
        transition={{
          rotateY: { duration: 9, repeat: Infinity, ease: 'easeInOut' },
          y: { duration: 4.2, repeat: Infinity, ease: 'easeInOut' },
          rotateX: { type: 'spring', stiffness: 120, damping: 14 },
        }}
      >
        {/* ── back of the head / hair volume, pushed behind the face */}
        <div
          className="absolute left-1/2 top-[6px] h-[52px] w-[46px] -translate-x-1/2 rounded-[50%]"
          style={{ background: '#120F1C', transform: 'translateZ(-14px)' }}
        />

        {/* ── torso */}
        <div
          className="absolute bottom-0 left-1/2 h-[86px] w-[104px] -translate-x-1/2 rounded-t-[28px]"
          style={{
            background: `linear-gradient(160deg, ${JACKET_HI}, ${JACKET})`,
            transform: 'translateZ(-6px)',
            boxShadow: 'inset 0 8px 18px rgba(0,0,0,.5)',
          }}
        >
          {/* lapels + shirt */}
          <div className="absolute inset-x-0 top-0 flex justify-center">
            <div
              className="h-[46px] w-[26px]"
              style={{ background: SHIRT, clipPath: 'polygon(50% 0, 100% 100%, 0 100%)' }}
            />
          </div>
          <div
            className="absolute left-[22px] top-[2px] h-[40px] w-[24px]"
            style={{ background: JACKET_HI, clipPath: 'polygon(0 0, 100% 6%, 30% 100%)' }}
          />
          <div
            className="absolute right-[22px] top-[2px] h-[40px] w-[24px]"
            style={{ background: JACKET_HI, clipPath: 'polygon(100% 0, 0 6%, 70% 100%)' }}
          />
          {/* bow tie — it is a casino, after all */}
          <div className="absolute left-1/2 top-[34px] flex -translate-x-1/2 items-center gap-[2px]">
            <span
              className="block h-[7px] w-[9px]"
              style={{ background: GOLD, clipPath: 'polygon(0 0, 100% 50%, 0 100%)' }}
            />
            <span
              className="block h-[5px] w-[5px] rounded-full"
              style={{ background: '#FFD772' }}
            />
            <span
              className="block h-[7px] w-[9px]"
              style={{ background: GOLD, clipPath: 'polygon(100% 0, 0 50%, 100% 100%)' }}
            />
          </div>
        </div>

        {/* ── neck */}
        <div
          className="absolute left-1/2 top-[52px] h-[12px] w-[18px] -translate-x-1/2 rounded-b"
          style={{ background: SKIN_SHADOW, transform: 'translateZ(-2px)' }}
        />

        {/* ── head */}
        <div
          className="absolute left-1/2 top-[8px] h-[50px] w-[40px] -translate-x-1/2 rounded-[46%_46%_44%_44%]"
          style={{
            background: `radial-gradient(circle at 34% 30%, #7A5030, ${SKIN} 58%, ${SKIN_SHADOW})`,
            transform: 'translateZ(4px)',
            boxShadow: '0 6px 14px rgba(0,0,0,.45)',
          }}
        >
          {/* eyes */}
          <div
            className="absolute left-[9px] top-[19px] h-[4px] w-[6px] rounded-full bg-[#120F1C]"
            style={{ opacity: blink ? 0.15 : 1 }}
          />
          <div
            className="absolute right-[9px] top-[19px] h-[4px] w-[6px] rounded-full bg-[#120F1C]"
            style={{ opacity: blink ? 0.15 : 1 }}
          />
          {/* brows — barely-there, but they read as "watching the table" */}
          <div className="absolute left-[8px] top-[15px] h-[2px] w-[8px] rounded-full bg-[#2A1A10] opacity-70" />
          <div className="absolute right-[8px] top-[15px] h-[2px] w-[8px] rounded-full bg-[#2A1A10] opacity-70" />
          {/* moustache */}
          <div className="absolute left-1/2 top-[31px] h-[3px] w-[16px] -translate-x-1/2 rounded-full bg-[#2A1A10]" />
        </div>

        {/* ── arms, hinged at the shoulder */}
        <motion.div
          className="absolute left-[6px] top-[74px] h-[52px] w-[13px] origin-top rounded-full"
          style={{
            background: `linear-gradient(${JACKET_HI}, ${JACKET})`,
            transform: 'translateZ(2px)',
          }}
          animate={reduced ? {} : armSwing}
          transition={{ type: 'spring', stiffness: 140, damping: 16 }}
        >
          {/* hand */}
          <div
            className="absolute -bottom-[3px] left-1/2 h-[11px] w-[11px] -translate-x-1/2 rounded-full"
            style={{ background: SKIN }}
          />
        </motion.div>

        <motion.div
          className="absolute right-[6px] top-[74px] h-[52px] w-[13px] origin-top rounded-full"
          style={{
            background: `linear-gradient(${JACKET_HI}, ${JACKET})`,
            transform: 'translateZ(2px)',
          }}
          animate={
            reduced
              ? {}
              : mood === 'dealing'
                ? { rotate: 24, y: -4 }
                : mood === 'drawing'
                  ? { rotate: 16, y: -1 }
                  : { rotate: 0, y: 0 }
          }
          transition={{ type: 'spring', stiffness: 140, damping: 16 }}
        >
          <div
            className="absolute -bottom-[3px] left-1/2 h-[11px] w-[11px] -translate-x-1/2 rounded-full"
            style={{ background: SKIN }}
          />
        </motion.div>
      </motion.div>

      {/* ── the card the dealer is holding right now */}
      {card && mood !== 'idle' && <HeldCard card={card} revealing={mood === 'reveal'} />}

      {/* soft floor shadow so the figure sits on the felt */}
      <div
        className="pointer-events-none absolute -bottom-1 left-1/2 h-3 w-[92px] -translate-x-1/2 rounded-[50%]"
        style={{ background: 'radial-gradient(closest-side, rgba(0,0,0,.55), transparent)' }}
      />
    </div>
  );
}

/** The card between the dealer's fingers, tilted in 3D and flipping on reveal. */
function HeldCard({ card, revealing }: { card: string; revealing: boolean }) {
  const face = parseCard(card);
  return (
    <motion.div
      key={card}
      initial={{ opacity: 0, y: -14, rotate: -16, scale: 0.85 }}
      animate={{ opacity: 1, y: 0, rotate: -8, scale: 1 }}
      transition={{ type: 'spring', stiffness: 220, damping: 18 }}
      className="absolute right-[2px] top-[64px] h-[42px] w-[30px]"
      style={{ perspective: '300px' }}
    >
      <motion.div
        className="relative h-full w-full rounded-[4px] border border-white/40 shadow-[0_4px_10px_rgba(0,0,0,.5)]"
        style={{ transformStyle: 'preserve-3d' }}
        animate={{ rotateY: revealing ? 0 : 180 }}
        transition={{ duration: 0.45, ease: 'easeInOut' }}
      >
        {/* back */}
        <div
          className="absolute inset-0 rounded-[4px] border border-gold/50"
          style={{
            backfaceVisibility: 'hidden',
            transform: 'rotateY(180deg)',
            background: 'linear-gradient(135deg,#1E1A2E,#0B4D3A)',
          }}
        />
        {/* face */}
        <div
          className="absolute inset-0 flex flex-col items-center justify-center rounded-[4px] bg-[#FFFDF6]"
          style={{ backfaceVisibility: 'hidden' }}
        >
          <span className="text-[11px] font-bold leading-none text-[#1B1B1B]">{face.rank}</span>
          <span
            className="text-[12px] leading-none"
            style={{ color: face.red ? '#C8102E' : '#171717' }}
          >
            {SUIT_GLYPH[face.suit]}
          </span>
        </div>
      </motion.div>
    </motion.div>
  );
}
