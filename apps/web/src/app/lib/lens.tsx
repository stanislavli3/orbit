import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

/**
 * The workspace "lens": which team you're working as. It picks the sidebar
 * toolset (Engineering: parts lists to complete and approve; Purchasing:
 * inbox, supplier research, RFQs), where a parts list opens, and column order.
 * Both lenses read the same data; nothing is hidden by permission.
 */
export type Lens = 'engineering' | 'purchasing';

const STORAGE_KEY = 'orbit.lens';

const LensContext = createContext<{ lens: Lens; setLens: (l: Lens) => void } | null>(null);

export function LensProvider({ children }: { children: ReactNode }) {
  const [lens, setLensState] = useState<Lens>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null;
    return saved === 'purchasing' ? 'purchasing' : 'engineering';
  });

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, lens);
  }, [lens]);

  const setLens = useCallback((l: Lens) => setLensState(l), []);
  return <LensContext.Provider value={{ lens, setLens }}>{children}</LensContext.Provider>;
}

export function useLens() {
  const ctx = useContext(LensContext);
  if (!ctx) throw new Error('useLens must be used inside <LensProvider>');
  return ctx;
}

export const LENS_LABEL: Record<Lens, string> = {
  engineering: 'Engineering',
  purchasing: 'Purchasing',
};
