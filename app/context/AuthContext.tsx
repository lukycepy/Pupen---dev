'use client';

import { OFFLINE_KEY } from '@/lib/offline-store';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { EmailOtpType, Session, User } from '@supabase/supabase-js';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { writeAccessTokenCookie } from '@/lib/auth-cookie';
import { PROFILE_COLUMNS, toProfile, type Profile } from '@/lib/rbac';

type AuthStatus = 'loading' | 'anonymous' | 'authenticated';

type AuthContextValue = {
  status: AuthStatus;
  user: User | null;
  profile: Profile | null;
  /** true, dokud se po přihlášení načítá profil. */
  profileLoading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<Profile | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const OTP_TYPES: EmailOtpType[] = ['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email'];

async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await getSupabase().from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle();
  if (error || !data) return null;
  return toProfile(data as Record<string, unknown>);
}

/**
 * Stav přihlášení v prohlížeči. Zrcadlí access token do cookie `pupen-at` (pro serverové stránky)
 * a zpracuje `token_hash` z e-mailových odkazů, pokud šablona Supabase místo PKCE kódu posílá token.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const currentUserId = useRef<string | null>(null);

  const loadProfile = useCallback(async (userId: string) => {
    setProfileLoading(true);
    try {
      const next = await fetchProfile(userId);
      if (currentUserId.current === userId) setProfile(next);
      return next;
    } finally {
      if (currentUserId.current === userId) setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setStatus('anonymous');
      return;
    }
    const supabase = getSupabase();

    const applySession = (session: Session | null) => {
      writeAccessTokenCookie(session);
      const nextUser = session?.user ?? null;
      const changed = currentUserId.current !== (nextUser?.id ?? null);
      currentUserId.current = nextUser?.id ?? null;
      setUser(nextUser);
      setStatus(nextUser ? 'authenticated' : 'anonymous');
      if (!nextUser) {
        setProfile(null);
        setProfileLoading(false);
      } else if (changed) {
        // Mimo callback onAuthStateChange: supabase-js nedoporučuje v něm volat další dotazy (deadlock).
        setTimeout(() => void loadProfile(nextUser.id), 0);
      }
    };

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => applySession(session));

    // Odkazy z e-mailu se `token_hash` (alternativa k PKCE kódu, kterou vyřídí supabase-js sám).
    const params = new URLSearchParams(window.location.search);
    const tokenHash = params.get('token_hash');
    const type = params.get('type') as EmailOtpType | null;
    if (tokenHash && type && OTP_TYPES.includes(type)) {
      void supabase.auth.verifyOtp({ token_hash: tokenHash, type }).finally(() => {
        const url = new URL(window.location.href);
        url.searchParams.delete('token_hash');
        url.searchParams.delete('type');
        window.history.replaceState(window.history.state, '', url.toString());
      });
    }

    return () => subscription.subscription.unsubscribe();
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    try {
      // Uložené vstupenky a průkaz na sdíleném zařízení nezůstávají (DEV-008).
      localStorage.removeItem(OFFLINE_KEY);
      await getSupabase().auth.signOut();
    } finally {
      writeAccessTokenCookie(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!currentUserId.current) return null;
    return loadProfile(currentUserId.current);
  }, [loadProfile]);

  const value = useMemo(
    () => ({ status, user, profile, profileLoading, signOut, refreshProfile }),
    [status, user, profile, profileLoading, signOut, refreshProfile],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
