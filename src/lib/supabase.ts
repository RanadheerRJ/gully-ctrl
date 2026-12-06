import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * True when the build has Supabase credentials. The UI still renders (with a
 * friendly configuration notice) so the app never crashes on a fresh clone.
 */
export const isSupabaseConfigured = Boolean(url && anonKey);

export const supabase: SupabaseClient = createClient(
  url ?? 'http://localhost:54321',
  anonKey ?? 'public-anon-key-placeholder',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: 'gc.auth',
      flowType: 'pkce',
    },
    realtime: { params: { eventsPerSecond: 8 } },
    global: { headers: { 'x-application-name': 'gully-ctrl' } },
  },
);

/** Invoke an Edge Function and unwrap errors into a typed shape. */
export interface FnError {
  code: string;
  message: string;
  retryAfter?: number;
}

export async function invokeFn<T>(
  name: string,
  body: Record<string, unknown>,
): Promise<{ data: T | null; error: FnError | null }> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    // functions.invoke wraps non-2xx responses; try to read the JSON body.
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const payload = (await ctx.clone().json()) as Partial<FnError>;
        return {
          data: null,
          error: {
            code: payload.code ?? 'unknown',
            message: payload.message ?? error.message,
            retryAfter: payload.retryAfter,
          },
        };
      } catch {
        /* fall through */
      }
    }
    return { data: null, error: { code: 'network', message: error.message } };
  }
  return { data: (data as T) ?? null, error: null };
}
