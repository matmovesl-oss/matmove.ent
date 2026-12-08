import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type CustomerAppearanceMode = 'light' | 'dark' | 'system';
type CustomerAppearanceContextValue = {
  mode: CustomerAppearanceMode;
  resolvedMode: 'light' | 'dark';
  setMode: (mode: CustomerAppearanceMode) => void;
};

const STORAGE_KEY = 'matmove:appearance:v1';
const CustomerAppearanceContext = createContext<CustomerAppearanceContextValue | null>(null);

function readSavedMode(): CustomerAppearanceMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function CustomerAppearanceProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<CustomerAppearanceMode>(readSavedMode);
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  const resolvedMode = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.matmoveTheme = resolvedMode;
    root.dataset.matmoveAppearance = mode;
    root.style.colorScheme = resolvedMode;
    try {
      window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Appearance remains available for this session when storage is blocked.
    }
  }, [mode, resolvedMode]);

  const value = useMemo(() => ({ mode, resolvedMode, setMode }), [mode, resolvedMode]);
  return <CustomerAppearanceContext.Provider value={value}>{children}</CustomerAppearanceContext.Provider>;
}

export function useCustomerAppearance() {
  const value = useContext(CustomerAppearanceContext);
  if (!value) throw new Error('useCustomerAppearance must be used inside CustomerAppearanceProvider.');
  return value;
}
