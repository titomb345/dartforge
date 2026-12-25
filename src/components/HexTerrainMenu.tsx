import { useState } from 'react';
import { TERRAIN_NAMES, type HexTerrainType } from '../lib/hexTerrainPatterns';
import { cn } from '../lib/cn';
import { menuClass, menuItemClass, menuLineClass } from './MenuButton';
import { PopoverMenu } from './PopoverMenu';

/** What a hex can be set to, water first: most gaps are sea */
const CHOICES: HexTerrainType[] = [
  'water',
  'plains',
  'farmland',
  'woods',
  'hills',
  'mountains',
  'swamp',
  'desert',
  'wasteland',
];

/** "Set hex as": for a hex the game has not shown yet */
export function HexTerrainMenu({
  x,
  y,
  current,
  gapSize,
  fills,
  onPick,
  onClose,
}: {
  x: number;
  y: number;
  /** What it was set to by hand */
  current: HexTerrainType | null;
  /** Hexes in the gap around it; null when it is open (the map's edge) */
  gapSize: number | null;
  fills: Record<HexTerrainType, string>;
  /** Null: a gap again */
  onPick: (terrain: HexTerrainType | null, wholeGap: boolean) => void;
  onClose: () => void;
}) {
  const [whole, setWhole] = useState(false);
  const pick = (terrain: HexTerrainType | null) => {
    onPick(terrain, whole);
    onClose();
  };
  return (
    <PopoverMenu x={x} y={y} onClose={onClose} className={cn(menuClass, 'max-h-none')}>
      {gapSize !== null && gapSize > 1 ? (
        <div className="flex gap-1 px-2 pb-1">
          {[false, true].map((all) => (
            <button
              key={String(all)}
              onClick={() => setWhole(all)}
              aria-pressed={whole === all}
              className={cn(
                'px-1.5 py-0.5 rounded cursor-pointer',
                whole === all
                  ? 'bg-text-primary/10 text-text-heading'
                  : 'text-text-dim hover:text-text-label'
              )}
            >
              {all ? `Whole gap (${gapSize})` : 'This hex'}
            </button>
          ))}
        </div>
      ) : (
        <div className="px-2 pb-1 text-text-label">Set hex as</div>
      )}
      <div className="px-2 pb-1 text-[10px] text-text-dim">The game has not shown this hex yet</div>
      {CHOICES.map((terrain) => (
        <button key={terrain} onClick={() => pick(terrain)} className={menuItemClass}>
          <span
            className="w-3 h-2.5 shrink-0"
            style={{
              background: fills[terrain],
              clipPath: 'polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)',
            }}
          />
          <span className="flex-1">{TERRAIN_NAMES[terrain]}</span>
          {current === terrain && <span className="opacity-60">✓</span>}
        </button>
      ))}
      {current && (
        <>
          <div className={menuLineClass} />
          <button onClick={() => pick(null)} className={menuItemClass}>
            Back to a gap
          </button>
        </>
      )}
      <div className={menuLineClass} />
      <div className="px-2 text-[10px] text-text-dim">Shift+drag sets more of the same</div>
    </PopoverMenu>
  );
}
