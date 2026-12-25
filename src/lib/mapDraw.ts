/** What the world map and the town maps draw alike */

export const MAP_BG = '#0f0e0d';
/** The player, and the way they are going */
export const PLAYER_COLOR = '#f0aa3c';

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
