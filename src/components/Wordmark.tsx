import { Chip } from './ChipStack';

/** The Gully Ctrl logo lockup (SVG chip + gradient wordmark). */
export function Wordmark({
  size = 'md',
  showChip = true,
}: {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showChip?: boolean;
}) {
  const scale = { sm: 'text-lg', md: 'text-2xl', lg: 'text-4xl', xl: 'text-5xl' }[size];
  const chipSize = { sm: 22, md: 30, lg: 44, xl: 56 }[size];
  return (
    <div className="flex items-center justify-center gap-2">
      {showChip && (
        <span className="relative">
          <Chip denom={5000} size={chipSize} />
        </span>
      )}
      <span className={`font-display leading-none text-gold-gradient ${scale}`}>GULLY CTRL</span>
    </div>
  );
}

export function Tagline() {
  return (
    <p className="text-center text-[11px] uppercase tracking-[0.3em] text-dusty">
      gully swag · casino class
    </p>
  );
}
