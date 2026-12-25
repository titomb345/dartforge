/**
 * The pieces of the world map no walked way joins (mapRegions): the biggest
 * stays where it is, the others are drawn beside it, below one another and
 * never on top of anything.
 */
import { HexMapStore } from '../../src/lib/hexMap';
import { hexToPixel } from '../../src/lib/hexUtils';
import { hexOfTown, mapRegions } from '../../src/lib/townDoorways';
import { TownMapStore } from '../../src/lib/townMap';
import { parseTownExits } from '../../src/lib/townParser';

let failed = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
};

const hexes = new HexMapStore();
const paint = (island: number, q0: number, r0: number, size: number) => {
  for (let q = 0; q < size; q++)
    for (let r = 0; r < size; r++) hexes.paint(island, q0 + q, r0 + r, 'plains', 1);
};
paint(0, -10, 5, 12);
check(mapRegions(new TownMapStore(), hexes).length === 1, 'one piece');
// (On the same coordinates: each island counts from its own start)
paint(3, -2, 5, 5);
paint(7, 0, 0, 3);
const regions = mapRegions(new TownMapStore(), hexes);
check(regions.map((r) => r.island).join() === '0,3,7', 'the biggest first');
check(regions[0].offset.q === 0 && regions[0].offset.r === 0, 'and that one is not moved');

const drawn = regions.map(({ island, offset }) =>
  hexes.cellsOfIsland(island).map((c) => hexToPixel(c.q + offset.q, c.r + offset.r, 1))
);
const gap = (a: number, b: number) =>
  Math.min(...drawn[a].flatMap((p) => drawn[b].map((o) => Math.hypot(p.x - o.x, p.y - o.y))));
check(gap(0, 1) > 6 && gap(0, 2) > 6 && gap(1, 2) > 6, 'all clear of each other');
for (const [i, r] of regions.entries())
  check(
    drawn[i].every(
      (p) =>
        Math.abs(p.x - r.middle.x) <= r.half.x + 1e-6 &&
        Math.abs(p.y - r.middle.y) <= r.half.y + 1e-6
    ),
    `the box of ${r.island} holds its hexes`
  );

// A sea the player drew round the biggest: the others move out of it
const before = regions[1].offset;
hexes.setByHand(
  0,
  Array.from({ length: 30 }, (_, i) => ({ q: 2 + i, r: 5 })),
  'water'
);
const wider = mapRegions(new TownMapStore(), hexes);
const sea = hexes.cellsByHand(0).map((c) => hexToPixel(c.q, c.r, 1).x);
check(
  wider[1].offset.q > before.q && wider[1].middle.x - wider[1].half.x > Math.max(...sea) + 6,
  'clear of the hexes set by hand too'
);

// ── The hex a town is on ────────────────────────────────────
const towns = new TownMapStore();
const town = towns.createTown('Alder');
const room = (name: string, x: number) => {
  const desc = `${name} is a place in town, described at a usable length.`;
  const exits = parseTownExits('There are two exits: east and west.');
  return towns.addRoom(town, { name, desc, descFirst: desc, exits }, x, 0, 0, 0);
};
const [west, middle, east] = [room('West Gate', 0), room('Plaza', 4), room('East Gate', 10)];
town.anchors['0:1,6'] = west.id;
town.anchors['0:0,6'] = east.id;
const seen = (r: { id: number }, walkedOn: { island: number; q: number; r: number } | null) =>
  JSON.stringify(hexOfTown({ townId: town.id, roomId: r.id }, walkedOn, towns, hexes));
const [w, e] = ['{"island":0,"q":1,"r":6}', '{"island":0,"q":0,"r":6}'];
check(seen(middle, { island: 3, q: 0, r: 5 }) === w, 'come by portal: the hex of the nearer gate');
check(seen(east, null) === e, 'the other gate');
check(seen(east, { island: 0, q: 1, r: 6 }) === w, 'walked in: the hex it was from');
town.anchors = {};
check(seen(middle, { island: 3, q: 0, r: 5 }) === 'null', 'no way out known: no hex');

if (failed > 0) process.exit(1);
