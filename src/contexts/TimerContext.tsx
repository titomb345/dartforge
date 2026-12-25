import { createContext, useContext } from 'react';
import type { ItemStore } from '../lib/automationItems';
import type { Timer } from '../types/timer';

export type TimerState = ItemStore<Timer>;

const TimerContext = createContext<TimerState | null>(null);

export const TimerProvider = TimerContext.Provider;

export function useTimerContext(): TimerState {
  const ctx = useContext(TimerContext);
  if (!ctx) throw new Error('useTimerContext must be used within a TimerProvider');
  return ctx;
}
