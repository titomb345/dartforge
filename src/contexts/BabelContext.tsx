import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { NO_RUN, type BabelRun, type BabelRunState } from '../lib/babel';

export interface BabelValue {
  run: BabelRunState;
  /** When the next line is said; null while there is nobody to say it (offline) */
  nextAt: number | null;
}

const BabelContext = createContext<BabelValue>({ run: NO_RUN, nextAt: null });

export const BabelProvider = BabelContext.Provider;
export const useBabelContext = () => useContext(BabelContext);

/** Hands on how the run does, without the app rendering for every word heard */
export function BabelSource({
  run,
  nextAt,
  children,
}: {
  run: BabelRun;
  nextAt: number | null;
  children: ReactNode;
}) {
  const state = useSyncExternalStore(run.subscribe, run.get);
  const value = useMemo(() => ({ run: state, nextAt }), [state, nextAt]);
  return <BabelProvider value={value}>{children}</BabelProvider>;
}
