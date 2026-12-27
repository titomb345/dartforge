import { useState, useCallback } from 'react';
import type { NeedLevel } from '../lib/needsPatterns';
import { keepIfEqual } from '../lib/keepIfEqual';

export function useNeeds() {
  const [hunger, setHunger] = useState<NeedLevel | null>(null);
  const [thirst, setThirst] = useState<NeedLevel | null>(null);

  const updateHunger = useCallback((level: NeedLevel) => {
    setHunger(keepIfEqual(level));
  }, []);

  const updateThirst = useCallback((level: NeedLevel) => {
    setThirst(keepIfEqual(level));
  }, []);

  const clearNeeds = useCallback(() => {
    setHunger(null);
    setThirst(null);
  }, []);

  return { hunger, thirst, updateHunger, updateThirst, clearNeeds };
}
