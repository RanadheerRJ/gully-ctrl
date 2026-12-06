/** Preset illustration avatars (emoji glyphs, rendered on a gold-ringed disc). */
export const AVATARS = [
  '🦁',
  '🐯',
  '🐘',
  '🦚',
  '🐒',
  '🐍',
  '🦜',
  '🐂',
  '🐈',
  '🦊',
  '🐸',
  '🐼',
  '🧞',
  '🕺',
  '💃',
  '🥷',
  '👑',
  '🎩',
  '🧿',
  '🪔',
  '🥁',
  '🚂',
  '🎬',
  '🀄',
] as const;

export type AvatarGlyph = (typeof AVATARS)[number];

export function isPresetAvatar(v: string | null | undefined): boolean {
  return !!v && (AVATARS as readonly string[]).includes(v);
}
