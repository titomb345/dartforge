/**
 * Regression test: the game's room numbers in the town map (GMCP Room.Info,
 * TownLocalizer.onRoomInfo and TownMapStore.fuseRooms).
 *  1. a room takes its number, and the next message confirms it
 *  2. a copy in another link component is folded into the original: the
 *     smaller part moves onto the larger, with its neighbors' copies
 *  3. a copy far away in the same component is folded room by room, with
 *     the copy of its neighbor (lockstep), and every link follows
 *  4. look-alike neighbors (a street of "Onyx Street" rooms) are never
 *     folded: the position moves to the numbered one
 *  5. a room whose number is still the game's, and another number comes:
 *     the engine is in the wrong room
 *  6. saved numbers and a reboot: a different number proves nothing until
 *     the session tells the eras apart; a saved number coming back means
 *     the map's numbers hold, two rooms with new numbers and none with its
 *     old one mean the game renumbered them
 *  7. a number on a room of another name was put there wrongly: it goes
 *  8. a lost engine is placed by the number
 *  9. numbers persist, and refuse merges between differently numbered rooms
 * 10. fuseRooms carries anchors, the entry room, the position, the
 *     teleport return and portal memory to the room it keeps
 */
import { TownMapStore, type Town, type TownRoom } from '../../src/lib/townMap';
import { TownLocalizer } from '../../src/lib/townLocalizer';
import { parseTownExits, type TownDir, type TownRoomBlock } from '../../src/lib/townParser';
import { parseRoomInfo, type GmcpRoomInfo } from '../../src/lib/gmcpRoom';

const WORDS: Record<string, string> = {
  n: 'north',
  s: 'south',
  e: 'east',
  w: 'west',
  u: 'up',
  d: 'down',
};
const REV: Record<string, TownDir> = { n: 's', s: 'n', e: 'w', w: 'e', u: 'd', d: 'u' };

let failed = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    failed++;
    console.error(`FAIL: ${msg}`);
  } else console.log(`ok   ${msg}`);
};

function block(name: string, dirs: TownDir[], desc?: string): TownRoomBlock {
  const text =
    desc ??
    `This is the ${name.toLowerCase()}, a place with plenty of distinctive prose for comparison.`;
  const list =
    dirs.length === 1
      ? `There is one obvious exit: ${WORDS[dirs[0]]}.`
      : `There are exits: ${dirs.map((d) => WORDS[d]).join(', ')}.`;
  return { name, descFirst: text.slice(0, 80), desc: text, exits: parseTownExits(list) };
}

/** The Room.Info the game sends for a town room */
function info(name: string, dirs: TownDir[], num: string): GmcpRoomInfo {
  const exits: Record<string, string> = {};
  for (const d of dirs) exits[WORDS[d]] = '';
  return parseRoomInfo(
    JSON.stringify({ exits, area: 'nonhex', name: `${name}: a place \n< ${dirs.join(' ')} >`, num })
  )!;
}

type Spec = [string, number, number, number, TownDir[], string?];

/** Rooms at explicit coordinates, wired with symmetric links */
function build(
  store: TownMapStore,
  town: Town,
  rooms: Spec[],
  links: [number, TownDir, number][]
): TownRoom[] {
  const out = rooms.map(([name, x, y, z, dirs, desc]) =>
    store.addRoom(town, block(name, dirs, desc), x, y, z, 0)
  );
  for (const [a, d, b] of links) {
    out[a].links[d] = out[b].id;
    out[b].links[REV[d]] = out[a].id;
  }
  return out;
}

/** A localizer standing in `room` (a block of it resumes the saved position) */
function standIn(store: TownMapStore, town: Town, room: TownRoom): TownLocalizer {
  const loc = new TownLocalizer(store);
  store.pos = { townId: town.id, roomId: room.id };
  loc.onLogin();
  loc.onRoomBlock(block(room.name, room.exits), null, 1000);
  return loc;
}

const at = (store: TownMapStore) => store.room(store.pos);

// 1. Stamp, then confirm
{
  const store = new TownMapStore();
  const loc = new TownLocalizer(store);
  let t = 1000;
  const go = (cmd: string | null, b: TownRoomBlock) => {
    if (cmd) loc.trackCommand(cmd, (t += 100));
    return loc.onRoomBlock(b, null, (t += 1000));
  };
  go(null, block('Gate', ['e']));
  check(
    loc.onRoomInfo(info('Gate', ['e'], 'g1')).kind === 'stamped',
    'stamp: a room takes its number'
  );
  check(at(store)?.num === 'g1', 'stamp: the number is on the room');
  go('e', block('Square', ['e', 'w']));
  loc.onRoomInfo(info('Square', ['e', 'w'], 's1'));
  go('w', block('Gate', ['e']));
  check(
    loc.onRoomInfo(info('Gate', ['e'], 'g1')).kind === 'confirmed',
    'stamp: a revisit confirms it'
  );
  const hexRi = parseRoomInfo(
    JSON.stringify({ exits: { north: 'abc' }, area: '', name: 'farmland', num: 'h1' })
  )!;
  check(loc.onRoomInfo(hexRi).kind === 'ignored', 'stamp: a hex message is not for the town map');
}

// 2. A copy in another component: the smaller part moves onto the larger
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const main = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Square', 1, 0, 0, ['e', 'w']],
      ['Quay', 2, 0, 0, ['e', 'w']],
      ['Pier', 3, 0, 0, ['w']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [2, 'e', 3],
    ]
  );
  // A floater the engine grew from an unexplained arrival
  const copy = build(
    store,
    town,
    [
      ['Square', 10, 5, 0, ['e', 'w']],
      ['Quay', 11, 5, 0, ['e', 'w']],
    ],
    [[0, 'e', 1]]
  );
  main[1].num = 'sq';
  const loc = standIn(store, town, copy[0]);
  const res = loc.onRoomInfo(info('Square', ['e', 'w'], 'sq'));
  check(res.kind === 'fused', `component: the copy is folded (${res.kind})`);
  check(town.rooms.size === 4, `component: only the original rooms remain (${town.rooms.size})`);
  check(
    !town.rooms.has(copy[0].id) && !town.rooms.has(copy[1].id),
    'component: the copy and its neighbor copy are gone'
  );
  check(store.pos?.roomId === main[1].id, 'component: the player is in the original');
  check(main[1].num === 'sq', 'component: the original keeps the number');
  check((res.folded ?? 0) >= 2, `component: both copies counted (${res.folded})`);
}

// 2b. The original is the smaller part: it moves onto the copy's frame
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const lone = build(store, town, [['Square', 0, 0, 0, ['e', 'w']]], []);
  const big = build(
    store,
    town,
    [
      ['Gate', 10, 0, 0, ['e']],
      ['Square', 11, 0, 0, ['e', 'w']],
      ['Quay', 12, 0, 0, ['w']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
    ]
  );
  lone[0].num = 'sq';
  const loc = standIn(store, town, big[1]);
  const res = loc.onRoomInfo(info('Square', ['e', 'w'], 'sq'));
  check(res.kind === 'fused', 'larger: folded');
  check(
    town.rooms.has(big[1].id) && !town.rooms.has(lone[0].id),
    'larger: the larger part stays, the lone numbered room joins it'
  );
  check(big[1].num === 'sq', 'larger: the number goes to the room kept');
  check(store.pos?.roomId === big[1].id, 'larger: the player stays put');
}

// 3. A copy far away in the same component: folded with its neighbor's copy
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']], // 0
      ['Road', 1, 0, 0, ['e', 'w']], // 1
      ['Lane', 2, 0, 0, ['e', 'w']], // 2
      ['Market', 3, 0, 0, ['e', 'w', 'n']], // 3 original
      ['Stall', 3, -1, 0, ['s']], // 4 original's neighbor
      ['Alley', 4, 0, 0, ['e', 'w']], // 5
      ['Path', 5, 0, 0, ['e', 'w']], // 6
      ['Track', 6, 0, 0, ['e', 'w']], // 7
      ['Market', 7, 0, 0, ['w', 'n']], // 8 copy
      ['Stall', 7, -1, 0, ['s']], // 9 copy's neighbor
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [2, 'e', 3],
      [3, 'n', 4],
      [3, 'e', 5],
      [5, 'e', 6],
      [6, 'e', 7],
      [7, 'e', 8],
      [8, 'n', 9],
    ]
  );
  r[3].num = 'mk';
  r[3].visits = 5;
  const loc = standIn(store, town, r[8]);
  const res = loc.onRoomInfo(info('Market', ['w', 'n'], 'mk'));
  check(res.kind === 'fused', `lockstep: folded (${res.kind})`);
  check(!town.rooms.has(r[8].id) && !town.rooms.has(r[9].id), 'lockstep: both copies are gone');
  check(r[7].links.e === r[3].id, 'lockstep: the link into the copy now leads to the original');
  check(r[3].links.n === r[4].id, "lockstep: the original's neighbor stays its neighbor");
  check(store.pos?.roomId === r[3].id, 'lockstep: the player is in the original');
  check(res.folded === 2, `lockstep: two rooms folded (${res.folded})`);
  check(town.grid.size === town.rooms.size, 'lockstep: the grid matches the rooms');
}

// 4. Look-alike neighbors are never folded
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Onyx Street', 1, 0, 0, ['e', 'w']],
      ['Onyx Street', 2, 0, 0, ['e', 'w']],
      ['Onyx Street', 3, 0, 0, ['w']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [2, 'e', 3],
    ]
  );
  r[2].num = 'o2';
  const loc = standIn(store, town, r[1]);
  const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o2'));
  check(res.kind === 'moved', `twins: the position moves (${res.kind})`);
  check(town.rooms.size === 4, 'twins: no room folded');
  check(store.pos?.roomId === r[2].id, 'twins: the player is in the numbered one');
  check(r[1].num === undefined, 'twins: the other keeps no number');
}

// 4b. The link the wrong guess followed is re-pointed
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 1, 0, ['e', 'n']],
      ['Onyx Street', 1, 0, 0, ['e', 'w']],
      ['Onyx Street', 2, 0, 0, ['e', 'w']],
      ['Onyx Street', 3, 0, 0, ['w']],
    ],
    [
      [1, 'e', 2],
      [2, 'e', 3],
    ]
  );
  // A wrong link from an earlier guess: Gate's north exit really leads to
  // the middle of the street
  r[0].links.n = r[1].id;
  r[0].links.e = r[3].id;
  r[2].num = 'o2';
  const loc = standIn(store, town, r[0]);
  loc.trackCommand('n', 2000);
  const arrived = loc.onRoomBlock(block('Onyx Street', ['e', 'w']), null, 3000);
  check(arrived.pos?.roomId === r[1].id, 're-point: the engine follows the old link');
  const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o2'));
  check(res.kind === 'moved' && store.pos?.roomId === r[2].id, `re-point: moved (${res.kind})`);
  check(r[0].links.n === r[2].id, 're-point: the move that led in now leads to the numbered room');
  check(r[0].links.e === r[3].id, 're-point: other links untouched');
  check(town.rooms.size === 4, 're-point: nothing folded');
}

// 5. A current number that differs: the engine is in the wrong room
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Onyx Street', 0, 0, 0, ['e']],
      ['Onyx Street', 1, 0, 0, ['e', 'w']],
    ],
    [[0, 'e', 1]]
  );
  const loc = standIn(store, town, r[1]);
  loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'b')); // stamps r[1] this session
  r[0].num = 'a';
  const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'a'));
  check(res.kind === 'moved' && store.pos?.roomId === r[0].id, `current: moved (${res.kind})`);
  const none = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'zzz'));
  check(none.kind === 'mismatch', 'current: an unknown number changes nothing');
  check(r[0].num === 'a', 'current: the room keeps its number');
}

// 6. Saved numbers across sessions
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Square', 1, 0, 0, ['e', 'w']],
      ['Quay', 2, 0, 0, ['w']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
    ]
  );
  r[0].num = 'g-old';
  r[1].num = 's-old';
  r[2].num = 'q-old';
  const saved = JSON.parse(JSON.stringify(store.serialize()));
  // A session after the game renumbered everything
  {
    const s2 = TownMapStore.deserialize(JSON.parse(JSON.stringify(saved)));
    const t2 = s2.get(town.id)!;
    const loc = standIn(s2, t2, t2.rooms.get(r[0].id)!);
    let t = 5000;
    const first = loc.onRoomInfo(info('Gate', ['e'], 'g-new'));
    check(first.kind === 'mismatch', `era: one new number proves nothing (${first.kind})`);
    check(t2.rooms.get(r[0].id)!.num === 'g-old', 'era: the saved number stays for now');
    loc.trackCommand('e', (t += 100));
    loc.onRoomBlock(block('Square', ['e', 'w']), null, (t += 1000));
    const second = loc.onRoomInfo(info('Square', ['e', 'w'], 's-new'));
    check(second.kind === 'stamped', `era: a second room renumbered: a new era (${second.kind})`);
    loc.trackCommand('w', (t += 100));
    loc.onRoomBlock(block('Gate', ['e']), null, (t += 1000));
    const third = loc.onRoomInfo(info('Gate', ['e'], 'g-new'));
    check(
      third.kind === 'stamped' && t2.rooms.get(r[0].id)!.num === 'g-new',
      'era: in the new era every room takes its new number'
    );
  }
  // A session where the numbers still hold
  {
    const s3 = TownMapStore.deserialize(JSON.parse(JSON.stringify(saved)));
    const t3 = s3.get(town.id)!;
    const loc = standIn(s3, t3, t3.rooms.get(r[0].id)!);
    const back = loc.onRoomInfo(info('Gate', ['e'], 'g-old'));
    check(back.kind === 'confirmed', 'same era: a saved number came back');
    let t = 5000;
    loc.trackCommand('e', (t += 100));
    loc.onRoomBlock(block('Square', ['e', 'w']), null, (t += 1000));
    const odd = loc.onRoomInfo(info('Square', ['e', 'w'], 'other'));
    check(
      odd.kind === 'mismatch' && t3.rooms.get(r[1].id)!.num === 's-old',
      'same era: a different number means another room, not a new number'
    );
    loc.trackCommand('e', (t += 100));
    loc.onRoomBlock(block('Quay', ['w']), null, (t += 1000));
    const odd2 = loc.onRoomInfo(info('Quay', ['w'], 'other2'));
    check(
      odd2.kind === 'mismatch' && t3.rooms.get(r[2].id)!.num === 'q-old',
      'same era: however many differ, the saved numbers hold'
    );
  }
}

// 7. A number on a room of another name goes
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Square', 1, 0, 0, ['w']],
    ],
    [[0, 'e', 1]]
  );
  r[0].num = 'x';
  const loc = standIn(store, town, r[1]);
  const res = loc.onRoomInfo(info('Square', ['w'], 'x'));
  check(res.kind === 'stamped', `wrong name: the room here takes the number (${res.kind})`);
  check(r[0].num === undefined && r[1].num === 'x', 'wrong name: the misplaced number is gone');
}

// 8. A lost engine is placed by the number
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Square', 1, 0, 0, ['w']],
    ],
    [[0, 'e', 1]]
  );
  r[1].num = 'sq';
  const loc = standIn(store, town, r[0]);
  loc.lost = true;
  const res = loc.onRoomInfo(info('Square', ['w'], 'sq'));
  check(res.kind === 'relocalized', `lost: placed (${res.kind})`);
  check(store.pos?.roomId === r[1].id && !loc.lost, 'lost: found again');
}

// 9. Persistence and merge guards
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Square', 1, 0, 0, ['w']],
    ],
    [[0, 'e', 1]]
  );
  r[1].num = 'sq';
  const data = JSON.parse(JSON.stringify(store.serialize())) as {
    towns: { rooms: { id: number; num?: unknown }[] }[];
  };
  data.towns[0].rooms[0].num = 42; // not a number the game sends
  const back = TownMapStore.deserialize(data);
  const bt = back.get(town.id)!;
  check(bt.rooms.get(r[1].id)!.num === 'sq', 'persist: the number survives a save');
  check(bt.rooms.get(r[0].id)!.num === undefined, 'persist: a malformed number is dropped');
  check(back.findRoomsByNum('sq').length === 1, 'persist: found by number');

  // Two components that look alike but carry different numbers never merge
  const s2 = new TownMapStore();
  const t2 = s2.createTown('Gate');
  const a = build(
    s2,
    t2,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Square', 1, 0, 0, ['e', 'w']],
      ['Quay', 2, 0, 0, ['w']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
    ]
  );
  const b = build(
    s2,
    t2,
    [
      ['Gate', 10, 0, 0, ['e']],
      ['Square', 11, 0, 0, ['e', 'w']],
      ['Quay', 12, 0, 0, ['w']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
    ]
  );
  a[1].num = 'one';
  b[1].num = 'two';
  check(s2.mergeTowns(t2, b[1].id, t2, a[1].id) === null, 'guard: seeds with different numbers');
  a[1].num = undefined;
  b[1].num = undefined;
  a[2].num = 'q1';
  b[2].num = 'q2';
  check(
    s2.mergeTowns(t2, b[1].id, t2, a[1].id) === null,
    'guard: a pair down the lockstep walk with different numbers'
  );
  check(
    s2.fuseRooms(t2, b[2].id, a[2].id) === 0,
    'guard: fuseRooms refuses rooms with different numbers'
  );
}

// 10. fuseRooms bookkeeping
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Hall', 1, 0, 0, ['e', 'w']],
      ['Court', 2, 0, 0, ['e', 'w']],
      ['Yard', 3, 0, 0, ['e', 'w']],
      ['Path', 4, 0, 0, ['e', 'w']],
      ['Hall', 5, 0, 0, ['w']], // copy of r[1]
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [2, 'e', 3],
      [3, 'e', 4],
      [4, 'e', 5],
    ]
  );
  r[5].notes = 'the copy had a note';
  r[5].portal = true;
  store.setAnchor(town, '0:3,4', r[5].id);
  town.entryRoomId = r[5].id;
  store.pos = { townId: town.id, roomId: r[5].id };
  store.teleportReturn = { townId: town.id, roomId: r[5].id };
  store.portalDests.set(`${town.id}:${r[5].id}:north`, { townId: town.id, roomId: r[2].id });
  store.portalDests.set(`${town.id}:${r[2].id}:south`, { townId: town.id, roomId: r[5].id });
  const n = store.fuseRooms(town, r[5].id, r[1].id);
  check(n === 1, `bookkeeping: one room folded (${n})`);
  check(town.anchors['0:3,4'] === r[1].id, 'bookkeeping: the anchor follows');
  check(town.entryRoomId === r[1].id, 'bookkeeping: the entry room follows');
  check(store.pos?.roomId === r[1].id, 'bookkeeping: the position follows');
  check(store.teleportReturn?.roomId === r[1].id, 'bookkeeping: the teleport return follows');
  check(
    store.portalDests.has(`${town.id}:${r[1].id}:north`) &&
      store.portalDests.get(`${town.id}:${r[2].id}:south`)?.roomId === r[1].id,
    'bookkeeping: portal memory follows'
  );
  check(r[1].notes === 'the copy had a note' && r[1].portal, 'bookkeeping: notes and portal kept');
  check(r[4].links.e === r[1].id, 'bookkeeping: the link into the copy leads to the original');
  check(town.grid.get(`5,0,0`) === undefined, "bookkeeping: the copy's cell is free");
}

if (failed > 0) {
  console.error(`${failed} room-number assertion(s) failed`);
  process.exit(1);
}
console.log(
  'PASS: town room numbers stamp, confirm, fold copies, tell twins apart, survive reboots and saves'
);
