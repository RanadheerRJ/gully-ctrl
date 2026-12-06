import { AVATARS, isPresetAvatar } from '../lib/avatars';

export function Avatar({
  avatar,
  size = 44,
  ring = true,
  className = '',
  label,
}: {
  avatar: string | null | undefined;
  size?: number;
  ring?: boolean;
  className?: string;
  label?: string;
}) {
  const preset = isPresetAvatar(avatar);
  const glyph = preset ? avatar : '🎲';
  return (
    <div
      aria-label={label ?? 'Avatar'}
      role="img"
      className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-night-2 to-midnight ${
        ring ? 'ring-2 ring-gold/50' : ''
      } ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.52) }}
    >
      <span className="translate-y-[1px] leading-none">{glyph}</span>
    </div>
  );
}

export function AvatarPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="grid grid-cols-6 gap-2">
      {AVATARS.map((a) => (
        <button
          key={a}
          type="button"
          onClick={() => onChange(a)}
          aria-label={`Choose avatar ${a}`}
          aria-pressed={value === a}
          className={`flex aspect-square items-center justify-center rounded-xl border text-2xl transition ${
            value === a
              ? 'border-gold bg-gold/15 shadow-glow-gold'
              : 'border-cream/10 bg-night-2 hover:border-gold/40'
          }`}
        >
          {a}
        </button>
      ))}
    </div>
  );
}
