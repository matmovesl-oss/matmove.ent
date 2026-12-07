import { supabase } from '@/lib/supabase';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type AppearanceMode = 'light' | 'dark' | 'system';

type AppearanceContextValue = {
  mode: AppearanceMode;
  setMode: (mode: AppearanceMode) => void;
  resolvedMode: 'light' | 'dark';
};

const STORAGE_KEY = 'matmove:appearance:v1';
const AppearanceContext = createContext<AppearanceContextValue | null>(null);

function readSavedMode(): AppearanceMode {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
  } catch {
    return 'system';
  }
}

function resolveMode(mode: AppearanceMode): 'light' | 'dark' {
  if (mode !== 'system') return mode;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [mode, updateMode] = useState<AppearanceMode>(readSavedMode);
  const [resolvedMode, setResolvedMode] = useState<'light' | 'dark'>(() => resolveMode(readSavedMode()));

  const setMode = useCallback((next: AppearanceMode) => {
    updateMode(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The selected appearance still applies for this session when storage is unavailable.
    }
    void supabase.auth.getSession().then(async ({data,error}) => {
      if (error || !data.session) return;
      const saved = data.session.user.user_metadata?.matmove_appearance;
      if (saved === 'light' || saved === 'dark' || saved === 'system') {
        updateMode(saved);
        try { window.localStorage.setItem(STORAGE_KEY, saved); } catch { /* Account preference still applies in memory. */ }
      }
    }).catch(() => { /* Keep the locally saved appearance if account sync is unavailable. */ });
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      const saved = session?.user.user_metadata?.matmove_appearance;
      if (saved === 'light' || saved === 'dark' || saved === 'system') {
        updateMode(saved);
        try { window.localStorage.setItem(STORAGE_KEY, saved); } catch { /* Keep the session preference in memory. */ }
      }
    });
    return () => authListener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const apply = () => {
      const resolved = resolveMode(mode);
      setResolvedMode(resolved);
      document.documentElement.dataset.matmoveTheme = resolved;
      document.documentElement.dataset.matmoveAppearance = mode;
      document.documentElement.style.colorScheme = resolved;
    };

    apply();
    if (mode !== 'system') return;

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    if (media.addEventListener) {
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
    media.addListener(apply);
    return () => media.removeListener(apply);
  }, [mode]);

  const value = useMemo(() => ({ mode, setMode, resolvedMode }), [mode, setMode, resolvedMode]);
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) throw new Error('useAppearance must be used inside AppearanceProvider.');
  return context;
}
