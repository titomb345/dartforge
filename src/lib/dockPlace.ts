import type { DockSide, PanelLayout, PinnablePanel } from '../types';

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

/** Side by side, each dock holds three panels */
const SIDE_LIMIT = 3;
/** Portrait mode: the top row and the right column share six spots, and the
 *  top row takes at most three of them */
const PORTRAIT_TOTAL = 6;
const TOP_LIMIT = 3;

/** How many panels a dock can hold, given how many the other dock has */
export function dockCapacity(side: DockSide, portrait: boolean, otherCount: number): number {
  if (!portrait) return SIDE_LIMIT;
  const shared = Math.max(0, PORTRAIT_TOTAL - otherCount);
  return side === 'left' ? Math.min(TOP_LIMIT, shared) : shared;
}

/** Whether a panel can move from `side` to the other dock: the other dock
 *  needs a free spot once the panel has left this one */
export function canMoveAcross(layout: PanelLayout, side: DockSide, portrait: boolean): boolean {
  const other: DockSide = side === 'left' ? 'right' : 'left';
  return layout[other].length < dockCapacity(other, portrait, layout[side].length - 1);
}

/**
 * Fit a pinned layout to what the docks hold in a mode. Each dock keeps its
 * own panels, in order, while they fit; panels past that move to the other
 * dock while it has room, and the rest are unpinned (still a click away in
 * the toolbar). Turning portrait mode off is the case that needs it: the
 * right column goes from up to six panels to three. Returns `layout` itself
 * when everything already fits.
 */
export function fitLayoutToMode(layout: PanelLayout, portrait: boolean): PanelLayout {
  const fits =
    layout.left.length <= dockCapacity('left', portrait, layout.right.length) &&
    layout.right.length <= dockCapacity('right', portrait, layout.left.length);
  if (fits) return layout;

  const next: PanelLayout = { left: [], right: [] };
  const place = (side: DockSide, p: PinnablePanel): boolean => {
    const other = next[side === 'left' ? 'right' : 'left'];
    if (next[side].length >= dockCapacity(side, portrait, other.length)) return false;
    next[side].push(p);
    return true;
  };
  const overflow: [DockSide, PinnablePanel][] = [];
  for (const p of layout.right) if (!place('right', p)) overflow.push(['left', p]);
  for (const p of layout.left) if (!place('left', p)) overflow.push(['right', p]);
  for (const [side, p] of overflow) place(side, p);
  return next;
}

/** "Top", "Right"... for menus */
export function dockPlaceLabel(place: DockPlace): string {
  return place.charAt(0).toUpperCase() + place.slice(1);
}
