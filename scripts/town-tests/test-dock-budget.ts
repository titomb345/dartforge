/**
 * How the pinned docks share the window with the game screen
 * (src/hooks/useViewportBudget.ts) and what each dock holds
 * (src/lib/dockPlace.ts). Side by side, two docks that don't fit fold into
 * icon strips. In portrait mode the left dock is a row on top, sized by
 * height, and the right dock a column. Every mode has room for all ten panels,
 * so changing it moves panels over but unpins none.
 *
 *   npx tsx scripts/town-tests/test-dock-budget.ts
 */
import { dockBudget, fitDocks } from '../../src/hooks/useViewportBudget';
import { carryRatios } from '../../src/hooks/useVerticalResize';
import {
  canMoveAcross,
  dockCapacity,
  dockIsRow,
  dockPlace,
  fitLayoutToMode,
  withLoadout,
  withoutLoadout,
} from '../../src/lib/dockPlace';
import type { PanelLayout } from '../../src/types';

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  if (!ok) {
    failures++;
    console.log(`FAIL ${label}${detail ? `: ${detail}` : ''}`);
  }
}

const widths = { left: 320, right: 320 };

// Side by side, unchanged: 1078 wide with a dock on each side folds both
const sides = fitDocks(1078 - 8 - 16, 320, 320, true, true, 700, 300, 600);
check('sides: both fold when they cannot fit', sides.leftCollapsed && sides.rightCollapsed);

// A wide screen keeps both docks at their widths
const wide = dockBudget({ width: 1920, height: 1080 }, widths, 300, true, true, false);
check(
  'landscape: both docks keep their widths',
  wide.effectiveLeftSize === 320 && wide.effectiveRightSize === 320,
  JSON.stringify(wide)
);

// Portrait mode on a monitor on its side: the top row keeps its height and
// the right column its width
const tall = dockBudget({ width: 1080, height: 1920 }, widths, 300, true, true, true);
check(
  'portrait: top row and right column keep their sizes',
  tall.effectiveLeftSize === 300 && tall.effectiveRightSize === 320,
  JSON.stringify(tall)
);

// A short window shrinks the top row to leave the game screen its height
const short = dockBudget({ width: 1080, height: 800 }, widths, 300, true, true, true);
check(
  'portrait, short window: top row shrinks for the game screen',
  !short.leftCollapsed && short.effectiveLeftSize === 800 - 104 - 8 - 420,
  JSON.stringify(short)
);

// Too short for even the top row's minimum: it folds, the right column stays
const tiny = dockBudget({ width: 1080, height: 650 }, widths, 300, true, true, true);
check(
  'portrait, tiny window: top row folds, right column stays',
  tiny.leftCollapsed && !tiny.rightCollapsed,
  JSON.stringify(tiny)
);

// Where each dock sits and how many panels it holds
check('sides: left is left', dockPlace('left', false) === 'left' && !dockIsRow('left', false));
check(
  'portrait: left is the top row',
  dockPlace('left', true) === 'top' && dockIsRow('left', true)
);
check(
  'right is always a column',
  dockPlace('right', true) === 'right' && !dockIsRow('right', true)
);
const ALL = [
  'who',
  'map',
  'skills',
  'counter',
  'notes',
  'body',
  'chat',
  'babel',
  'alloc',
  'currency',
] as const;
const pinned = (left: number, right: number): PanelLayout => ({
  left: ALL.slice(0, left),
  right: ALL.slice(left, left + right),
});
const caps = (portrait: boolean) =>
  `${dockCapacity('left', portrait)} ${dockCapacity('right', portrait)}`;
check('five a side', caps(false) === '5 5', caps(false));
check('portrait: three on top, seven beside', caps(true) === '3 7', caps(true));
for (const portrait of [false, true]) {
  for (let left = 0; left <= dockCapacity('left', !portrait); left++) {
    const right = Math.min(ALL.length - left, dockCapacity('right', !portrait));
    const fit = fitLayoutToMode(pinned(left, right), portrait);
    const all = [...fit.left, ...fit.right];
    check(
      `${portrait ? 'to' : 'from'} portrait with ${left} and ${right}: every panel stays pinned`,
      all.length === left + right &&
        new Set(all).size === all.length &&
        fit.left.length <= dockCapacity('left', portrait) &&
        fit.right.length <= dockCapacity('right', portrait),
      JSON.stringify(fit)
    );
  }
}
const seven = JSON.stringify(fitLayoutToMode(pinned(1, 7), false));
check(
  'portrait off: the right keeps its first five, the rest go left',
  seven === JSON.stringify({ left: ['who', 'chat', 'babel'], right: ALL.slice(1, 6) }),
  seven
);
const three = pinned(3, 3);
check('a layout that fits is left alone', fitLayoutToMode(three, true) === three);
check('a full top takes no more', !canMoveAcross(three, 'right', true));
check('a top panel can move right', canMoveAcross(three, 'left', true));
check('a full side takes no more', !canMoveAcross(pinned(5, 5), 'left', false));
check('one with room does', canMoveAcross(pinned(5, 4), 'left', false));

// Heights: each panel keeps its share when the others change
const shares = (before: string, ratios: number[], after: string) =>
  carryRatios([...before], ratios, [...after])
    .map((r) => Math.round(r * 100))
    .join(' ');
check('moved: takes its height along', shares('abc', [0.5, 0.3, 0.2], 'bac') === '30 50 20');
check('one more: an average share', shares('ab', [0.7, 0.3], 'abc') === '53 23 25');
check('one less: the rest grow alike', shares('abc', [0.5, 0.3, 0.2], 'ac') === '71 29');
check('swapped: the place keeps its height', shares('abc', [0.5, 0.3, 0.2], 'axc') === '50 30 20');

// The Loadout panel became part of the Body panel. Saved under its old name:
// 1.32 cannot start with a panel it does not know
const bodyPinned = { left: ['chat', 'body'], right: ['who'] } as PanelLayout;
check(
  'saved as 1.32 knows it, and read back',
  JSON.stringify(withLoadout(bodyPinned)).includes('"loadout"') &&
    JSON.stringify(withoutLoadout(withLoadout(bodyPinned))) === JSON.stringify(bodyPinned)
);
const old = (left: string[], right: string[]) =>
  JSON.stringify(withoutLoadout({ left, right } as unknown as PanelLayout));
check(
  'a bodyPinned Loadout panel becomes the Body panel',
  old(['chat', 'loadout'], ['who']) === JSON.stringify({ left: ['chat', 'body'], right: ['who'] })
);
check(
  'and goes when Body is pinned already',
  old(['chat', 'loadout'], ['body']) === JSON.stringify({ left: ['chat'], right: ['body'] })
);

if (failures === 0)
  console.log(
    'PASS — dock budget (sides fold, portrait top row and right column, room for all ten)'
  );
else process.exit(1);
