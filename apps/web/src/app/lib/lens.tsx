import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

/**
 * The workspace "lens": the same parts and costs, ordered for the team
 * looking at them. Engineering leads with material, process and DFM flags;
 * Purchasing leads with target cost, quote spread and suppliers.
 * Purely presentational — both lenses see the same data.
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
