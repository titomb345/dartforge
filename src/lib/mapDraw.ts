/** What the world map and the town maps draw alike */

import type { HexTerrainType } from './hexTerrainPatterns';

export const MAP_BG = '#0f0e0d';
/** The player, and the way they are going */
export const PLAYER_COLOR = '#f0aa3c';
/** Rooms and exits that lead out to the hexes */
export const WAY_OUT_COLOR = '#a5e05a';

/** Terrain fill colors */
export const TERRAIN_FILL: Record<HexTerrainType, string> = {
  plains: '#4c5c26',
  mountains: '#7a1a18',
  water: '#27497a',
  river: '#2f6690',
  ocean: '#14264f',
  farmland: '#7a621c',
  woods: '#17451f',
  hills: '#6a4029',
  swamp: '#234a45',
  desert: '#938560',
  wasteland: '#3a2230',
  unknown: '#1f1e1d',
};

export function tracePath(
  ctx: CanvasRenderingContext2D,
  points: readonly { x: number; y: number }[]
): void {
  ctx.beginPath();
  points.forEach(({ x, y }, i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
}

/** The path traced last, as a dashed line on a dark one, to be seen on any
 *  ground (`px`: a pixel of the screen) */
export function strokeRoute(ctx: CanvasRenderingContext2D, px: number): void {
  ctx.strokeStyle = MAP_BG;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 4 * px;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = PLAYER_COLOR;
  ctx.lineWidth = 2 * px;
  ctx.setLineDash([4 * px, 3 * px]);
  ctx.stroke();
  ctx.setLineDash([]);
}
