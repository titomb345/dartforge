import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { PEACE, type BodyFight, type BodyFightState } from '../lib/bodyFight';

const BodyFightContext = createContext<BodyFightState>(PEACE);

export const BodyFightProvider = BodyFightContext.Provider;
export const useBodyFightContext = () => useContext(BodyFightContext);

/** Hands on what the fight does, without the app rendering for every hit */
export function BodyFightSource({ fight, children }: { fight: BodyFight; children: ReactNode }) {
  const state = useSyncExternalStore(fight.subscribe, fight.get);
  return <BodyFightProvider value={state}>{children}</BodyFightProvider>;
}
