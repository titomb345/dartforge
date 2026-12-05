/**
 * How the pinned docks share the window with the game screen
 * (fitDocks in src/hooks/useViewportBudget.ts). Beside the game screen, two
 * docks that don't fit fold into icon strips as they always have. Above and
 * below it (portrait), they shrink together first and only fold once both
 * would be shorter than their minimum.
 *
 *   npx tsx scripts/town-tests/test-dock-budget.ts
 */
import { dockStacking, fitDocks } from '../../src/hooks/useViewportBudget';

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  if (!ok) {
    failures++;
    console.log(`FAIL ${label}${detail ? `: ${detail}` : ''}`);
  }
}

// Side by side, unchanged: 1078 wide with a dock on each side folds both
const sides = fitDocks(1078 - 8 - 16, 320, 320, true, true, 700, 300, 600);
check('sides: both fold when they cannot fit', sides.leftCollapsed && sides.rightCollapsed);

// Stacked on half a 1080p screen (about 1032 tall): both rows shrink, none fold
const half = fitDocks(1032 - 104 - 16, 300, 300, true, true, 420, 160, 900, true);
check('half screen: nothing folds', !half.leftCollapsed && !half.rightCollapsed);
check(
  'half screen: the game screen keeps its minimum',
  half.effectiveLeftSize + half.effectiveRightSize === 1032 - 104 - 16 - 420,
  JSON.stringify(half)
);
check('half screen: rows share alike', half.effectiveLeftSize === half.effectiveRightSize);

// Stacked rows keep their proportions when they shrink
const uneven = fitDocks(960, 200, 400, true, true, 420, 160, 900, true);
check(
  'uneven rows keep their proportions',
  uneven.effectiveLeftSize === 180 && uneven.effectiveRightSize === 360,
  JSON.stringify(uneven)
);

// A tall portrait screen: room for both at their chosen heights
const tall = fitDocks(1911 - 104 - 16, 300, 300, true, true, 420, 160, 900, true);
check(
  'tall screen: rows keep their heights',
  tall.effectiveLeftSize === 300 && tall.effectiveRightSize === 300
);

// Too short for even the minimums: both fold
const tiny = fitDocks(700 - 104 - 16, 300, 300, true, true, 420, 160, 900, true);
check('tiny window: both fold', tiny.leftCollapsed && tiny.rightCollapsed);

// A row never shrinks under its minimum to keep the other's proportion
const lopsided = fitDocks(800, 100, 900, true, true, 420, 160, 900, true);
check(
  'small row holds its minimum',
  lopsided.effectiveLeftSize === 160 && lopsided.effectiveRightSize === 220,
  JSON.stringify(lopsided)
);

// Which docks stack for each Pinned Panels choice
const same = (a: { left: boolean; right: boolean }, left: boolean, right: boolean) =>
  a.left === left && a.right === right;
check('auto, landscape: both beside', same(dockStacking('auto', false), false, false));
check('auto, portrait: both stacked', same(dockStacking('auto', true), true, true));
check('sides ignores the window', same(dockStacking('sides', true), false, false));
check('top/bottom ignores the window', same(dockStacking('stacked', false), true, true));
check('top/right: left on top, right beside', same(dockStacking('top-right', true), true, false));

if (failures === 0)
  console.log('PASS — dock budget (sides fold, stacked rows shrink first, layout choices)');
else process.exit(1);
