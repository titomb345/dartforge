/**
 * The menu under the three dots of a pinned panel (PinnedControls), and
 * PopoverMenu keeping a menu on the screen.
 */
import { parseHTML } from 'linkedom';
import type { PinnedControlsValue } from '../src/contexts/PinnedControlsContext';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
Object.assign(window, { innerWidth: 1000, innerHeight: 700 });
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
/** Every menu measures as this */
const size = { width: 200, height: 120 };
window.Element.prototype.getBoundingClientRect = () =>
  ({ left: 0, top: 0, right: 0, bottom: 0, x: 0, y: 0, ...size }) as DOMRect;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { PopoverMenu } = await import('../src/components/PopoverMenu');
const { PinnedControls } = await import('../src/components/PinnedControls');
const { PinnedControlsProvider } = await import('../src/contexts/PinnedControlsContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');

const root = createRoot(window.document.getElementById('root')!);
const menu = () => window.document.querySelector('[data-popover-menu]') as HTMLElement | null;

// --- a menu under a button, kept on the screen -------------------------------
const placed = async (top: number, right: number) => {
  await act(async () => root.render(h(PopoverMenu, { top, right, onClose() {}, children: 'x' })));
  const { left, top: at, right: r } = menu()!.style;
  return [left ?? '', at, r ?? ''].map((v) => v || '-').join(' ');
};
same(await placed(50, 100), '- 50px 100px', 'room enough: right-aligned under its button');
same(await placed(50, 850), '8px 50px -', 'over the left edge: back onto the screen');
same(await placed(650, 100), '700px 572px -', 'over the bottom: up');
same(await placed(50, 100), '- 50px 100px', 'and right-aligned again where it fits');

// --- the panel's menu ---------------------------------------------------------
const did: string[] = [];
const controls: PinnedControlsValue = {
  side: 'left',
  canMoveUp: true,
  canMoveDown: true,
  onMoveUp: () => did.push('up'),
  onMoveDown: () => did.push('down'),
  onSwapSide: () => did.push('side'),
  onUnpin: () => did.push('unpin'),
};
const show = (value: PinnedControlsValue, portrait = false) =>
  act(async () =>
    root.render(
      h(PanelProvider, {
        layout: { left: [], right: [] },
        portrait,
        activePanel: null,
        togglePanel() {},
        closePanel() {},
        pinPanel() {},
        children: h(PinnedControlsProvider, { value, children: h(PinnedControls) }),
      } as unknown as Parameters<typeof PanelProvider>[0])
    )
  );
const click = (el: Element | null | undefined) =>
  act(async () => {
    el!.dispatchEvent(new window.Event('click', { bubbles: true }) as unknown as Event);
  });
const dots = () => window.document.querySelector('[title="Move or unpin this panel"]');
const items = () => [...(menu()?.querySelectorAll('button') ?? [])];
const labels = () => items().map((b) => b.textContent);
const pick = async (label: string) => {
  await click(dots());
  await click(items().find((b) => b.textContent === label));
};

await show(controls);
same(window.document.querySelectorAll('#root button').length, 1, 'one button in the title');
await click(dots());
same(labels(), ['Move up', 'Move down', 'Move to the right side', 'Unpin'], 'what it offers');
await click(items()[0]);
same([menu(), did], [null, ['up']], 'a choice runs and closes the menu');
for (const label of ['Move down', 'Move to the right side', 'Unpin']) await pick(label);
same(did, ['up', 'down', 'side', 'unpin'], 'each does its own');

await show({
  ...controls,
  side: 'right',
  canMoveUp: false,
  onSwapSide: undefined,
  otherSidePanels: ['map', 'who'],
  onSwapWith: (id) => did.push(`swap ${id}`),
});
await click(dots());
same(labels(), ['Move down', 'Unpin', 'Map', 'Social'], 'first on a side, the other side full');
same(menu()!.textContent!.includes('The left side is full. Swap with:'), true, 'it says so');
await click(items()[3]);
same(did[4], 'swap who', 'swaps with the one picked');

await show(controls, true);
await click(dots());
same(
  labels(),
  ['Move left', 'Move right', 'Move to the right side', 'Unpin'],
  'portrait: the top row runs left to right'
);

// --- the X of an open panel ----------------------------------------------------
const { PanelHeader } = await import('../src/components/PanelHeader');
let closed = 0;
const header = (mode: 'slideout' | 'pinned') =>
  act(async () =>
    root.render(
      h(PanelProvider, {
        layout: { left: [], right: [] },
        activePanel: 'notes',
        togglePanel() {},
        closePanel: () => closed++,
        pinPanel() {},
        children: h(PanelHeader, { icon: null, title: 'Notes', panel: 'notes', mode }),
      } as unknown as Parameters<typeof PanelProvider>[0])
    )
  );
const closeButton = () => window.document.querySelector('[title="Close"]');
await header('slideout');
await click(closeButton());
same(closed, 1, 'an open panel has an X that closes it');
await header('pinned');
same(closeButton(), null, 'a pinned one has none');

// --- folding a pinned panel to its title -----------------------------------------
let folds = 0;
const pinnedHeader = (folded: boolean) =>
  act(async () =>
    root.render(
      h(PanelProvider, {
        layout: { left: [], right: [] },
        activePanel: null,
        togglePanel() {},
        closePanel() {},
        pinPanel() {},
        children: h(PinnedControlsProvider, {
          value: { ...controls, folded, onToggleFold: () => folds++ },
          children: h(PanelHeader, {
            icon: 'i',
            title: 'List Worn',
            panel: 'body',
            mode: 'pinned',
          }),
        }),
      } as unknown as Parameters<typeof PanelProvider>[0])
    )
  );
const foldIcon = () => window.document.querySelector('[data-fold]')!;
await pinnedHeader(false);
same(foldIcon().getAttribute('title'), 'Fold to its title', 'the icon of a pinned panel folds it');
await click(foldIcon());
await pinnedHeader(true);
same(
  window.document.querySelector('#root')!.textContent,
  'i Body',
  'folded: its name, not its tabs'
);
await click(dots());
same(labels()[0], 'Open', 'its menu opens it again');
await click(items()[0]);
same([folds, foldIcon().getAttribute('title')], [2, 'Open'], 'both do');

// --- dragging the line between panels, one of them folded ------------------------
const { useVerticalResize } = await import('../src/hooks/useVerticalResize');
let kept: number[] = [];
let resize!: ReturnType<typeof useVerticalResize>;
const box = { current: { clientHeight: 1000 } as unknown as HTMLDivElement };
const PANELS = ['chat', 'map', 'body'];
const START = [0.4, 0.2, 0.4];
const onKept = (r: number[]) => void (kept = r);
const isMap = (p: string) => p === 'map';
function Dock() {
  resize = useVerticalResize({
    panels: PANELS,
    isFolded: isMap,
    containerRef: box,
    taken: 200,
    savedRatios: START,
    onRatiosChange: onKept,
  });
  return null;
}
await act(async () => root.render(h(Dock)));
const mouse = (type: string, clientY: number) =>
  act(async () => {
    const e = new window.Event(type, { bubbles: true });
    Object.assign(e, { clientX: 0, clientY });
    window.document.dispatchEvent(e);
  });
const dragLine = async (index: number, by: number) => {
  await act(async () =>
    resize.handleMouseDown(index, { preventDefault() {}, clientX: 0, clientY: 0 } as never)
  );
  await mouse('mousemove', by);
  await mouse('mouseup', by);
  return kept.map((r) => Math.round(r * 100));
};
// 800 px for the two open ones, which hold 80 of 100 shares: 80 px is 8 shares
same(await dragLine(1, 80), [48, 20, 32], 'the open ones around a folded one trade height');
same(await dragLine(0, -1000), [12, 20, 68], 'down to the smallest share, no further');

console.log(`${checks - failures}/${checks} pinned menu checks passed`);
process.exit(failures ? 1 : 0);
