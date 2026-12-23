import { formatCountdown } from '../lib/panelUtils';
import { useSecondTick } from '../hooks/useSecondTick';

/** Time left until `at` as M:SS, counting down by itself */
export function Countdown({ at }: { at: number }) {
  useSecondTick();
  return <>{formatCountdown(at - Date.now())}</>;
}
