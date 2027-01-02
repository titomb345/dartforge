/**
 * One map for every character (src/lib/sharedMap.ts) and the joining of
 * their old maps into it (src/lib/mapJoin.ts).
 *
 *  A. Hexes: a map that started elsewhere is laid over the base map by its
 *     terrain, or by the game's hex addresses; one that fits nowhere for
 *     certain stays an island; an island copied as it was fits at any size.
 *  B. Towns: a town both maps have becomes one, rooms only one map has are
 *     kept, a town only one has comes along; a field whose text changed is
 *     still the field; numbers from before a reboot do not keep a town
 *     apart; joining a map with a copy of itself adds nothing.
 *  C. Doorways, portals, notes and the character's position follow.
 *  D. The file: the biggest map is the base; the old files are never
 *     written; a second load joins nothing again, one walked on since is; a
 *     character who first logs in later is joined then; each character comes
 *     back to their own place, also after another one's walking changed the
 *     map; a load right after a save reads what it wrote.
 *  E. Two windows: the second one never writes the shared file; what it
 *     mapped joins at the first window's next load, once; it keeps its own
 *     map meanwhile; once it has the shared map to itself it reads what the
 *     other window wrote, not what it remembers.
 */
import { HexMapStore } from '../../src/lib/hexMap';
import type { HexTerrainType } from '../../src/lib/hexTerrainPatterns';
import { joinMaps, type MapStores } from '../../src/lib/mapJoin';
import {
  SHARED_MAP_FILE,
  SharedMapFile,
  lastSighting,
  mayHoldNewer,
} from '../../src/lib/sharedMap';
import { learnWay } from '../../src/lib/townDoorways';
import { TownMapStore, type Town, type TownRoom } from '../../src/lib/townMap';
import { parseTownExits, type TownDir, type TownRoomBlock } from '../../src/lib/townParser';

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures++;
  }
};

const block = (name: string, exits: string, text = `${name} is described at length here`) =>
  ({
    name,
    descFirst: `${text}.`,
    desc: `${text}.  It is bright.`,
    exits: parseTownExits(exits),
  }) as TownRoomBlock;

const TERRAINS: HexTerrainType[] = ['plains', 'woods', 'hills', 'swamp', 'farmland', 'mountains'];
/** One world: the terrain of any hex, the same whoever maps it */
const ground = (q: number, r: number): HexTerrainType => {
  let h = Math.imul(q * 374761393 + r * 668265263, 1274126177);
  h ^= h >>> 15;
  return TERRAINS[(h >>> 0) % TERRAINS.length];
};

/** A map of the world's hexes in a box, counted from (oq, or) */
function hexes(q0: number, q1: number, oq = 0, or = 0, size = 8): HexMapStore {
  const map = new HexMapStore();
  for (let q = q0; q <= q1; q++) {
    for (let r = 0; r < size; r++) map.paint(0, q - oq, r - or, ground(q, r), 1000);
  }
  return map;
}

const EXITS: Record<string, string> = {
  Gate: 'There are two exits: east and west.',
  Square: 'There are three exits: north, east and west.',
  Smithy: 'There is one obvious exit: south.',
  Field: 'There are two exits: east and west.',
  Barn: 'There is one obvious exit: east.',
};
const STREET: [string, TownDir, string][] = [
  ['Gate', 'w', 'Square'],
  ['Square', 'n', 'Smithy'],
  ['Square', 'w', 'Field'],
  ['Field', 'w', 'Barn'],
];
const VEC: Partial<Record<TownDir, [number, number]>> = { w: [-1, 0], n: [0, -1] };
const BACK: Partial<Record<TownDir, TownDir>> = { w: 'e', n: 's' };

/** The town of STREET as far as `rooms` goes, entered at its Gate */
function village(
  map: TownMapStore,
  rooms: string[],
  anchor: string,
  texts: Record<string, string> = {}
): Town {
  const town = map.createTown('Village');
  const at = new Map<string, TownRoom>();
  const add = (name: string, x: number, y: number) =>
    at.set(name, map.addRoom(town, block(name, EXITS[name], texts[name]), x, y, 0, 1000));
  add('Gate', 0, 0);
  for (const [from, dir, to] of STREET) {
    const a = at.get(from);
    if (!a || !rooms.includes(to)) continue;
    const [dx, dy] = VEC[dir]!;
    add(to, a.x + dx, a.y + dy);
    map.link(town, a, dir, at.get(to)!);
    map.link(town, at.get(to)!, BACK[dir]!, a);
  }
  town.entryRoomId = at.get('Gate')!.id;
  town.anchors[anchor] = town.entryRoomId;
  return town;
}

const ALL = ['Gate', 'Square', 'Smithy', 'Field', 'Barn'];
const names = (t: Town | undefined) => [...(t?.rooms.values() ?? [])].map((r) => r.name).sort();
const roomOf = (t: Town, name: string) => [...t.rooms.values()].find((r) => r.name === name)!;
const copy = (m: MapStores): MapStores => ({
  hex: HexMapStore.deserialize(JSON.parse(JSON.stringify(m.hex.serialize()))),
  town: TownMapStore.deserialize(JSON.parse(JSON.stringify(m.town.serialize()))),
});

// --- A: hexes ----------------------------------------------------------------------
{
  // Another starting point, half of it new ground
  const base = { hex: hexes(0, 11), town: new TownMapStore() };
  const other = { hex: hexes(5, 16, 7, 3), town: new TownMapStore() };
  other.hex.pos = { island: 0, q: 1, r: 1 }; // the world's (8, 4)
  other.hex.lastStep = 'n';
  const report = joinMaps(base, other, 'kit');
  check(report.hexesAdded === 5 * 8 && report.islandsApart === 0, `A: ${JSON.stringify(report)}`);
  check(base.hex.islandCount === 1 && base.hex.size === 17 * 8, 'A: one island');
  check(
    [...base.hex.allCells()].every((c) => c.terrain === ground(c.q, c.r)),
    'A: every hex where the world has it'
  );
  const place = base.hex.places.get('kit');
  check(
    place?.pos?.q === 8 && place.pos.r === 4 && place.pos.island === 0 && place.lastStep === 'n',
    `A: the position follows (${JSON.stringify(place)})`
  );

  // Too small to be certain by terrain: apart, unless addresses tell
  const small = () => hexes(3, 4, 40, 0, 3);
  const b2 = { hex: hexes(0, 11), town: new TownMapStore() };
  const apart = joinMaps(b2, { hex: small(), town: new TownMapStore() }, 'kit');
  check(apart.islandsApart === 1 && b2.hex.islandCount === 2, 'A: an unsure island stays apart');
  const b3 = { hex: hexes(0, 11), town: new TownMapStore() };
  const known = small();
  for (const [q, r, addr] of [
    [3, 0, 'aa'],
    [4, 1, 'bb'],
    [3, 2, 'cc'],
  ] as const) {
    b3.hex.setAddr(0, q, r, addr, 0);
    known.setAddr(0, q - 40, r, addr, 0);
  }
  joinMaps(b3, { hex: known, town: new TownMapStore() }, 'kit');
  check(b3.hex.islandCount === 1 && b3.hex.addrCount === 3, 'A: by the hex addresses');
  const b4 = { hex: hexes(0, 2, 0, 0, 3), town: new TownMapStore() };
  joinMaps(b4, copy(b4), 'kit');
  check(b4.hex.islandCount === 1 && b4.hex.size === 9, 'A: a copied island fits at any size');

  // A piece of one or two hexes, walked on in a second window since it was
  // copied: known by the hex untouched since
  const b6 = { hex: hexes(0, 11), town: new TownMapStore() };
  const piece = b6.hex.adopt(hexes(500, 502, 500, 0, 1).cellsOfIsland(0), []);
  const window2 = copy(b6);
  window2.hex.paint(piece, 3, 0, 'hills', 9000);
  const visits = () => [...b6.hex.allCells()].map((c) => c.visitCount).join();
  const visitsBefore = visits();
  for (let i = 0; i < 2; i++) joinMaps(b6, copy(window2), 'kit');
  check(
    b6.hex.islandCount === 2 && b6.hex.size === window2.hex.size,
    `A: a small piece that grew is no new one (${b6.hex.islandCount}, ${b6.hex.size})`
  );
  check(visits().startsWith(visitsBefore), 'A: visits are not added up');

  // Another world altogether
  const b5 = { hex: hexes(0, 11), town: new TownMapStore() };
  joinMaps(b5, { hex: hexes(500, 511, 500), town: new TownMapStore() }, 'kit');
  check(b5.hex.islandCount === 2, 'A: ground that differs is never joined');
}

// --- B, C: towns ---------------------------------------------------------------------
{
  const base = { hex: hexes(0, 11), town: new TownMapStore() };
  const mine = village(base.town, ['Square', 'Smithy'], '0:2,2');
  mine.name = 'Alder';
  roomOf(mine, 'Smithy').notes = 'cheap nails';
  const other = { hex: hexes(0, 11, 2, 0), town: new TownMapStore() };
  const theirs = village(other.town, ['Square', 'Field', 'Barn'], '0:0,2');
  learnWay(theirs, '0:0,2', theirs.entryRoomId!, 'in', 'enter town');
  roomOf(theirs, 'Square').notes = 'crier at noon';
  const far = other.town.createTown('Mill');
  const mill = other.town.addRoom(far, block('Mill', EXITS.Barn), 0, 0, 0, 1000);
  far.anchors['0:5,5'] = mill.id;
  other.town.setPortalDest({ townId: far.id, roomId: mill.id }, 'north', {
    townId: theirs.id,
    roomId: roomOf(theirs, 'Barn').id,
  });
  other.town.pos = { townId: theirs.id, roomId: roomOf(theirs, 'Barn').id };
  const report = joinMaps(base, other, 'kit');
  check(
    base.town.towns.size === 2 && names(mine).join() === [...ALL].sort().join(),
    `B: one village with every room (${names(mine)}; ${JSON.stringify(report)})`
  );
  check(
    mine.name === 'Alder' && report.townsAdded.join() === 'Mill',
    'B: the name stays, Mill new'
  );
  check(roomOf(mine, 'Field').links.e === roomOf(mine, 'Square').id, 'B: linked where it belongs');
  const newMill = [...base.town.towns.values()].find((t) => t.name === 'Mill')!;
  check(
    newMill.anchors['0:7,5'] === mill.id,
    `C: doorways move (${JSON.stringify(newMill.anchors)})`
  );
  check(mine.ways?.[0].hex === '0:2,2' && mine.ways[0].in?.cmd === 'enter town', 'C: ways too');
  check(
    roomOf(mine, 'Smithy').notes === 'cheap nails' && roomOf(mine, 'Square').notes !== '',
    'C: notes of both'
  );
  const barn = { townId: mine.id, roomId: roomOf(mine, 'Barn').id };
  check(
    JSON.stringify(base.town.places.get('kit')?.pos) === JSON.stringify(barn) &&
      JSON.stringify(base.town.getPortalDest({ townId: newMill.id, roomId: mill.id }, 'north')) ===
        JSON.stringify(barn),
    'C: the position and the portal lead to the joined rooms'
  );

  // What the player did to the towns in a second window
  const second = copy(base);
  const theirsNow = second.town.get(mine.id)!;
  const cells = new Map([...theirsNow.rooms.keys()].map((id, i) => [id, { x: i, y: 9 }]));
  second.town.setLayout(mine.id, cells);
  second.town.renameTown(mine.id, 'Birch');
  second.town.setRoomIcon(mine.id, roomOf(theirsNow, 'Smithy').id, 'none');
  const visits = [...mine.rooms.values()].map((r) => r.visits).join();
  joinMaps(base, second, 'kit');
  check(
    mine.name === 'Birch' &&
      JSON.stringify([...(mine.layout ?? [])]) === JSON.stringify([...cells]) &&
      roomOf(mine, 'Smithy').icon === 'none',
    `B: a second window's name, arrangement and icons (${mine.name}, ${mine.layout?.size})`
  );
  check([...mine.rooms.values()].map((r) => r.visits).join() === visits, 'B: visits stay');
  const old = copy(base);
  old.town.get(mine.id)!.namedAt = 1;
  old.town.get(mine.id)!.name = 'Older';
  joinMaps(base, old, 'kit');
  check(mine.name === 'Birch', 'B: the name given last holds');

  // Joined with a copy of itself: nothing new
  const before = [...base.town.towns.values()].map((t) => t.rooms.size).join();
  const again = joinMaps(base, copy(base), 'kit');
  check(
    again.roomsAdded + again.hexesAdded + again.townsAdded.length === 0 &&
      [...base.town.towns.values()].map((t) => t.rooms.size).join() === before,
    `B: a copy adds nothing (${JSON.stringify(again)})`
  );
}
{
  // The field grew, and one of the maps is from before a reboot
  const base = { hex: hexes(0, 11), town: new TownMapStore() };
  const mine = village(base.town, ALL, '0:2,2', {
    Field: 'This is a field that is full of plants',
  });
  const other = { hex: hexes(0, 11), town: new TownMapStore() };
  const theirs = village(other.town, ALL, '0:2,2', { Field: 'This is a field that is half full' });
  for (const n of ALL) {
    roomOf(mine, n).num = `new-${n}`;
    roomOf(theirs, n).num = `old-${n}`;
  }
  joinMaps(base, other, 'kit');
  check(
    base.town.towns.size === 1 && names(mine).length === 5,
    `B: changed text and numbers, still one village (${base.town.towns.size}, ${names(mine)})`
  );
  check(roomOf(mine, 'Barn').num === 'new-Barn', "B: the base map's numbers stay");
}

// --- D: the file -----------------------------------------------------------------------
{
  const disk = new Map<string, Record<string, unknown>>();
  const written = new Set<string>();
  const echoes: string[] = [];
  const store = {
    get: async <T>(f: string, k: string) => (disk.get(f)?.[k] ?? null) as T | null,
    // (Slower than a read: a load must wait for it)
    set: async (f: string, k: string, v: unknown) => {
      await new Promise((r) => setTimeout(r, 5));
      written.add(f);
      disk.set(f, { ...disk.get(f), [k]: JSON.parse(JSON.stringify(v)) });
    },
    readText: async (f: string) => (disk.has(f) ? JSON.stringify(disk.get(f)) : null),
  };
  const put = (name: string, m: MapStores) =>
    disk.set(`map-${name}.json`, { mapData: m.hex.serialize(), townData: m.town.serialize() });
  const own = (rooms: string[], q1: number, at: string): MapStores => {
    const m = { hex: hexes(0, q1), town: new TownMapStore() };
    const t = village(m.town, rooms, '0:2,2');
    m.town.pos = { townId: t.id, roomId: roomOf(t, at).id };
    m.hex.pos = { island: 0, q: 2, r: 2 };
    return m;
  };
  const kit = own(['Square', 'Field', 'Barn'], 7, 'Barn');
  put('kit', kit);
  const ash = own(['Square', 'Smithy'], 11, 'Smithy');
  [...ash.town.towns.values()][0].name = 'Alder';
  put('ash', ash);
  disk.set('settings.json', { autoLoginNames: ['Ash', null] });
  const oldFiles = JSON.stringify([disk.get('map-kit.json'), disk.get('map-ash.json')]);
  /** The app starts again: what the last run wrote is on disk */
  const restart = async () => {
    await new Promise((r) => setTimeout(r, 20));
    return open();
  };
  const open = () =>
    new SharedMapFile(
      () => store,
      (m) => echoes.push(m)
    );
  const standing = (m: MapStores) => m.town.room(m.town.pos)?.name;
  const only = (m: MapStores) => [...m.town.towns.values()][0];

  // The smaller map's owner logs in first
  let file = open();
  let map = await file.load('Kit');
  check(
    map.town.towns.size === 1 && only(map).name === 'Alder' && names(only(map)).length === 5,
    `D: both maps in one, the bigger one's name (${only(map).name}, ${names(only(map))})`
  );
  check(standing(map) === 'Barn' && map.hex.pos?.q === 2, `D: Kit in the Barn (${standing(map)})`);
  check(echoes.length === 1 && echoes[0].includes("Kit's map"), `D: said once (${echoes})`);

  // Ash next: their own place; nothing is joined twice
  map = await file.load('Ash');
  check(
    standing(map) === 'Smithy' && echoes.length === 1,
    `D: Ash in the Smithy (${standing(map)})`
  );
  // Ash walks, and the map changes under Kit: the Barn is folded into a copy
  const town = only(map);
  const barn = roomOf(town, 'Barn');
  const twin = map.town.addRoom(town, block('Barn', EXITS.Barn), 9, 9, 0, 2000);
  map.town.fuseRooms(town, barn.id, twin.id, { byHand: true, alone: true });
  map.town.pos = { townId: town.id, roomId: roomOf(town, 'Square').id };
  file.save('Ash', map);
  map = await file.load('Kit'); // at once: the save is still on its way
  check(map.town.pos?.roomId === twin.id, `D: Kit's place follows the fold (${standing(map)})`);
  map = await (await restart()).load('Ash'); // the next run of the app
  check(standing(map) === 'Square', `D: Ash comes back to the Square (${standing(map)})`);

  // A character nobody set up logs in later
  const fen = own(ALL, 11, 'Field');
  const hut = fen.town.createTown('Hut');
  fen.town.addRoom(hut, block('Hut', EXITS.Barn), 0, 0, 0, 1000);
  put('fen', fen);
  file = open();
  map = await file.load('Fen');
  check(map.town.towns.size === 2 && standing(map) === 'Field', `D: Fen joins (${standing(map)})`);
  // A new character: the whole map, nowhere yet
  map = await file.load('Newt');
  check(
    map.town.towns.size === 2 && !map.town.pos && !map.hex.pos,
    'D: a new character has it too'
  );

  check(
    JSON.stringify([disk.get('map-kit.json'), disk.get('map-ash.json')]) === oldFiles &&
      [...written].join() === SHARED_MAP_FILE,
    `D: only the shared file is written (${[...written]})`
  );

  // An older DartForge walked on in Kit's own map
  const said = echoes.length;
  const inn = kit.town.createTown('Inn');
  const taproom = kit.town.addRoom(inn, block('Taproom', EXITS.Barn), 0, 0, 0, 5000);
  kit.town.pos = { townId: inn.id, roomId: taproom.id };
  put('kit', kit);
  check(lastSighting(kit) === 5000, 'D: newer than when it was joined');
  map = await (await restart()).load('Kit');
  check(
    standing(map) === 'Taproom' && map.town.towns.size === 3 && echoes.length === said + 1,
    `D: joined again (${standing(map)}, ${[...map.town.towns.values()].map((t) => t.name)})`
  );
  map = await (await restart()).load('Kit');
  check(echoes.length === said + 1, 'D: and only once');

  // A superseded load joins nothing and writes nothing
  put('late', own(ALL, 11, 'Barn'));
  const shared = JSON.stringify(disk.get(SHARED_MAP_FILE));
  await (await restart()).load('Late', () => true);
  check(
    JSON.stringify(disk.get(SHARED_MAP_FILE)) === shared,
    'D: a superseded load writes nothing'
  );

  // A damaged old file is left for another time
  const broken = { ...store, readText: async () => '{"mapData":' };
  map = await new SharedMapFile(
    () => broken,
    () => {}
  ).load('Late');
  const have = [...map.town.towns.values()].map((t) => t.name);
  check(
    map.joined.late === undefined && have.length === 3,
    `D: a damaged file is not joined (${JSON.stringify(map.joined)}, ${have})`
  );
}

// --- E: two windows ----------------------------------------------------------------------
{
  const disk = new Map<string, Record<string, unknown>>([
    ['settings.json', { autoLoginNames: ['Kit', 'Ash'] }],
  ]);
  /** A window's store: reads each file from disk once (as DataFileCache) */
  const openWindow = () => {
    const cache = new Map<string, Record<string, unknown>>();
    const written = new Set<string>();
    const file = (f: string) => {
      if (!cache.has(f)) cache.set(f, structuredClone(disk.get(f) ?? {}));
      return cache.get(f)!;
    };
    const store = {
      get: async <T>(f: string, k: string) => (file(f)[k] ?? null) as T | null,
      set: async (f: string, k: string, v: unknown) => {
        file(f)[k] = JSON.parse(JSON.stringify(v));
        disk.set(f, structuredClone(file(f)));
        written.add(f);
      },
      readText: async (f: string) => (disk.has(f) ? JSON.stringify(disk.get(f)) : null),
    };
    return { store, written };
  };
  let holder = 'one';
  const said: string[] = [];
  const open = (name: string) => {
    const w = openWindow();
    const file = new SharedMapFile(
      () => w.store,
      (m) => said.push(`${name}: ${m}`),
      async () => holder === name
    );
    return { ...w, file };
  };
  const settle = () => new Promise((r) => setTimeout(r, 10));
  const only = (m: MapStores) => [...m.town.towns.values()][0];
  const places = (m: MapStores) => [...m.town.towns.values()].map((t) => t.name).sort();
  const addPlace = (m: MapStores, name: string, at: number) => {
    const t = m.town.createTown(name);
    const r = m.town.addRoom(t, block(name, EXITS.Barn), 0, 0, 0, at);
    m.town.pos = { townId: t.id, roomId: r.id };
  };

  const one = open('one');
  const kit = await one.file.load('Kit');
  for (const c of hexes(0, 11).allCells()) kit.hex.paint(0, c.q, c.r, c.terrain, 1000);
  village(kit.town, ALL, '0:2,2');
  one.file.save('Kit', kit);
  await settle();

  const two = open('two');
  let ash = await two.file.load('Ash');
  check(names(only(ash)).length === 5, 'E: the second window starts from the shared map');
  check(said.length === 1 && said[0].startsWith('two: '), `E: and says so once (${said})`);
  // Both map on
  addPlace(ash, 'Inn', 5000);
  two.file.save('Ash', ash);
  addPlace(kit, 'Mill', 6000);
  one.file.save('Kit', kit);
  await settle();
  check(!two.written.has(SHARED_MAP_FILE), `E: never the shared file (${[...two.written]})`);
  const shared = TownMapStore.deserialize(disk.get(SHARED_MAP_FILE)?.townData);
  check([...shared.towns.values()].length === 2, "E: the first window's map is whole");

  // The second one logs in again: its own additions and the first one's
  ash = await two.file.load('Ash');
  check(places(ash).join() === 'Inn,Mill,Village', `E: both in the second (${places(ash)})`);
  check(ash.town.room(ash.town.pos)?.name === 'Inn', 'E: standing where it was');
  check(said.length === 1, `E: nothing more to say (${said})`);

  // The first one's next login takes them in, once
  const again = await one.file.load('Kit');
  await settle();
  check(places(again).join() === 'Inn,Mill,Village', `E: joined (${places(again)})`);
  check(again.town.room(again.town.pos)?.name === 'Mill', 'E: Kit still in the Mill');
  check(said.length === 2 && said[1].includes('Ash'), `E: told (${said})`);
  await one.file.load('Kit');
  check(said.length === 2, 'E: once');

  // The first window closes; the second one has the map now
  const last = await one.file.load('Kit');
  addPlace(last, 'Pier', 7000);
  one.file.save('Kit', last);
  await settle();
  holder = 'two';
  const taken = await two.file.load('Ash');
  await settle();
  check(
    places(taken).join() === 'Inn,Mill,Pier,Village' && names(only(taken)).length === 5,
    `E: what the first one wrote last is there (${places(taken)})`
  );
  addPlace(taken, 'Ferry', 8000);
  two.file.save('Ash', taken);
  await settle();
  const end = await open('two').file.load('Kit');
  check(
    places(end).join() === 'Ferry,Inn,Mill,Pier,Village' &&
      end.town.room(end.town.pos)?.name === 'Pier',
    `E: and it writes the shared file (${places(end)})`
  );
}

// Whether an old file has anything new is told from its text
{
  const map = { hex: hexes(0, 2), town: new TownMapStore() };
  map.hex.setNotes(0, 0, 0, 'he wrote "lastSeen":9999999');
  const cell = [...map.hex.allCells()][5];
  cell.lastSeen = 123456;
  const said = {
    mapData: map.hex.serialize(),
    townData: { towns: [{ rooms: [{ lastSeen: 9 }] }] },
  };
  const newest = lastSighting(map);
  check(newest === 123456 && JSON.stringify(said).includes('9999999'), 'the newest hex counts');
  for (const text of [JSON.stringify(said), JSON.stringify(said, null, 2)]) {
    check(mayHoldNewer(text, newest - 1) && mayHoldNewer(text, 0), 'something newer is found');
    check(!mayHoldNewer(text, newest), 'nothing newer, whatever a note says');
  }
  check(!mayHoldNewer('{"mapData":{"cells":{}}}', 0), 'an empty map has nothing');
}

if (failures > 0) process.exit(1);
console.log('test-shared-map: all checks passed');
