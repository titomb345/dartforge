import type { DockSide, DockStacking } from '../types';

/** Where a dock sits around the game screen */
export type DockPlace = 'left' | 'right' | 'top' | 'bottom';

/** The left dock goes on top when stacked, the right one below */
export function dockPlace(side: DockSide, stacked: DockStacking): DockPlace {
  if (side === 'left') return stacked.left ? 'top' : 'left';
  return stacked.right ? 'bottom' : 'right';
}

/** "Top", "Right"... for menus */
export function dockPlaceLabel(place: DockPlace): string {
  return place.charAt(0).toUpperCase() + place.slice(1);
}
