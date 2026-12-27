/**
 * The maps' remembered zoom and position (src/lib/mapViews.ts).
 *
 * Usage: npx tsx scripts/test-map-views.ts
 */
import { MapViews, keepInView } from '../src/lib/mapViews';

let failed = 0;
function check(what: string, cond: boolean) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}`);
  if (!cond) failed = 1;
}

const kept = new Map<string, string>();
const storage = {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
};
const open = () => new MapViews(() => storage);

const a = open();
check('never zoomed: 1', a.zoom('town', 'm:80') === 1);
a.setZoom('town', 'm:80', 0.5);
a.setZoom('hex', 'm:hex', 2);
a.setPan('m:80:0', { x: 10, y: -4 }, 'r5');

const b = open();
check('a town keeps its zoom', b.zoom('town', 'm:80') === 0.5);
check('the world map has its own', b.zoom('hex', 'm:hex') === 2);
check('a new town takes the last town zoom', b.zoom('town', 'm:81') === 0.5);
check('still in the room: the position comes back', b.pan('m:80:0', 'r5')?.x === 10);
check('moved on: it follows the player', b.pan('m:80:0', 'r6') === null);
check('looking at it from elsewhere: it comes back', b.pan('m:80:0', null)?.y === -4);
b.clearPan('m:80:0');
check('following again: forgotten', open().pan('m:80:0', null) === null);
for (let i = 0; i < 400; i++) b.setPan(`x:${i}`, { x: i, y: 0 }, null);
check('only the newest are kept', !open().pan('x:0', null) && open().pan('x:399', null)?.x === 399);
kept.set('dartforge:map-views', '{"zoom":{"m:80":"big","m:81":99},"pan":7}');
check(
  'nonsense is ignored',
  open().zoom('town', 'm:80') === 1 && open().zoom('town', 'm:81') === 4
);
const blocked = new MapViews(() => {
  throw new Error('blocked');
});
blocked.setZoom('town', 't', 3);
check('no storage: kept for the session', blocked.zoom('town', 't') === 3);

// A map from 0 to 1000 in a view 100 wide
const kept1 = (pan: number, zoom: number) => keepInView(pan, [0, 1000], 100, zoom);
check('fits: all of it stays in the view', kept1(900, 0.05) === 0 && kept1(-5000, 0.05) === -1000);
check('fits: anywhere inside is fine', kept1(-500, 0.05) === -500);
check('too big: no empty space on one side', kept1(900, 1) === -50 && kept1(-5000, 1) === -950);

process.exit(failed);
