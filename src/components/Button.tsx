import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { playUi } from '../lib/sound';

/**
 * Wraps a click handler so every press makes a sound, without every screen
 * having to remember to ask for one. Runs before the handler so the feedback is
 * instant even when the handler awaits the network.
 */
function withClickSound<T extends HTMLButtonElement | HTMLAnchorElement>(
  props: { onClick?: React.MouseEventHandler<T> },
  cue: 'tap' | 'select' = 'tap',
): React.MouseEventHandler<T> {
  const handler = props.onClick;
  return (e: React.MouseEvent<T>) => {
    if (!(e.currentTarget as HTMLButtonElement).disabled) playUi(cue);
    handler?.(e);
  };
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'table';
type Size = 'sm' | 'md' | 'lg';

const base =
  'relative inline-flex select-none items-center justify-center gap-2 font-body font-semibold ' +
  'transition-[transform,filter,box-shadow] duration-150 active:scale-[0.97] ' +
  'disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100';

const variants: Record<Variant, string> = {
  primary:
    'bg-gradient-to-b from-[#FFD772] via-gold to-marigold text-[#2A1704] border-2 border-[#FFE7A8]/70 ' +
    'shadow-[0_6px_0_#8A4B06,0_10px_28px_rgba(245,179,53,0.35)] active:shadow-[0_2px_0_#8A4B06]',
  secondary:
    'bg-night-2 text-cream border-2 border-gold/45 shadow-[0_4px_0_rgba(0,0,0,0.45)] active:shadow-none',
  ghost: 'bg-transparent text-dusty hover:text-cream hover:bg-cream/5 border-2 border-transparent',
  danger:
    'bg-gradient-to-b from-[#FF6B75] to-chilli text-white border-2 border-[#FF9AA1]/50 ' +
    'shadow-[0_6px_0_#7A121A,0_10px_24px_rgba(230,57,70,0.3)] active:shadow-[0_2px_0_#7A121A]',
  success:
    'bg-gradient-to-b from-[#5BE3C4] to-mint text-[#04302A] border-2 border-[#A9F6E6]/60 ' +
    'shadow-[0_6px_0_#0B5D4D,0_10px_24px_rgba(46,196,160,0.3)] active:shadow-[0_2px_0_#0B5D4D]',
  table:
    'bg-white/10 text-cream border-2 border-white/25 backdrop-blur-sm hover:bg-white/16 ' +
    'shadow-[0_4px_0_rgba(0,0,0,0.35)] active:shadow-none',
};

const sizes: Record<Size, string> = {
  sm: 'min-h-10 px-3.5 text-sm rounded-xl',
  md: 'min-h-12 px-5 text-base rounded-2xl',
  lg: 'min-h-14 px-7 text-lg rounded-[20px]',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  full?: boolean;
  icon?: ReactNode;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', full, icon, loading, className = '', children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      {...rest}
      onClick={withClickSound(rest)}
      type={rest.type ?? 'button'}
      className={`${base} ${variants[variant]} ${sizes[size]} ${full ? 'w-full' : ''} ${className}`}
    >
      {loading ? (
        <span
          aria-hidden
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : (
        icon
      )}
      <span className="relative">{children}</span>
    </button>
  );
});

/** Pressable icon button with an accessible label — used for nav/actions. */
export function IconButton({
  label,
  children,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return (
    <button
      {...rest}
      type="button"
      onClick={withClickSound(rest, 'select')}
      aria-label={label}
      className={`inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-gold/30 bg-night-2/80 text-cream active:scale-95 ${className}`}
    >
      {children}
    </button>
  );
}

/** A chunky button with a springy entrance — used for hero CTAs. */
export function MotionButton(props: ButtonProps & { delay?: number }) {
  const { delay = 0, ...rest } = props;
  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 20, delay }}
      className={rest.full ? 'w-full' : undefined}
    >
      <Button {...rest} />
    </motion.div>
  );
}
