/**
 * Regression test: exits that are no opposites (the theater of Segliz,
 * session_2026-12-26T00-42-09-046.log:10713-10790). East and west of the
 * foyer both lead up to one balcony, whose northwest and northeast lead down
 * again. The mapper took the way back for the opposite direction, so every
 * visit to the balcony made another foyer, balcony and street.
 *
 * 1. One foyer and one balcony, both stairs known, also after a save.
 * 2. The proof is needed: a street of look-alikes stays a street, and the
 *    link of a dead move ("w" unanswered, then "s") is still cut at a load.
 */
import { TownMapStore } from '../../src/lib/townMap';
import { TownLocalizer } from '../../src/lib/townLocalizer';
import { parseTownExits, type TownRoomBlock } from '../../src/lib/townParser';

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures++;
  }
};

const block = (name: string, exits: string, desc: string): TownRoomBlock => ({
  name,
  descFirst: desc,
  desc,
  exits: parseTownExits(`There are exits: ${exits}.`),
});
const STREET = block(
  'South Harbor Way',
  'north, south, and west',
  'This is the south end of the street. A post office lies to the west, and a theater to the south.'
);
const FOYER = block(
  'Grand Foyer',
  'west, east, southwest, southeast, and north',
  'This room is large and very ornate. Curtains and tapestries line the walls, and carpeting the floor.'
);
const THEATER = block(
  'Grand Theater',
  'northeast, northwest, and south',
  'This is the floor of the auditorium. There is a balcony overhead, and aisles lead towards the foyer.'
);
const BALCONY = block(
  'Grand Balcony',
  'northwest and northeast',
  'This balcony sweeps up and back, providing views of the stage. There are two stairways leading down.'
);

let now = 1_000_000;
function walker(map: TownMapStore) {
  const loc = new TownLocalizer(map);
  return (cmd: string | null, b: TownRoomBlock) => {
    now += 2000;
    if (cmd) loc.trackCommand(cmd, now);
    loc.onRoomBlock(b, cmd ? null : '0:0,0', now + 100);
    return map.room(map.pos)!;
  };
}
const named = (map: TownMapStore, name: string) =>
  [...map.towns.values()].flatMap((t) => [...t.rooms.values()]).filter((r) => r.name === name);

// The balcony before the auditorium is known, and after
for (const first of [true, false]) {
  let map = new TownMapStore();
  let go = walker(map);
  go(null, STREET);
  const foyer = go('s', FOYER);
  if (!first) {
    go('se', THEATER);
    go('nw', FOYER);
  }
  for (let round = 0; round < 2; round++) {
    const balcony = go('e', BALCONY);
    check(
      go('nw', FOYER).id === foyer.id,
      `${first ? 'first' : 'later'}, round ${round}: down the stairs is the foyer again`
    );
    check(
      go('w', BALCONY).id === balcony.id,
      `${first ? 'first' : 'later'}, round ${round}: the other stairs, one balcony`
    );
    check(
      go('ne', FOYER).id === foyer.id,
      `${first ? 'first' : 'later'}, round ${round}: and down there too`
    );
    go('n', STREET);
    go('s', FOYER);
    go('se', THEATER);
    go('nw', FOYER);
    // A save and a load, as at the next start
    map = TownMapStore.deserialize(JSON.parse(JSON.stringify(map.serialize())));
    go = walker(map);
    go(null, FOYER);
    const links = map.room(map.pos)!.links;
    check(
      links.e === balcony.id && links.w === balcony.id,
      `${first ? 'first' : 'later'}, round ${round}: both stairs are kept`
    );
  }
  for (const b of [STREET, FOYER, THEATER, BALCONY]) {
    check(named(map, b.name).length === 1, `${b.name}: ${named(map, b.name).length} rooms, not 1`);
  }
}

{
  // A street of rooms alike to the letter
  const ONYX = block(
    'Onyx Street',
    'east and west',
    'Black stones pave this street, and tall houses without windows stand on both sides of it.'
  );
  const map = new TownMapStore();
  const go = walker(map);
  go(null, STREET);
  const ids = new Set<number>();
  for (let i = 0; i < 4; i++) ids.add(go('w', ONYX).id);
  check(ids.size === 4, `four rooms of a street, not ${ids.size}`);
}

{
  // A dead move's link: "w" drew no answer, "s" led to the yard
  const map = new TownMapStore();
  const go = walker(map);
  const HALL = block(
    'Hall',
    'west and south',
    'A long hall with a floor of worn stone and two doors.'
  );
  const YARD = block(
    'Yard',
    'north',
    'A small yard behind the hall, with a well and a heap of wood.'
  );
  const hall = go(null, HALL);
  const yard = go('s', YARD);
  hall.links.w = yard.id;
  const loaded = TownMapStore.deserialize(JSON.parse(JSON.stringify(map.serialize())));
  const again = [...loaded.towns.values()][0].rooms.get(hall.id)!;
  check(
    again.links.w === undefined && again.links.s === yard.id,
    'the false exit is cut at a load'
  );
}

if (failures > 0) process.exit(1);
console.log('bent way back: all passed');
