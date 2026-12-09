import { createContext, useContext, useEffect, type ReactNode } from 'react';

export type CustomerAppearanceMode = 'light';
type CustomerAppearanceContextValue = {
  mode: 'light';
  resolvedMode: 'light';
  setMode: (mode: 'light') => void;
};

const CustomerAppearanceContext = createContext<CustomerAppearanceContextValue>({
  mode: 'light',
  resolvedMode: 'light',
  setMode: () => {},
});

/**
 * MatMove now uses one consistent light appearance. Clear any older saved
 * dark/system preference so it cannot re-enable a retired theme on this device.
 */
export function CustomerAppearanceProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.matmoveTheme = 'light';
    root.dataset.matmoveAppearance = 'light';
    root.style.colorScheme = 'light';
    try {
      window.localStorage.removeItem('matmove:appearance:v1');
    } catch {
      // The light appearance remains active even when storage is unavailable.
    }
  }, []);

  return (
    <CustomerAppearanceContext.Provider value={{ mode: 'light', resolvedMode: 'light', setMode: () => {} }}>
      {children}
    </CustomerAppearanceContext.Provider>
  );
}

export function useCustomerAppearance() {
  return useContext(CustomerAppearanceContext);
}
