import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { formatCOP } from '../utils/format';

const STORAGE_KEY = 'finanzas_privacy_hidden';
const MASK = '••••';

interface PrivacyContextValue {
  hidden: boolean;
  togglePrivacy: () => void;
  maskCOP: (valor: number) => string;
}

const PrivacyContext = createContext<PrivacyContextValue | null>(null);

function readStored(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState<boolean>(readStored);

  const togglePrivacy = useCallback(() => {
    setHidden(prev => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* noop */
      }
      return next;
    });
  }, []);

  const value = useMemo<PrivacyContextValue>(
    () => ({
      hidden,
      togglePrivacy,
      maskCOP: (valor: number) => (hidden ? MASK : formatCOP(Math.trunc(Number(valor) || 0))),
    }),
    [hidden, togglePrivacy],
  );

  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
}

export function usePrivacy(): PrivacyContextValue {
  const ctx = useContext(PrivacyContext);
  if (!ctx) {
    // Fallback seguro fuera del provider: nunca oculta.
    return {
      hidden: false,
      togglePrivacy: () => {},
      maskCOP: (valor: number) => formatCOP(Math.trunc(Number(valor) || 0)),
    };
  }
  return ctx;
}
