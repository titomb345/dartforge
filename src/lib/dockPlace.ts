import type { DockSide, PanelLayout } from '../types';

/** Where a dock sits around the game screen */
export type DockPlace = 'left' | 'right' | 'top';

/** Portrait mode puts the left dock in a full-width row above the game
 *  screen; the right dock is always a column on its right */
export function dockPlace(side: DockSide, portrait: boolean): DockPlace {
  if (side === 'left') return portrait ? 'top' : 'left';
  return 'right';
}

/** Whether a dock lays its panels out side by side (the top row in portrait
 *  mode) rather than one above the other */
export function dockIsRow(side: DockSide, portrait: boolean): boolean {
  return portrait && side === 'left';
}

/** All ten panels can be pinned, whichever way the docks are laid out. Beside
 *  the game screen that is five a side; in portrait mode the top row takes
 *  three side by side, each needing its width, and the column the rest. */
const SIDE_LIMIT = 5;
const TOP_LIMIT = 3;
const PORTRAIT_COLUMN_LIMIT = 7;

/** How many panels a dock can hold */
export function dockCapacity(side: DockSide, portrait: boolean): number {
  if (!portrait) return SIDE_LIMIT;
  return dockIsRow(side, portrait) ? TOP_LIMIT : PORTRAIT_COLUMN_LIMIT;
}

/** Whether a panel can move from `side` to the other dock: the other dock
 *  needs a free spot */
export function canMoveAcross(layout: PanelLayout, side: DockSide, portrait: boolean): boolean {
  const other: DockSide = side === 'left' ? 'right' : 'left';
  return layout[other].length < dockCapacity(other, portrait);
}

/** Fit a pinned layout to what the docks hold in a mode: panels past that go
 *  to the end of the other dock, which has room for them. Returns `layout`
 *  itself when everything fits already. */
export function fitLayoutToMode(layout: PanelLayout, portrait: boolean): PanelLayout {
  const { left, right } = layout;
  const [l, r] = [dockCapacity('left', portrait), dockCapacity('right', portrait)];
  if (left.length <= l && right.length <= r) return layout;
  return {
    left: [...left.slice(0, l), ...right.slice(r)],
    right: [...right.slice(0, r), ...left.slice(l)],
  };
}

/** "Top", "Right"... for menus */
export function dockPlaceLabel(place: DockPlace): string {
  return place.charAt(0).toUpperCase() + place.slice(1);
}

/** As it is saved: 1.32 knows no Body and could not start with it pinned */
export function withLoadout(layout: PanelLayout): PanelLayout {
  const fix = (side: string[]) => side.map((p) => (p === 'body' ? 'loadout' : p));
  return { left: fix(layout.left), right: fix(layout.right) } as PanelLayout;
}

/** A layout saved while the loadout had a panel of its own: Body shows it now */
export function withoutLoadout(layout: PanelLayout): PanelLayout {
  const all: string[] = [...layout.left, ...layout.right];
  if (!all.includes('loadout')) return layout;
  const fix = (side: string[]) =>
    side.flatMap((p) => (p !== 'loadout' ? [p] : all.includes('body') ? [] : ['body']));
  return { left: fix(layout.left), right: fix(layout.right) } as PanelLayout;
}
