import { createContext, useContext } from 'react';
import type { Person, SocialBook } from '../lib/social';

export interface SocialState {
  book: SocialBook;
  /** Set what the player says of somebody; `undefined` goes back to what is worked out */
  change: (name: string, patch: Partial<Omit<Person, 'name'>>) => void;
  forget: (name: string) => void;
}

const SocialContext = createContext<SocialState | null>(null);

export const SocialProvider = SocialContext.Provider;

export function useSocialContext(): SocialState {
  const ctx = useContext(SocialContext);
  if (!ctx) throw new Error('useSocialContext must be used within a SocialProvider');
  return ctx;
}
