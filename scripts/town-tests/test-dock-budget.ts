/**
 * How the pinned docks share the window with the game screen
 * (src/hooks/useViewportBudget.ts) and what each dock holds
 * (src/lib/dockPlace.ts). Side by side, two docks that don't fit fold into
 * icon strips. In portrait mode the left dock is a row on top, sized by
 * height, and the right dock a column; the two share six panels, at most
 * three on top. Turning portrait mode off fits the right column back to three.
 *
 *   npx tsx scripts/town-tests/test-dock-budget.ts
 */
import { dockBudget, fitDocks } from '../../src/hooks/useViewportBudget';
import {
  canMoveAcross,
  dockCapacity,
  dockIsRow,
  dockPlace,
  fitLayoutToMode,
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
check(
  'sides hold 3 each, whatever the other has',
  dockCapacity('left', false, 3) === 3 && dockCapacity('right', false, 3) === 3
);
check('portrait: right takes all 6 when the top is empty', dockCapacity('right', true, 0) === 6);
check('portrait: top holds at most 3', dockCapacity('left', true, 0) === 3);
check(
  'portrait: top gets what the right leaves (6 - right, at most 3)',
  dockCapacity('left', true, 4) === 2 && dockCapacity('left', true, 6) === 0
);
check('portrait: right gets what the top leaves', dockCapacity('right', true, 2) === 4);

// Moving a panel across frees its own spot first
const sixShared: PanelLayout = {
  left: ['chat', 'babel', 'alloc'],
  right: ['who', 'map', 'skills'],
};
check('portrait: a top panel can move right', canMoveAcross(sixShared, 'left', true));
check('portrait: a right panel cannot join a full top', !canMoveAcross(sixShared, 'right', true));
check(
  'portrait: a right panel can move up when the top has room',
  canMoveAcross(
    { left: [], right: ['who', 'map', 'skills', 'counter', 'notes', 'loadout'] },
    'right',
    true
  )
);
check('sides: a full side takes no more', !canMoveAcross(sixShared, 'left', false));

// Turning portrait mode off: right keeps its first 3, the next go left while
// it has room, the rest are unpinned
const fullRight: PanelLayout = {
  left: [],
  right: ['who', 'map', 'skills', 'counter', 'notes', 'loadout'],
};
const off = fitLayoutToMode(fullRight, false);
check(
  'portrait off: right back to 3, extras to the left',
  JSON.stringify(off) ===
    JSON.stringify({ left: ['counter', 'notes', 'loadout'], right: ['who', 'map', 'skills'] }),
  JSON.stringify(off)
);
const mixed: PanelLayout = {
  left: ['chat'],
  right: ['who', 'map', 'skills', 'counter', 'notes'],
};
const mixedOff = fitLayoutToMode(mixed, false);
check(
  'portrait off: extras fill the left side after its own panels',
  JSON.stringify(mixedOff) ===
    JSON.stringify({ left: ['chat', 'counter', 'notes'], right: ['who', 'map', 'skills'] }),
  JSON.stringify(mixedOff)
);
check('portrait on: a full portrait layout is left alone', fitLayoutToMode(mixed, true) === mixed);
check('portrait on: any side-by-side layout fits', fitLayoutToMode(sixShared, true) === sixShared);
const tooMany: PanelLayout = {
  left: ['chat', 'babel'],
  right: ['who', 'map', 'skills', 'counter', 'notes'],
};
const trimmed = fitLayoutToMode(tooMany, true);
check(
  'portrait: more than 6 is trimmed to 6',
  trimmed.left.length + trimmed.right.length === 6,
  JSON.stringify(trimmed)
);
const fits: PanelLayout = { left: ['chat'], right: ['who', 'map'] };
check('portrait off: a layout that fits is left alone', fitLayoutToMode(fits, false) === fits);

if (failures === 0)
  console.log('PASS — dock budget (sides fold, portrait top row and right column, shared six)');
else process.exit(1);
