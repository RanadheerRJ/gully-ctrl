import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export interface Profile {
  id: string;
  username: string;
  avatar: string;
  chips: number;
  created_at: string;
  last_seen: string;
}

interface AuthState {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  init: () => Promise<void>;
  setSession: (session: Session | null) => Promise<void>;
  refreshProfile: () => Promise<void>;
  applyChips: (chips: number) => void;
  logout: () => Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  ready: false,
  session: null,
  profile: null,

  init: async () => {
    if (!isSupabaseConfigured) {
      set({ ready: true });
      return;
    }
    const { data } = await supabase.auth.getSession();
    const session = data.session ?? null;
    set({ session });
    if (session) await get().refreshProfile();
    set({ ready: true });

    supabase.auth.onAuthStateChange((_event, next) => {
      set({ session: next });
      if (!next) set({ profile: null });
      else void get().refreshProfile();
    });
  },

  setSession: async (session) => {
    set({ session });
    if (session) await get().refreshProfile();
    else set({ profile: null });
  },

  refreshProfile: async () => {
    const session = get().session;
    if (!session) return;
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, avatar, chips, created_at, last_seen')
      .eq('id', session.user.id)
      .single();
    if (!error && data) set({ profile: data as Profile });
  },

  applyChips: (chips) => {
    const p = get().profile;
    if (p) set({ profile: { ...p, chips } });
  },

  logout: async () => {
    await supabase.auth.signOut();
    set({ session: null, profile: null });
  },
}));

export const isLoggedIn = () => !!useAuth.getState().session;
