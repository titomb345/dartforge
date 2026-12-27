/** Where a hex is, in words: "4 hexes southwest of Eris" */

import { hexToPixel } from './hexUtils';
import type { HexTerrainType } from './hexTerrainPatterns';
import type { HexTown } from './townDoorways';

export const TERRAIN_NAMES: Record<HexTerrainType, string> = {
  plains: 'Plains',
  mountains: 'Mountains',
  water: 'Water',
  river: 'River',
  ocean: 'Ocean',
  farmland: 'Farmland',
  woods: 'Woods',
  hills: 'Hills',
  swamp: 'Swamp',
  desert: 'Desert',
  wasteland: 'Wasteland',
  unknown: 'Unknown',
};

/** Rooms from which a place is one to go by (its name is always on the map) */
export const NAMED_FROM_ROOMS = 10;

/** Clockwise from north, an eighth of a turn each */
const COMPASS = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
];

/** The nearest place with a room map; null when the hex has one itself, or none is known */
export function nearestPlace(
  at: { q: number; r: number },
  towns: ReadonlyMap<string, readonly HexTown[]>
): string | null {
  let best: { name: string; hexes: number; dq: number; dr: number } | null = null;
  for (const [key, [town]] of towns) {
    if (town.rooms < NAMED_FROM_ROOMS) continue;
    const [q, r] = key.split(',').map(Number);
    const dq = at.q - q;
    const dr = at.r - r;
    const hexes = (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
    if (!best || hexes < best.hexes) best = { name: town.name, hexes, dq, dr };
  }
  if (!best || best.hexes === 0) return null;
  const { x, y } = hexToPixel(best.dq, best.dr, 1);
  const turn = Math.round((Math.atan2(x, -y) / Math.PI) * 4);
  const side = COMPASS[(turn + 8) % 8];
  return `${best.hexes} hex${best.hexes === 1 ? '' : 'es'} ${side} of ${best.name}`;
}
