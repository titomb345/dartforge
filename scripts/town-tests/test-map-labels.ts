/**
 * Regression test: names on the maps (lib/mapLabels.ts, lib/townLabels.ts).
 * On the world map no name covers another place or name; in a town a street
 * says its name once and a long name takes two lines where there is room.
 */
import { placeLabels, type PlaceLabel } from '../../src/lib/mapLabels';
import { roomLabels, splitName } from '../../src/lib/townLabels';
import { computeTownDisplayLayout, type LayoutRoom } from '../../src/lib/townDisplayLayout';

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (cond) return;
  failures++;
  console.error(`FAIL: ${msg}`);
};

// --- World map ---------------------------------------------------------------
const SIZES = { height: 10, below: 12, mark: 10 };
const place = (name: string, x: number, y: number, rooms: number): PlaceLabel<string> => ({
  place: name,
  x,
  y,
  rooms,
  width: name.length * 6,
});
{
  // Eris UD lies up and to the right of Eris, the bigger place
  const eris = place('Eris', 0, 0, 117);
  const cave = place('Eris UD', 24, -14, 40);
  const [first, second] = placeLabels([cave, eris], [eris, cave], SIZES);
  check(first.place === 'Eris' && first.y > 0 && first.x === 0, 'the biggest: under its hex');
  check(second.place === 'Eris UD', 'the smaller one has a name too');
  const clear =
    Math.abs(second.x - eris.x) >= second.halfX + SIZES.mark ||
    Math.abs(second.y - eris.y) >= second.halfY + SIZES.mark;
  check(clear, `not over the hex of Eris (${second.x},${second.y})`);
  // With places all around there is no room
  const around = [-1, 0, 1].flatMap((dx) =>
    [-1, 0, 1].filter((dy) => dx || dy).map((dy) => ({ x: dx * 20, y: dy * 20 }))
  );
  check(placeLabels([eris], [eris, ...around], SIZES).length === 0, 'left out without room');
}
{
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let run = 0; run < 100; run++) {
    const all = Array.from({ length: 25 }, (_, i) =>
      place('x'.repeat(3 + Math.floor(rand() * 10)), rand() * 400, rand() * 400, i)
    );
    const placed = placeLabels(all, all, SIZES);
    const over = placed.some((a, i) =>
      placed.some(
        (b, j) =>
          j > i &&
          Math.abs(a.x - b.x) < a.halfX + b.halfX &&
          Math.abs(a.y - b.y) < a.halfY + b.halfY
      )
    );
    check(!over && placed.length > 3, `run ${run}: no name over another`);
  }
}

// --- Town map ----------------------------------------------------------------
{
  const measure = (s: string) => s.length * 5;
  const R = (id: number, x: number, y: number, links: LayoutRoom['links'] = {}): LayoutRoom => ({
    id,
    x,
    y,
    z: 0,
    links,
  });
  const names: Record<number, string> = {
    1: 'Eris Road',
    2: 'Eris Road',
    3: 'Eris Road',
    4: 'Bank of Old Eris',
    5: 'Eris Road',
    6: 'Market Square Gate',
    7: 'Stall',
  };
  const rooms = [
    R(1, 0, 0, { e: 2 }),
    R(2, 1, 0, { w: 1, e: 3 }),
    R(3, 2, 0, { w: 2, e: 4 }),
    R(4, 3, 0, { w: 3 }),
    R(6, 0, 3, { s: 7 }),
    R(7, 0, 4, { n: 6 }),
  ];
  const layout = computeTownDisplayLayout(rooms);
  const sizes = { pitch: 46, gap: 6, maxWidth: 86 };
  const labels = roomLabels(
    rooms,
    layout,
    (id) => names[id],
    measure,
    () => false,
    sizes
  );
  const of = (id: number) => labels.find((l) => l.roomIds.includes(id))!;
  check(of(1) === of(3) && of(1).roomIds.length === 3, 'a street says its name once');
  check(of(1).x === layout.pos(2)!.x, 'in its middle');
  check(of(1).lines.join('|') === 'Eris Road', `whole (${of(1).lines})`);
  check(of(4).lines.join('|') === 'Bank of|Old Eris', `two lines (${of(4).lines.join('|')})`);
  check(of(6).lines.length === 1, 'one line with a room below');
  const all = labels.flatMap((l) => l.roomIds).sort();
  check(all.join() === '1,2,3,4,6,7', `each room is named once (${all})`);
  const narrow = roomLabels(
    rooms,
    layout,
    (id) => names[id],
    measure,
    () => true,
    sizes
  );
  check(
    narrow.every((l) => l.lines.length === 1),
    'one line where an arrow is in the way'
  );
  check(splitName('Stall', measure) === null, 'one word stays one line');
}

if (failures > 0) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log('PASS: names on the maps');
