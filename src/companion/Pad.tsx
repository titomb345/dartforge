/** The walking pad */

import { cn } from '../lib/cn';
import type { MovementMode } from '../lib/movementMode';
import { buzz, send } from './typing';

/** What stands on a key, and what it sends */
const SIDE = [
  ['Up', 'u'],
  ['Back', 'back'],
  ['Down', 'd'],
  ['Out', 'out'],
  ['Survey', 'survey'],
] as const;
const COMPASS = [
  ['NW', 'nw'],
  ['N', 'n'],
  ['NE', 'ne'],
  ['W', 'w'],
  ['Look', 'look'],
  ['E', 'e'],
  ['SW', 'sw'],
  ['S', 's'],
  ['SE', 'se'],
] as const;

/** How it walks: tapped, the next way */
const MODES: Record<MovementMode, string> = {
  normal: 'Walk',
  leading: 'Lead',
  rowing: 'Row',
  sneaking: 'Sneak',
};

export function Pad({ low, mode }: { low: boolean; mode: MovementMode }) {
  const key = ([name, command]: readonly [string, string], soft: boolean, lit = false) => (
    <button
      key={name}
      data-cmd={command}
      onClick={() => {
        if (send(command)) buzz();
      }}
      className={cn(
        'ph-key',
        low ? 'h-9' : 'h-[46px]',
        soft ? 'ph-soft text-[12px]' : 'text-[13px]',
        lit && 'text-cyan'
      )}
    >
      {name}
    </button>
  );
  return (
    <div id="pad" className="ph-box shrink-0 p-2 flex gap-3.5">
      <div className="grid grid-cols-2 gap-1.5 flex-1">
        {SIDE.map((k) => key(k, true))}
        {key([MODES[mode], '/movemode'], true, mode !== 'normal')}
      </div>
      <div className="grid grid-cols-3 gap-1.5 flex-[1.35]">
        {COMPASS.map((k) => key(k, k[0] === 'Look'))}
      </div>
    </div>
  );
}
