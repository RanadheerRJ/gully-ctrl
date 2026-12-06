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

const OFFLINE_MESSAGE = 'No connection — check your signal and try again.';

function offlineError(): FnError {
  // A rejected fetch means the request never got an answer. Say something the
  // player can act on instead of leaking the library's internal wording.
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return {
    code: 'network',
    message: offline ? OFFLINE_MESSAGE : 'Could not reach the casino — try again.',
  };
}

export async function invokeFn<T>(
  name: string,
  body: Record<string, unknown>,
): Promise<{ data: T | null; error: FnError | null }> {
  let res: Awaited<ReturnType<typeof supabase.functions.invoke>>;
  try {
    res = await supabase.functions.invoke(name, { body });
  } catch {
    // functions.invoke normally reports failures in `error`, but a rejected
    // fetch (offline, flaky mobile network, an unhandled crash in the function)
    // can escape as a thrown FunctionsFetchError. Never let that surface as a
    // dead-end "Failed to send a request to the Edge Function".
    return { data: null, error: offlineError() };
  }

  const { data, error } = res;
  if (error) {
    // functions.invoke wraps non-2xx responses; try to read the JSON body.
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.clone === 'function') {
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
        /* not JSON — fall through to a readable message */
      }
    }
    const status = error.name === 'FunctionsHttpError' ? (ctx?.status ?? 0) : 0;
    return {
      data: null,
      error: {
        code: status ? 'server' : 'network',
        message: status
          ? `The casino is having a moment (error ${status}). Give it another go.`
          : OFFLINE_MESSAGE,
      },
    };
  }
  return { data: (data as T) ?? null, error: null };
}
