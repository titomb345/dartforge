/**
 * The search over every town map (src/lib/roomSearch.ts) and the distances
 * it sorts by (travelDistances in src/lib/journey.ts).
 *
 *  A. Distances: for every room of a random world (rough ground, rivers,
 *     cliffs, bridges, water, blocked edges, islands; towns with one-way
 *     streets, several doorways, unknown ones), from rooms and from hexes,
 *     they are what planJourney gives, and missing exactly where it finds
 *     no way. The hexes alone cost what findRoute says, to the last digit.
 *  B. What matches: names by the beginning of a word before the middle of
 *     one, icons by what they are called, apostrophes and capitals ignored,
 *     a town's name to narrow it down, places by their own name.
 *  C. The order: nearest first, no known way last; rooms of one name in one
 *     town are one result; without a position the most visited come first.
 */
import { HexMapStore, cellKey, type HexPos } from '../../src/lib/hexMap';
import { COMPASS_DIRECTIONS } from '../../src/lib/hexUtils';
import { planJourney, travelDistances, type JourneyPlace } from '../../src/lib/journey';
import { searchRooms } from '../../src/lib/roomSearch';
import { learnWay } from '../../src/lib/townDoorways';
import { TownMapStore, hexAnchorKey, type Town, type TownRoom } from '../../src/lib/townMap';
import { parseTownExits } from '../../src/lib/townParser';

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures++;
  }
};

const addRoom = (towns: TownMapStore, town: Town, name: string, x: number, z = 0): TownRoom =>
  towns.addRoom(
    town,
    {
      name,
      descFirst: `${name}, described at a usable length.`,
      desc: `${name}, described at a usable length.`,
      exits: parseTownExits('There are two exits: east and west.'),
    },
    x,
    0,
    z,
    0
  );

// --- A: distances ---------------------------------------------------------------
{
  let viaPortals = 0;
  let compared = 0;
  let routes = 0;
  let ways = 0;
  for (let seed = 1; seed <= 25; seed++) {
    let state = seed * 7919;
    const random = () => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
    const hexes = new HexMapStore();
    // A river in the hills costs two hits in one hex: then two routes can cost
    // the same with a different number of rough hexes, and either is right
    const doubled = seed % 2 === 0;
    const terrains = ['plains', 'woods', 'farmland', 'hills', 'swamp', 'water'] as const;
    for (const island of [0, 1]) {
      for (let q = 0; q < 9; q++) {
        for (let r = 0; r < 7; r++) {
          if (random() < 0.12) continue;
          hexes.paint(island, q, r, pick(terrains), 0);
          const cell = hexes.get(island, q, r)!;
          cell.visited = random() < 0.6;
          cell.river = doubled && random() < 0.06;
          if (doubled && random() < 0.15) cell.riverEdges = [pick(COMPASS_DIRECTIONS)];
          if (doubled && random() < 0.1) cell.cliffEdges = [pick(COMPASS_DIRECTIONS)];
          if (random() < 0.1) cell.bridgeEdges = [pick(COMPASS_DIRECTIONS)];
          if (random() < 0.15) cell.blocked = [pick(COMPASS_DIRECTIONS)];
        }
      }
    }
    const spots = [0, 1].flatMap((i) => hexes.cellsOfIsland(i));
    for (let i = 0; i < 4; i++) {
      const start = pick(spots);
      const reach = hexes.reachFrom([{ hex: start, cost: 0 }]);
      for (const goal of spots) {
        const route = hexes.findRoute(start, goal);
        const got = reach.get(cellKey(goal.island, goal.q, goal.r));
        if (route) routes++;
        check(
          route ? !!got && Math.abs(got.cost - route.cost) < 1e-6 : !got,
          `A: seed ${seed}, hex ${start.q},${start.r} to ${goal.q},${goal.r}: ${got?.cost}, the route ${route?.cost}`
        );
      }
    }
    const towns = new TownMapStore();
    for (let t = 0; t < 7; t++) {
      const town = towns.createTown(`Town ${t}`);
      const rooms = Array.from({ length: 8 }, (_, i) => addRoom(towns, town, `Room ${i}`, i));
      // One-way links: the way there is not the way back
      for (const room of rooms) {
        if (random() < 0.85) room.links.e = pick(rooms).id;
        if (random() < 0.6) room.links.w = pick(rooms).id;
      }
      for (let d = 0; d < 3; d++) {
        const { island, q, r } = pick(spots);
        const key = hexAnchorKey(island, q, r);
        const room = pick(rooms);
        if (random() < 0.8) learnWay(town, key, room.id, 'out', 'out');
        if (random() < 0.8) learnWay(town, key, room.id, 'in', 'enter town');
      }
    }
    const all = [...towns.towns.values()];
    const from: JourneyPlace[] = all.map((t) => ({
      kind: 'room',
      pos: { townId: t.id, roomId: pick([...t.rooms.keys()]) },
    }));
    for (let i = 0; i < 3; i++) {
      const { island, q, r } = pick(spots);
      from.push({ kind: 'hex', hex: { island, q, r } as HexPos });
    }
    // Every other seed has portals (one way each: the way back is another)
    for (let i = 0; seed % 4 < 2 && i < 5; i++) {
      const [a, b] = [pick(all), pick(all)];
      towns.setPortalDest(
        { townId: a.id, roomId: pick([...a.rooms.keys()]) },
        i % 2 ? 'north' : null,
        { townId: b.id, roomId: pick([...b.rooms.keys()]) }
      );
    }
    const portals = towns.portalLinks();
    for (const place of from) {
      const distances = travelDistances(place, towns, hexes, portals);
      for (const town of all) {
        for (const id of town.rooms.keys()) {
          const plan = planJourney(
            place,
            { kind: 'room', townId: town.id, roomId: id },
            towns,
            hexes,
            portals
          );
          if (!('error' in plan) && plan.portals > 0) viaPortals++;
          const got = distances.get(town.id)?.get(id);
          compared++;
          if (!('error' in plan)) ways++;
          const same =
            'error' in plan
              ? got === undefined
              : got !== undefined &&
                (doubled ||
                  (got.rough === plan.rough &&
                    got.portals === plan.portals &&
                    got.hexes + got.rooms === plan.hexes + plan.rooms));
          check(
            same,
            `A: seed ${seed}, from ${JSON.stringify(place)} to ${town.name} room ${id}: ` +
              `${JSON.stringify(got)}, the plan ${JSON.stringify(plan)}`
          );
        }
      }
    }
  }
  check(routes > 1000, `A: routes compared (${routes})`);
  check(viaPortals > 100, `A: ways through portals (${viaPortals})`);
  check(ways > compared / 5 && ways < compared, `A: both kinds seen (${ways} of ${compared})`);
}

// --- B, C: the search -----------------------------------------------------------
{
  // Alder at hex 0, Barrow at 3, Cairn at 6, Dell nowhere known
  const hexes = new HexMapStore();
  for (let q = 0; q <= 6; q++) hexes.paint(0, q, 0, 'plains', 0);
  const towns = new TownMapStore();
  const build = (name: string, q: number | null, names: string[]) => {
    const town = towns.createTown(name);
    const rooms = names.map((n, i) => addRoom(towns, town, n, i));
    rooms.forEach((room, i) => {
      room.icon = null;
      if (i > 0) towns.link(town, rooms[i - 1], 'e', room);
    });
    if (q !== null) {
      learnWay(town, hexAnchorKey(0, q, 0), rooms[0].id, 'out', 'w');
      learnWay(town, hexAnchorKey(0, q, 0), rooms[0].id, 'in', 'enter town');
    }
    return { town, rooms };
  };
  const alder = build('Alder', 0, ['Gate', 'High Street', 'High Street', 'Riverbank Walk']);
  const barrow = build('Barrow', 3, ['Barrow', "Smith's Yard", 'Bank of Barrow']);
  const cairn = build('Cairn', 6, ['Gate', 'Sick Ward', 'High Street']);
  const dell = build('Dell', null, ['High Street', 'Alder Grove']);
  cairn.rooms[1].icon = 'healer';
  dell.rooms[0].visits = 50;

  const at = (place: JourneyPlace) => travelDistances(place, towns, hexes);
  const home = at({ kind: 'room', pos: { townId: alder.town.id, roomId: alder.rooms[0].id } });
  const find = (text: string, from: typeof home | null = home) =>
    searchRooms(text, towns, from).hits.map((h) =>
      h.kind === 'town' ? `[${h.name}]` : `${h.name} @${h.townName}`
    );
  const expect = (text: string, want: string[], from: typeof home | null = home) => {
    const got = find(text, from);
    check(
      JSON.stringify(got) === JSON.stringify(want),
      `"${text}" finds ${JSON.stringify(got)}, not ${JSON.stringify(want)}`
    );
  };

  expect('bank', ['Bank of Barrow @Barrow', 'Riverbank Walk @Alder']);
  expect('HEALER', ['Sick Ward @Cairn']);
  expect('smiths', ["Smith's Yard @Barrow"]);
  expect("smith's", ["Smith's Yard @Barrow"]);
  expect('street cairn', ['High Street @Cairn']);
  expect('the street in cairn', ['High Street @Cairn']);
  expect('cairn', ['[Cairn]']);
  expect('alder', ['[Alder]', 'Alder Grove @Dell']);
  expect('barrow', ['Barrow @Barrow', 'Bank of Barrow @Barrow']);
  expect('nowhere', []);
  expect('h', []);
  expect('  ', []);

  // Nearest first, the unknown way last
  expect('high street', ['High Street @Alder', 'High Street @Cairn', 'High Street @Dell']);
  const near6 = at({ kind: 'hex', hex: { island: 0, q: 6, r: 0 } });
  expect('high street', ['High Street @Cairn', 'High Street @Alder', 'High Street @Dell'], near6);
  expect('high street', ['High Street @Dell', 'High Street @Alder', 'High Street @Cairn'], null);

  const [first, second, third] = searchRooms('high street', towns, home).hits;
  check(
    first.roomIds.join() === `${alder.rooms[1].id},${alder.rooms[2].id}`,
    `C: one result for both, the nearest first (${first.roomIds})`
  );
  check(
    second.distance?.hexes === 6 && second.distance.rooms === 2,
    `C: how far it is (${JSON.stringify(second.distance)})`
  );
  check(third.distance === null, 'C: no known way');
  const place = searchRooms('cairn', towns, home).hits[0];
  check(place.roomIds.join() === `${cairn.rooms[0].id}`, 'C: a place is entered at its gate');
  check(!searchRooms('gate', towns, null).located, 'C: says that it does not know where you are');

  // Names of one's own, and favorites
  const mine = alder.rooms[2];
  towns.setRoomLabel(alder.town.id, mine.id, "  Mazorn's   room ");
  check(mine.label === "Mazorn's room" && mine.name === 'High Street', `C: named (${mine.label})`);
  expect('mazorns room', ["Mazorn's room @Alder"]);
  expect('high street', [
    "Mazorn's room @Alder",
    'High Street @Alder',
    'High Street @Cairn',
    'High Street @Dell',
  ]);
  const own = searchRooms('mazorn', towns, home).hits[0];
  check(
    own.gameName === 'High Street' && own.roomIds.join() === `${mine.id}`,
    `C: that room alone (${JSON.stringify(own)})`
  );
  cairn.rooms[2].icon = 'star';
  expect('', ["Mazorn's room @Alder", 'High Street @Cairn']);
  expect('favorite', ['High Street @Cairn']);
  const saved = TownMapStore.deserialize(JSON.parse(JSON.stringify(towns.serialize())));
  check(
    saved.get(alder.town.id)!.rooms.get(mine.id)!.label === "Mazorn's room",
    'C: the name is saved'
  );
  towns.setRoomLabel(alder.town.id, mine.id, ' ');
  cairn.rooms[2].icon = null;
  check(!('label' in mine) && find('').length === 0, 'C: and taken away');

  // Too many
  const names = Array.from({ length: 60 }, (_, i) => `Cell ${i}`);
  build('Eyrie', 2, names);
  const many = searchRooms('cell', towns, home);
  check(many.hits.length + many.more === 60 && many.more > 0, `C: counts the rest (${many.more})`);
  check(many.hits[0].name === 'Cell 0', 'C: and keeps the nearest');
}

if (failures > 0) process.exit(1);
console.log('test-room-search: all checks passed');
