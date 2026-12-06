export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
export const PIN_RE = /^[0-9]{4}$/;

export function usernameError(value: string): string | null {
  if (value.length === 0) return 'Pick a username.';
  if (value.length < 3) return 'At least 3 characters.';
  if (value.length > 16) return 'At most 16 characters.';
  if (!/^[A-Za-z0-9_]+$/.test(value)) return 'Letters, numbers and _ only.';
  return null;
}

export function pinError(value: string): string | null {
  if (value.length !== 4) return 'PIN must be 4 digits.';
  if (!/^[0-9]{4}$/.test(value)) return 'Digits only.';
  if (/^(\d)\1{3}$/.test(value)) return 'Not 1111 / 2222 — too easy to guess.';
  if (value === '1234' || value === '4321') return 'Pick something less obvious.';
  return null;
}
