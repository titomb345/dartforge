import { createContext, useContext } from 'react';
import type { Bank } from '../lib/bank';

const BankContext = createContext<readonly Bank[] | null>(null);

export const BankProvider = BankContext.Provider;

export function useBanks(): readonly Bank[] {
  const banks = useContext(BankContext);
  if (!banks) throw new Error('useBanks must be used within a BankProvider');
  return banks;
}
