// ══════════════════════════════════════════════════════════════════════════════
//  Shared helpers for all Gully Ctrl Edge Functions
// ══════════════════════════════════════════════════════════════════════════════
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.58.0';

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export function fail(code: string, message: string, status = 400, retryAfter?: number): Response {
  return json({ code, message, ...(retryAfter ? { retryAfter } : {}) }, status);
}

export function preflight(req: Request): Response | null {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('method_not_allowed', 'Use POST.', 405);
  return null;
}

/** Service-role client. Bypasses RLS — only ever use it server-side. */
export function admin(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')!;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { 'x-application-name': 'gully-ctrl-fn' } },
  });
}

/** Client scoped to the caller's JWT so RLS applies. */
export function asCaller(req: Request): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const auth = req.headers.get('Authorization') ?? '';
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: auth } },
  });
}

export async function requireUser(
  req: Request,
): Promise<{ userId: string; token: string } | null> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: Deno.env.get('SUPABASE_ANON_KEY')!,
    },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: string };
  if (!user.id) return null;
  return { userId: user.id, token };
}

export async function readJson<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for') ?? '';
  return (fwd.split(',')[0] ?? '').trim() || req.headers.get('cf-connecting-ip') || 'unknown';
}

// ── username + PIN rules (mirrored in src/lib/validation.ts) ────────────────
export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
export const PIN_RE = /^[0-9]{4}$/;

export function normalizeUsername(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return USERNAME_RE.test(name) ? name : null;
}

export function normalizePin(value: unknown): string | null {
  if (typeof value === 'string') return PIN_RE.test(value) ? value : null;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 9999) {
    return value.toString().padStart(4, '0');
  }
  return null;
}

export const fakeEmail = (username: string) => `${username.toLowerCase()}@gullyctrl.local`;

/**
 * Derive the real Supabase password from the 4-digit PIN.
 * A 4-digit PIN has only 10k possibilities, so the password is
 * HMAC-SHA256(PIN_SECRET, `${username}:${pin}`) — unguessable without the
 * server-only secret, and never stored anywhere.
 */
export async function derivePassword(username: string, pin: string): Promise<string> {
  const secret = Deno.env.get('PIN_SECRET');
  if (!secret || secret.length < 16) {
    throw new Error('PIN_SECRET is not configured (needs >= 16 chars)');
  }
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${username.toLowerCase()}:${pin}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `gc_${hex}`;
}

/** Simple in-memory sliding-window limiter (per instance; DB limits are the backstop). */
const buckets = new Map<string, number[]>();
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    buckets.set(key, arr);
    return false;
  }
  arr.push(now);
  buckets.set(key, arr);
  if (buckets.size > 5000) buckets.clear();
  return true;
}

export const LOCK_MINUTES = 15;
export const MAX_FAILS = 5;
