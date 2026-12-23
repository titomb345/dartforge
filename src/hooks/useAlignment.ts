import { useState, useCallback } from 'react';
import type { AlignmentMatch, AlignmentLevel } from '../lib/alignmentPatterns';
import { keepIfEqual } from '../lib/keepIfEqual';

export function useAlignment() {
  const [alignment, setAlignment] = useState<AlignmentLevel | null>(null);

  const updateAlignment = useCallback((match: AlignmentMatch) => {
    setAlignment(keepIfEqual(match.level));
  }, []);

  const clearAlignment = useCallback(() => {
    setAlignment(null);
  }, []);

  return { alignment, updateAlignment, clearAlignment };
}
