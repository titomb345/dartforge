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
 * 11. a stamp is firm only once a later visit's message repeats it; firm
 *     persists, old saves load as not firm, a login burst confirms nothing
 * 12. a wrongly stamped twin: no self-loop, nothing re-pointed or moved on
 *     a number never confirmed
 * 13. a number never confirmed gives way to a new one no room has (one
 *     room renumbered, or stamped on the wrong look-alike)
 * 14. a long street of look-alikes is not folded on a number 4 rooms off
 * 15. twins behind named exits (doors off one hall) are twins
 * 16. a message for a room whose text was missed re-points nothing; nor
 *     does one after a step the engine did not see
 * 17. a refused fold leaves one room with the number
 * 18. a room the arrival invented is dropped when the number moves on
 * 19. folds and merges keep both rooms' notes
 * 20. a message while a sent move is unanswered (a room's text missed, the
 *     next taken for its arrival) re-points nothing, and the move it shows
 *     walked is answered
 * 21. a firm number the game contradicts on more visits than it confirms
 *     it is no longer firm, and the next message replaces it
 * 22. a renumbering one session saw holds in later ones (it is saved with
 *     the map): a number from before it, not sent since, takes the room's
 *     new one at once, even once a saved number came back
 * 23. a room without a number that the messages moved the position off to
 *     the same numbered look-alike on two visits is a copy of it: folded,
 *     unless the two lead into each other, the number was contradicted
 *     this session, the fold is refused, or the moves went to two rooms
 * 24. a message re-points the link that led in at once only when a message
 *     settled the room the move left; from any other room, once messages
 *     have shown it leading to the same room on two visits
 * 25. a room's text again with no move to explain it undoes the settle for
 *     that (the player may have stepped unseen into a look-alike), until a
 *     message settles the room again
 * 26. a copy whose neighbors differ from the original's is folded alone
 *     once messages have moved the position off it on three visits; the
 *     numbered room is kept, however busy the copy
 * 27. a room that takes a new number starts the game's record of it afresh
 * 28. a renumbering is taken back when more saved numbers come back than
 *     went missing
 */
import { TownMapStore, type Town, type TownRoom } from '../../src/lib/townMap';
import { joinBoxes } from '../../src/lib/demonBoxes';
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
  const again = loc.onRoomInfo(info('Gate', ['e'], 'g1'));
  check(again.kind === 'confirmed', 'stamp: a revisit confirms it');
  check(again.unseen === true, 'stamp: and changes nothing the map shows');
  store.addRoom(store.get(store.pos!.townId)!, block('Shop', ['n']), 5, 5, 0, 0).num = 'g1';
  check(
    loc.onRoomInfo(info('Gate', ['e'], 'g1')).unseen === false,
    'stamp: taking the number off another room is a change'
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
      ['Lane', 2, 0, 0, ['e', 'w', 'n']], // 2
      ['Market', 2, -1, 0, ['n', 's', 'w']], // 3 original (its west never walked)
      ['Stall', 2, -2, 0, ['s']], // 4 original's neighbor
      ['Alley', 3, 0, 0, ['e', 'w']], // 5
      ['Path', 4, 0, 0, ['e', 'w']], // 6
      ['Track', 5, 0, 0, ['e', 'w']], // 7
      ['Market', 6, 0, 0, ['w', 'n']], // 8 copy
      ['Stall', 6, -1, 0, ['s']], // 9 copy's neighbor
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [2, 'n', 3],
      [3, 'n', 4],
      [2, 'e', 5],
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

// 3b. A fold the map contradicts is refused (the localizer's strict fold):
// the same exit of the two leads to rooms of different names, so they are
// two rooms; the map editor's merge (permissive) still offers it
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
      ['Market', 3, 0, 0, ['e', 'w', 'n']], // 3 original, west of it a Lane
      ['Stall', 3, -1, 0, ['s']], // 4
      ['Alley', 4, 0, 0, ['e', 'w']], // 5
      ['Path', 5, 0, 0, ['e', 'w']], // 6
      ['Track', 6, 0, 0, ['e', 'w']], // 7
      ['Market', 7, 0, 0, ['w', 'n']], // 8 west of it a Track
      ['Stall', 7, -1, 0, ['s']], // 9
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
  check(
    store.fusePlan(town, r[8].id, r[3].id, { strict: true }) === null,
    'strict: a contradicting neighbor pair refuses the whole fold'
  );
  check(
    store.fuseRooms(town, r[8].id, r[3].id, { strict: true }) === 0 && town.rooms.size === 10,
    'strict: fuseRooms changes nothing'
  );
  check(
    store.fusePlan(town, r[8].id, r[3].id)?.size === 2,
    "strict: the editor's merge leaves the pair out and folds the rest"
  );
}

// 4. Look-alike neighbors are never folded; a confirmed number on one
// moves the position, one never confirmed changes nothing (the engine may
// have stood in the wrong twin when it was stamped)
{
  const twins = (firm: boolean) => {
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
    if (firm) r[2].numFirm = true;
    const loc = standIn(store, town, r[1]);
    const before = JSON.stringify(store.serialize());
    const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o2'));
    return { store, town, r, res, before };
  };
  {
    const { store, town, r, res } = twins(true);
    check(res.kind === 'moved', `twins: a confirmed number moves the position (${res.kind})`);
    check(town.rooms.size === 4, 'twins: no room folded');
    check(store.pos?.roomId === r[2].id, 'twins: the player is in the numbered one');
    check(r[1].num === undefined, 'twins: the other keeps no number');
  }
  {
    const { store, r, res, before } = twins(false);
    check(res.kind === 'ambiguous', `twins: a number never confirmed is ambiguous (${res.kind})`);
    check(store.pos?.roomId === r[1].id, 'twins: ambiguous: the position stays');
    check(JSON.stringify(store.serialize()) === before, 'twins: ambiguous: the map is untouched');
  }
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
  r[0].num = 'g';
  r[2].num = 'o2';
  r[0].numFirm = r[2].numFirm = true;
  const loc = standIn(store, town, r[0]);
  // A message settles the Gate: the move surely leaves from there
  loc.onRoomInfo(info('Gate', ['e', 'n'], 'g'));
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
  // Confirmed numbers (one never confirmed gives way at once: see 13)
  for (const room of r) room.numFirm = true;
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

/** Gate, then a street of `n` "Onyx Street" rooms running east */
function street(store: TownMapStore, town: Town, n: number): TownRoom[] {
  const specs: Spec[] = [['Gate', 0, 0, 0, ['e']]];
  for (let i = 1; i <= n; i++) specs.push(['Onyx Street', i, 0, 0, i === n ? ['w'] : ['e', 'w']]);
  const links: [number, TownDir, number][] = [];
  for (let i = 0; i < n; i++) links.push([i, 'e', i + 1]);
  return build(store, town, specs, links);
}

/** Walk: a tracked move and the block it prints */
function walker(loc: TownLocalizer, start = 5000) {
  let t = start;
  return (cmd: string | null, b: TownRoomBlock) => {
    if (cmd) loc.trackCommand(cmd, (t += 100));
    return loc.onRoomBlock(b, null, (t += 1000));
  };
}

// 11. A stamp is firm once a later visit's message repeats it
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
  const loc = standIn(store, town, r[0]);
  const go = walker(loc);
  loc.onRoomInfo(info('Gate', ['e'], 'g'));
  check(r[0].num === 'g' && !r[0].numFirm, 'firm: a fresh stamp is not firm');
  // The answer to the client's greeting: a second message, same visit
  const again = loc.onRoomInfo(info('Gate', ['e'], 'g'));
  check(
    again.kind === 'confirmed' && !r[0].numFirm,
    'firm: a second message on the same visit confirms nothing'
  );
  go('e', block('Square', ['e', 'w']));
  loc.onRoomInfo(info('Square', ['e', 'w'], 's'));
  go('w', block('Gate', ['e']));
  const back = loc.onRoomInfo(info('Gate', ['e'], 'g'));
  check(back.kind === 'confirmed' && r[0].numFirm === true, 'firm: a later visit confirms it');
  check(r[1].num === 's' && !r[1].numFirm, 'firm: the room stamped on the way is not');

  const data = JSON.parse(JSON.stringify(store.serialize())) as {
    towns: { rooms: { id: number; numFirm?: unknown }[] }[];
  };
  const bt = TownMapStore.deserialize(data).get(town.id)!;
  check(
    bt.rooms.get(r[0].id)!.numFirm === true && !bt.rooms.get(r[1].id)!.numFirm,
    'firm: survives a save'
  );
  const raw = JSON.parse(JSON.stringify(data)) as typeof data;
  raw.towns[0].rooms[0].numFirm = 'yes';
  raw.towns[0].rooms[2].numFirm = true; // the Quay has no number
  const odd = TownMapStore.deserialize(raw).get(town.id)!;
  check(
    odd.rooms.get(r[0].id)!.numFirm === undefined && odd.rooms.get(r[2].id)!.numFirm === undefined,
    'firm: a malformed flag, or one without a number, is dropped'
  );
  for (const t of raw.towns) for (const room of t.rooms) delete room.numFirm;
  const old = TownMapStore.deserialize(raw).get(town.id)!;
  check(
    [...old.rooms.values()].every((x) => x.numFirm === undefined),
    'firm: a save from before loads as not firm'
  );

  // A login resumes the saved position: its number, stamped just before
  // the logout, is not confirmed by the login burst
  const s2 = TownMapStore.deserialize(JSON.parse(JSON.stringify(data)));
  const t2 = s2.get(town.id)!;
  const sq = t2.rooms.get(r[1].id)!;
  const l2 = standIn(s2, t2, sq);
  const login = l2.onRoomInfo(info('Square', ['e', 'w'], 's'));
  check(
    login.kind === 'confirmed' && !sq.numFirm,
    `firm: the login burst confirms nothing (${login.kind})`
  );
  const go2 = walker(l2);
  go2('e', block('Quay', ['w']));
  l2.onRoomInfo(info('Quay', ['w'], 'q'));
  go2('w', block('Square', ['e', 'w']));
  l2.onRoomInfo(info('Square', ['e', 'w'], 's'));
  check(sq.numFirm === true, 'firm: ... a visit after it does');
}

// 12. A number stamped on the wrong twin (the engine stood one room off)
{
  const setup = (firm: boolean) => {
    const store = new TownMapStore();
    const town = store.createTown('Gate');
    const r = street(store, town, 3);
    r[1].num = 'o2'; // O2's number, on O1
    if (firm) r[1].numFirm = true;
    // Engine and player in O1, then both step east into O2
    const loc = standIn(store, town, r[1]);
    walker(loc)('e', block('Onyx Street', ['e', 'w']));
    const before = JSON.stringify(store.serialize());
    const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o2'));
    return { store, r, res, before };
  };
  {
    const { store, r, res, before } = setup(false);
    check(res.kind === 'ambiguous', `wrong twin: never confirmed: ambiguous (${res.kind})`);
    check(store.pos?.roomId === r[2].id, 'wrong twin: the position stays');
    check(JSON.stringify(store.serialize()) === before, 'wrong twin: nothing re-pointed');
  }
  {
    // A wrong stamp that got confirmed: the position follows it, but the
    // exit the player took is no loop back into the room they left
    const { r, res } = setup(true);
    check(res.kind === 'moved', `wrong twin: confirmed: moved (${res.kind})`);
    check(r[1].links.e === r[2].id, `wrong twin: no self-loop (O1.e = ${r[1].links.e})`);
  }
}

// 13. A number never confirmed gives way to one no room has
{
  const setup = (firm: boolean) => {
    const store = new TownMapStore();
    const town = store.createTown('Gate');
    const r = build(
      store,
      town,
      [
        ['Gate', 0, 0, 0, ['e']],
        ['Hall', 1, 0, 0, ['e', 'w']],
        ['Bedchamber', 2, 0, 0, ['w']],
      ],
      [
        [0, 'e', 1],
        [1, 'e', 2],
      ]
    );
    r[0].num = 'g';
    r[1].num = 'h';
    r[2].num = 'b-old';
    r[0].numFirm = r[1].numFirm = true;
    if (firm) r[2].numFirm = true;
    const loc = standIn(store, town, r[0]);
    const go = walker(loc);
    loc.onRoomInfo(info('Gate', ['e'], 'g')); // the saved numbers hold
    go('e', block('Hall', ['e', 'w']));
    loc.onRoomInfo(info('Hall', ['e', 'w'], 'h'));
    go('e', block('Bedchamber', ['w']));
    const res = loc.onRoomInfo(info('Bedchamber', ['w'], 'b-new'));
    return { r, loc, res };
  };
  {
    const { r, loc, res } = setup(false);
    check(
      res.kind === 'stamped' && r[2].num === 'b-new' && !r[2].numFirm,
      `renumbered: a number never confirmed is replaced (${res.kind})`
    );
    // Another number on the same visit: the player walked on unseen
    const next = loc.onRoomInfo(info('Bedchamber', ['w'], 'zzz'));
    check(
      next.kind === 'mismatch' && r[2].num === 'b-new',
      `renumbered: not twice on one visit (${next.kind})`
    );
  }
  {
    const { r, res } = setup(true);
    check(
      res.kind === 'mismatch' && r[2].num === 'b-old',
      `renumbered: a confirmed number holds (${res.kind})`
    );
  }
  {
    // The wrong twin's number from an earlier session gives way to the
    // room's own as soon as the engine stands there
    const store = new TownMapStore();
    const town = store.createTown('Gate');
    const r = street(store, town, 3);
    r[1].num = 'o2';
    const loc = standIn(store, town, r[1]);
    const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o1'));
    check(
      res.kind === 'stamped' && r[1].num === 'o1',
      `wrong twin: re-stamped with its own (${res.kind})`
    );
    walker(loc)('e', block('Onyx Street', ['e', 'w']));
    const next = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o2'));
    check(
      next.kind === 'stamped' && r[2].num === 'o2',
      `wrong twin: the next room takes its number (${next.kind})`
    );
  }
}

// 14. A long street of look-alikes: a number 4 rooms off folds nothing
{
  const setup = (firm: boolean) => {
    const store = new TownMapStore();
    const town = store.createTown('Gate');
    const r = street(store, town, 9);
    r[2].num = 'o2';
    r[2].visits = 3;
    if (firm) r[2].numFirm = true;
    const loc = standIn(store, town, r[6]);
    const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o2'));
    return { store, town, r, res };
  };
  {
    const { store, town, r, res } = setup(false);
    check(res.kind === 'refused', `long street: the fold is refused (${res.kind})`);
    check(town.rooms.size === 10, `long street: no room folded (${town.rooms.size})`);
    check(
      store.findRoomsByNum('o2').length === 1 && r[6].num === 'o2',
      'long street: one room keeps the number, the one the engine is in'
    );
    check(store.pos?.roomId === r[6].id, 'long street: the position stays');
  }
  {
    const { store, town, r, res } = setup(true);
    check(
      res.kind === 'moved' && store.pos?.roomId === r[2].id,
      `long street: a confirmed number elsewhere moves the position (${res.kind})`
    );
    check(town.rooms.size === 10 && r[6].num === undefined, 'long street: nothing else changes');
  }
}

// 15. Twins behind named exits: two Bedchambers through doors off one hall
{
  const store = new TownMapStore();
  const town = store.createTown('Keep');
  const halls = build(
    store,
    town,
    [
      ['West Hall', 0, 0, 0, ['e']],
      ['East Hall', 1, 0, 0, ['w']],
    ],
    [[0, 'e', 1]]
  );
  const desc = 'This is a bedchamber of the keep, plain and square, with a narrow bed.';
  const bed: TownRoomBlock = {
    name: 'Bedchamber',
    descFirst: desc.slice(0, 80),
    desc,
    exits: parseTownExits('There is one obvious exit: out.'),
  };
  const b1 = store.addRoom(town, bed, 0, 1, 0, 0);
  const b2 = store.addRoom(town, bed, 1, 1, 0, 0);
  halls[0].namedLinks['door'] = b1.id;
  b1.namedLinks['out'] = halls[0].id;
  halls[1].namedLinks['door'] = b2.id;
  b2.namedLinks['out'] = halls[1].id;
  b2.num = 'bed2';
  check(store.linkSteps(town, b1.id, b2.id, 3) === 3, 'named twins: named exits count as steps');
  const loc = new TownLocalizer(store);
  store.pos = { townId: town.id, roomId: b1.id };
  loc.onLogin();
  loc.onRoomBlock(bed, null, 1000);
  const ri = parseRoomInfo(
    JSON.stringify({
      exits: { out: '' },
      area: 'nonhex',
      name: 'Bedchamber: x \n< out >',
      num: 'bed2',
    })
  )!;
  const res = loc.onRoomInfo(ri);
  check(res.kind === 'ambiguous', `named twins: not folded (${res.kind})`);
  check(
    town.rooms.size === 4 &&
      halls[0].namedLinks['door'] === b1.id &&
      halls[1].namedLinks['door'] === b2.id,
    'named twins: both rooms and doors stay'
  );

  // A named exit walked one way only is no step: a copy made after a climb,
  // whose "out" leads to the field the original's grave opens from, is the
  // original (the Sepulcher Entrance of Dec 15 2026), not its twin
  const yard = store.createTown('Yard');
  const [field] = build(store, yard, [['Field', 0, 0, 0, ['n']]], []);
  const crypt: TownRoomBlock = {
    name: 'Sepulcher Entrance',
    descFirst: desc.slice(0, 80),
    desc: 'A low stone entrance to the sepulcher, damp and dark, smelling of old earth.',
    exits: parseTownExits('There is one obvious exit: out.'),
  };
  const original = store.addRoom(yard, crypt, 0, 1, 0, 0);
  const copy = store.addRoom(yard, crypt, 5, 5, 0, 0);
  field.namedLinks['enter grave'] = original.id;
  original.namedLinks['out'] = field.id;
  copy.namedLinks['out'] = field.id; // walked out of the copy only
  check(
    store.linkSteps(yard, copy.id, original.id, 3) === null,
    'named twins: a named exit walked one way is no step'
  );
  check(
    store.linkSteps(yard, field.id, original.id, 3) === 1,
    'named twins: one walked both ways is'
  );
}

// 16. Messages that do not prove the way in wrong
{
  // The Shop's text was missed: its message comes while the engine is
  // still on the Square, which it reached by a correct link
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Square', 1, 0, 0, ['n', 'w']],
      ['Shop', 1, -1, 0, ['s']],
    ],
    [
      [0, 'e', 1],
      [1, 'n', 2],
    ]
  );
  r[2].num = 'sh';
  const loc = standIn(store, town, r[0]);
  walker(loc)('e', block('Square', ['n', 'w']));
  const res = loc.onRoomInfo(info('Shop', ['s'], 'sh'));
  check(
    res.kind === 'moved' && store.pos?.roomId === r[2].id,
    `missed text: placed by number (${res.kind})`
  );
  check(r[0].links.e === r[1].id, 'missed text: the correct link stays');
}
{
  // A step the engine did not see, into a look-alike: its block reads as a
  // re-print, and the link that led into the room before must stay
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = street(store, town, 3);
  r[2].num = 'o2';
  r[2].numFirm = true;
  const loc = standIn(store, town, r[0]);
  const go = walker(loc);
  go('e', block('Onyx Street', ['e', 'w']));
  const step = go(null, block('Onyx Street', ['e', 'w']));
  check(step.kind === 'stationary', `unseen step: read as a re-print (${step.kind})`);
  const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o2'));
  check(
    res.kind === 'moved' && store.pos?.roomId === r[2].id,
    `unseen step: placed by number (${res.kind})`
  );
  check(r[0].links.e === r[1].id, 'unseen step: the earlier link stays');
}

// 17. A refused fold leaves the number on one room
{
  const setup = (firm: boolean) => {
    const store = new TownMapStore();
    const town = store.createTown('Gate');
    // The engine's part: a Hall between the Gate and a Court
    const a = build(
      store,
      town,
      [
        ['Gate', 0, 0, 0, ['e']],
        ['Hall', 1, 0, 0, ['e', 'w']],
        ['Court', 2, 0, 0, ['w']],
      ],
      [
        [0, 'e', 1],
        [1, 'e', 2],
      ]
    );
    // Another part: a numbered Hall whose east leads to a Garden
    const b = build(
      store,
      town,
      [
        ['Hall', 10, 0, 0, ['e', 'w']],
        ['Garden', 11, 0, 0, ['w']],
      ],
      [[0, 'e', 1]]
    );
    b[0].num = 'h';
    if (firm) b[0].numFirm = true;
    const loc = standIn(store, town, a[1]);
    const res = loc.onRoomInfo(info('Hall', ['e', 'w'], 'h'));
    return { store, town, a, b, loc, res };
  };
  {
    const { store, town, a, loc, res } = setup(false);
    check(res.kind === 'refused', `refused: reported as such (${res.kind})`);
    const holders = store.findRoomsByNum('h');
    check(
      holders.length === 1 && holders[0].room === a[1],
      'refused: only the room the engine is in has the number'
    );
    check(store.pos?.roomId === a[1].id && town.rooms.size === 5, 'refused: nothing folded');
    const again = loc.onRoomInfo(info('Hall', ['e', 'w'], 'h'));
    check(again.kind === 'confirmed', `refused: the next message confirms (${again.kind})`);
  }
  {
    const { store, a, b, res } = setup(true);
    check(
      res.kind === 'moved' && store.pos?.roomId === b[0].id,
      `refused: a confirmed number elsewhere places the player there (${res.kind})`
    );
    check(
      store.findRoomsByNum('h').length === 1 && a[1].num === undefined,
      'refused: ... and stays the only one'
    );
  }
  {
    // The engine's room already has the number; a copy in another town
    // that cannot be merged loses it
    const store = new TownMapStore();
    const A = store.createTown('A');
    const a = build(
      store,
      A,
      [
        ['Gate', 0, 0, 0, ['e']],
        ['Hall', 1, 0, 0, ['e', 'w']],
        ['Court', 2, 0, 0, ['w']],
      ],
      [
        [0, 'e', 1],
        [1, 'e', 2],
      ]
    );
    const B = store.createTown('B');
    const b = build(
      store,
      B,
      [
        ['Hall', 0, 0, 0, ['e', 'w']],
        ['Garden', 1, 0, 0, ['w']],
      ],
      [[0, 'e', 1]]
    );
    a[1].num = 'h';
    b[0].num = 'h';
    const loc = standIn(store, A, a[1]);
    const res = loc.onRoomInfo(info('Hall', ['e', 'w'], 'h'));
    check(res.kind === 'refused', `refused: other town (${res.kind})`);
    check(
      store.findRoomsByNum('h').length === 1 && a[1].num === 'h' && b[0].num === undefined,
      'refused: other town: the copy loses the number'
    );
  }
}

// 18. A room the arrival invented goes when the number moves on
{
  const setup = (opts: { firm: boolean; note?: string; named?: boolean }) => {
    const store = new TownMapStore();
    const town = store.createTown('Gate');
    const r = build(
      store,
      town,
      [
        ['Gate', 0, 0, 0, ['e', 'n']],
        ['Onyx Street', 1, 0, 0, ['e', 'w']],
        ['Onyx Street', 2, 0, 0, ['w']],
      ],
      [
        [0, 'e', 1],
        [1, 'e', 2],
      ]
    );
    r[1].num = 'o1';
    if (opts.firm) r[1].numFirm = true;
    r[0].num = 'g';
    r[0].numFirm = true;
    const loc = standIn(store, town, r[0]);
    loc.onRoomInfo(info('Gate', ['e', 'n'], 'g')); // the way in starts from a settled room
    const arrived = walker(loc)('n', block('Onyx Street', ['e', 'w']));
    const invented = store.room(store.pos)!;
    if (opts.note) invented.notes = opts.note;
    if (opts.named) {
      invented.label = 'My street';
      invented.boxes = joinBoxes(undefined, undefined);
    }
    const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o1'));
    return { store, town, r, arrived, invented, res };
  };
  {
    const { store, town, r, arrived, invented, res } = setup({ firm: true });
    check(arrived.kind === 'new-room', `invented: a new room first (${arrived.kind})`);
    check(res.kind === 'moved' && store.pos?.roomId === r[1].id, `invented: moved (${res.kind})`);
    check(!town.rooms.has(invented.id) && town.rooms.size === 3, 'invented: the new room is gone');
    check(r[0].links.n === r[1].id, 'invented: the way in leads to the numbered room');
    check(store.unreachableCopies(town).size === 0, 'invented: no copy left for the editor');
  }
  {
    const { town, r, invented } = setup({ firm: true, named: true });
    check(
      !town.rooms.has(invented.id) && r[1].label === 'My street' && r[1].boxes !== undefined,
      'invented: its name and boxes go to the room it was'
    );
  }
  {
    const { town, invented, res } = setup({ firm: true, note: 'mine' });
    check(
      res.kind === 'moved' && town.rooms.has(invented.id),
      'invented: a room with a note stays'
    );
  }
  {
    const { town, invented, res } = setup({ firm: false });
    check(
      res.kind === 'ambiguous' && town.rooms.has(invented.id),
      `invented: an ambiguous number deletes nothing (${res.kind})`
    );
  }
}

// 19. Folds and merges keep both rooms' notes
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
      ['Hall', 5, 0, 0, ['w']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [2, 'e', 3],
      [3, 'e', 4],
      [4, 'e', 5],
    ]
  );
  r[1].notes = 'bank upstairs';
  r[5].notes = 'guard at night';
  store.fuseRooms(town, r[5].id, r[1].id);
  check(
    r[1].notes === 'bank upstairs\nguard at night',
    `notes: a fold keeps both (${JSON.stringify(r[1].notes)})`
  );

  const s2 = new TownMapStore();
  const t2 = s2.createTown('Gate');
  const twin = build(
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
  const t3 = s2.createTown('Copy');
  const copy = build(
    s2,
    t3,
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
  twin[1].notes = 'fountain';
  copy[1].notes = 'fountain';
  twin[2].notes = 'boats';
  copy[2].notes = 'fish';
  const merged = s2.mergeTowns(t3, copy[1].id, t2, twin[1].id);
  check(merged !== null, 'notes: the merge happens');
  check(twin[1].notes === 'fountain', 'notes: the same note is kept once');
  check(
    twin[2].notes === 'boats\nfish',
    `notes: a merge keeps both (${JSON.stringify(twin[2].notes)})`
  );
}

// 20. A message while a sent move is unanswered
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = street(store, town, 5);
  r[3].num = 'o3';
  r[3].numFirm = true;
  const loc = standIn(store, town, r[1]);
  const go = walker(loc);
  loc.trackCommand('e', 5050); // into r[2]: its text is missed
  go('e', block('Onyx Street', ['e', 'w'])); // r[3]'s text, taken for the first move
  check(store.pos?.roomId === r[2].id, 'unanswered: (setup) the engine is a room behind');
  const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o3'));
  check(
    res.kind === 'moved' && store.pos?.roomId === r[3].id,
    `unanswered: placed by number (${res.kind})`
  );
  check(r[1].links.e === r[2].id, 'unanswered: the link the first move took stays');
  check(r[2].links.e === r[3].id, 'unanswered: the link the second move took stays');
  go('w', block('Onyx Street', ['e', 'w']));
  check(
    store.pos?.roomId === r[2].id,
    `unanswered: the walked move is answered, the next step lands right (${store.room(store.pos)?.id})`
  );
}

// 21. A firm number the game contradicts on more visits than it confirms
// is no longer firm (a stamp made in the wrong room, confirmed when the
// same mistake repeated), and the next message replaces it
{
  const setup = () => {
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
    r[0].num = 'g';
    r[1].num = 'q'; // the Quay's number, put on the Square
    r[0].numFirm = r[1].numFirm = true;
    const loc = standIn(store, town, r[0]);
    loc.onRoomInfo(info('Gate', ['e'], 'g')); // the saved numbers hold
    const go = walker(loc);
    /** Step onto the Square, its messages (one per number given) */
    const square = (...nums: string[]) => {
      go('e', block('Square', ['e', 'w']));
      return nums.map((n) => loc.onRoomInfo(info('Square', ['e', 'w'], n)));
    };
    const gate = () => {
      go('w', block('Gate', ['e']));
      loc.onRoomInfo(info('Gate', ['e'], 'g'));
    };
    return { r, loc, square, gate };
  };
  {
    const { r, loc, square, gate } = setup();
    const [first] = square('s');
    check(
      first.kind === 'mismatch' && r[1].numFirm === true,
      `doubt: one contradiction keeps the number firm (${first.kind})`
    );
    gate();
    square('s');
    check(!r[1].numFirm, 'doubt: a second visit contradicting it unfirms it');
    check(r[1].num === 'q', 'doubt: ... the number stays until a message replaces it');
    const next = loc.onRoomInfo(info('Square', ['e', 'w'], 's'));
    check(
      next.kind === 'stamped' && r[1].num === 's',
      `doubt: the next message gives the room the game's number (${next.kind})`
    );
  }
  {
    // Confirmed as often as contradicted: still firm
    const { r, square, gate } = setup();
    for (const n of ['q', 'q', 's', 's']) {
      square(n);
      gate();
    }
    check(r[1].numFirm === true, 'doubt: as many confirmations as contradictions keep it firm');
    square('s');
    check(!r[1].numFirm && r[1].num === 'q', 'doubt: ... one more contradiction does not');
  }
  {
    // Two messages on one visit are one contradiction
    const { r, square } = setup();
    square('s', 's');
    check(r[1].numFirm === true, 'doubt: one visit is one contradiction');
  }
}

// 22. A renumbering one session saw holds in later ones: a saved number
// coming back does not make a number from before it current again
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  // A square with the gate west, the quay east, a pier north, a dock south
  const SQ: TownDir[] = ['n', 's', 'e', 'w'];
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Square', 1, 0, 0, SQ],
      ['Quay', 2, 0, 0, ['w']],
      ['Pier', 1, -1, 0, ['s']],
      ['Dock', 1, 1, 0, ['n']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [1, 'n', 3],
      [1, 's', 4],
    ]
  );
  const [gate, square, quay, pier, dock] = r;
  gate.num = 'g-old';
  square.num = 's-old';
  quay.num = 'q-old';
  pier.num = 'p-old';
  dock.num = 'd-old';
  for (const room of [square, quay, pier, dock]) room.numFirm = true;
  // The session after a reboot: every room but the Pier renumbered
  {
    const loc = standIn(store, town, gate);
    const go = walker(loc);
    loc.onRoomInfo(info('Gate', ['e'], 'g-new')); // never confirmed: replaced
    go('e', block('Square', SQ));
    loc.onRoomInfo(info('Square', SQ, 's-new'));
    go('e', block('Quay', ['w']));
    loc.onRoomInfo(info('Quay', ['w'], 'q-new')); // the second: a new era
    go('w', block('Square', SQ));
    loc.onRoomInfo(info('Square', SQ, 's-new'));
    go('n', block('Pier', ['s']));
    loc.onRoomInfo(info('Pier', ['s'], 'p-old')); // not renumbered
  }
  check(store.renumbered === 1, `renumbered: the map counts the renumbering (${store.renumbered})`);
  check(
    gate.num === 'g-new' && square.num === 's-new' && quay.num === 'q-new' && dock.num === 'd-old',
    'renumbered: (setup) new numbers where the player went, the Dock keeps its old one'
  );

  // Saved, and the next session: the Square's number comes back, so the
  // numbers hold, but the Dock's is from before the renumbering
  const data = JSON.parse(JSON.stringify(store.serialize()));
  const s2 = TownMapStore.deserialize(data);
  const t2 = s2.get(town.id)!;
  check(s2.renumbered === 1, 'renumbered: the count survives a save');
  const [gate2, square2, quay2, pier2, dock2] = r.map((x) => t2.rooms.get(x.id)!);
  for (const room of [gate2, quay2, pier2]) room.numFirm = true;
  const loc = standIn(s2, t2, square2);
  const go = walker(loc);
  const back = loc.onRoomInfo(info('Square', SQ, 's-new'));
  check(back.kind === 'confirmed', `renumbered: a number sent since comes back (${back.kind})`);
  /** A message naming none of the map's numbers, where a firm one sent
   *  since the renumbering holds */
  const holds = (room: TownRoom, dirs: TownDir[], what: string) => {
    const was = room.num;
    const res = loc.onRoomInfo(info(room.name, dirs, `not-${room.name}`));
    check(
      res.kind === 'mismatch' && room.num === was,
      `renumbered: a firm number ${what} still holds (${res.kind})`
    );
  };
  go('w', block('Gate', ['e']));
  holds(gate2, ['e'], 'given before the renumbering was seen, that session');
  go('e', block('Square', SQ));
  loc.onRoomInfo(info('Square', SQ, 's-new'));
  go('e', block('Quay', ['w']));
  holds(quay2, ['w'], 'stamped after it');
  go('w', block('Square', SQ));
  loc.onRoomInfo(info('Square', SQ, 's-new'));
  go('n', block('Pier', ['s']));
  holds(pier2, ['s'], 'sent again after it');
  go('s', block('Square', SQ));
  loc.onRoomInfo(info('Square', SQ, 's-new'));
  go('s', block('Dock', ['n']));
  const fresh = loc.onRoomInfo(info('Dock', ['n'], 'd-new'));
  check(
    fresh.kind === 'stamped' && dock2.num === 'd-new',
    `renumbered: a number from before it takes the new one at once (${fresh.kind})`
  );

  // Saves from before: no renumbering counted, every number as recent
  const raw = JSON.parse(JSON.stringify(data)) as {
    renumbered?: unknown;
    towns: { rooms: { numEra?: unknown }[] }[];
  };
  delete raw.renumbered;
  const s3 = TownMapStore.deserialize(raw);
  check(
    s3.renumbered === 0 && [...s3.get(town.id)!.rooms.values()].every((x) => !x.numEra),
    'renumbered: a save from before counts none'
  );
  raw.renumbered = 1;
  raw.towns[0].rooms[0].numEra = 'x';
  raw.towns[0].rooms[1].numEra = 7;
  const s4 = TownMapStore.deserialize(raw).get(town.id)!;
  check(
    s4.rooms.get(gate.id)!.numEra === undefined && s4.rooms.get(square.id)!.numEra === 1,
    'renumbered: a malformed age is dropped, one beyond the count is cut to it'
  );

  // A fold carries the number's age with it
  const s5 = new TownMapStore();
  s5.renumbered = 2;
  const t5 = s5.createTown('Gate');
  const h = build(
    s5,
    t5,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Hall', 1, 0, 0, ['e', 'w']],
      ['Court', 2, 0, 0, ['e', 'w']],
      ['Yard', 3, 0, 0, ['e', 'w']],
      ['Path', 4, 0, 0, ['e', 'w']],
      ['Hall', 5, 0, 0, ['w']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [2, 'e', 3],
      [3, 'e', 4],
      [4, 'e', 5],
    ]
  );
  h[5].num = 'h';
  h[5].numEra = 2;
  const folded = s5.fuseRooms(t5, h[5].id, h[1].id);
  check(
    folded === 1 && h[1].num === 'h' && h[1].numEra === 2,
    'renumbered: a fold carries the age with the number'
  );
}

// 23. A copy the messages keep moving the position off is folded
{
  type Opts = { linked?: boolean; doubted?: boolean; differ?: boolean; other?: boolean };
  /** A Hall and a copy of it the engine made: the gate's east and the
   *  court's west lead into the copy, so the engine keeps walking into it */
  const setup = (opts: Opts) => {
    const store = new TownMapStore();
    const town = store.createTown('Gate');
    const r = build(
      store,
      town,
      [
        ['Gate', 0, 0, 0, ['e']],
        ['Hall', 1, 0, 0, opts.linked ? ['n', 'e', 'w'] : ['e', 'w']],
        ['Court', 2, 0, 0, ['w']],
        ['Hall', 1, -1, 0, ['e', 'w']],
        ['Yard', 2, -1, 0, ['w']],
        ['Hall', 2, 1, 0, ['e', 'w']],
      ],
      [
        [0, 'e', 1],
        [1, 'e', 2],
      ]
    );
    const [gate, hall, court, copy, yard, hall2] = r;
    gate.num = 'g';
    hall.num = 'h';
    hall2.num = 'h2';
    court.num = 'c';
    gate.numFirm = hall.numFirm = hall2.numFirm = court.numFirm = true;
    hall.visits = 5;
    copy.links = { w: gate.id, e: (opts.differ ? yard : court).id };
    gate.links.e = copy.id;
    court.links.w = copy.id;
    yard.links.w = copy.id;
    hall2.links.e = court.id; // another look-alike two links from the copy
    if (opts.linked) hall.links.n = copy.id; // twins that lead into each other
    const loc = standIn(store, town, gate);
    loc.onRoomInfo(info('Gate', ['e'], 'g')); // the saved numbers hold
    const go = walker(loc);
    go('e', block('Hall', ['e', 'w']));
    const first = loc.onRoomInfo(info('Hall', ['e', 'w'], 'h'));
    if (opts.doubted) loc.onRoomInfo(info('Hall', ['e', 'w'], 'x'));
    const stayed = town.rooms.has(copy.id);
    go('e', block('Court', ['w']));
    loc.onRoomInfo(info('Court', ['w'], 'c')); // settled: its way out may be re-pointed
    go('w', block('Hall', ['e', 'w']));
    const second = loc.onRoomInfo(info('Hall', ['e', 'w'], opts.other ? 'h2' : 'h'));
    return { store, town, hall, gate, court, copy, first, stayed, second };
  };
  {
    const { store, town, hall, gate, court, copy, first, stayed, second } = setup({});
    check(first.kind === 'moved' && stayed, `copy: one visit moves the position (${first.kind})`);
    check(second.kind === 'fused', `copy: the second visit folds it (${second.kind})`);
    check(
      !town.rooms.has(copy.id) && town.rooms.has(hall.id) && hall.num === 'h',
      'copy: the copy is gone, the Hall keeps its number'
    );
    check(
      store.pos?.roomId === hall.id && gate.links.e === hall.id && court.links.w === hall.id,
      'copy: the position and both ways in lead to the Hall'
    );
  }
  const kept = (opts: Opts, what: string) => {
    const { town, copy, second } = setup(opts);
    check(
      second.kind === 'moved' && town.rooms.has(copy.id),
      `copy: ${what}: moved, nothing folded (${second.kind})`
    );
  };
  kept({ linked: true }, 'twins that lead into each other');
  kept({ doubted: true }, 'a number the game contradicted this session');
  kept({ differ: true }, 'a copy whose neighbors differ');
  {
    // A fold that would be refused is not tried: the move is the usual one,
    // and the way in now leads to the Hall
    const { hall, court } = setup({ differ: true });
    check(court.links.w === hall.id, 'copy: ... and the way in is re-pointed as for any move');
  }
  kept({ other: true }, 'moved off to two rooms, once each');
}

// 24. A link from a room no message settled is re-pointed only once
//     messages have shown it leading elsewhere on two visits: the engine
//     may have stood in a look-alike already, and the exit is that room's
{
  /** The Gate's north exit, a wrong link into the street's west end; the
   *  messages on the two walks north name `first`, then `second` */
  const setup = (first: string, second: string) => {
    const store = new TownMapStore();
    const town = store.createTown('Gate');
    const r = build(
      store,
      town,
      [
        ['Gate', 0, 1, 0, ['e', 'n']],
        ['Onyx Street', 1, 0, 0, ['e', 'w']],
        ['Onyx Street', 2, 0, 0, ['e', 'w', 's']],
        ['Onyx Street', 3, 0, 0, ['w', 's']],
      ],
      [
        [1, 'e', 2],
        [2, 'e', 3],
      ]
    );
    r[0].links.n = r[1].id;
    r[2].links.s = r[0].id;
    r[3].links.s = r[0].id;
    r[2].num = 'o2';
    r[3].num = 'o3';
    r[2].numFirm = r[3].numFirm = true;
    const loc = standIn(store, town, r[0]);
    const go = walker(loc);
    const named = (num: string) => (num === 'o2' ? r[2] : r[3]);
    go('n', block('Onyx Street', ['e', 'w']));
    const one = loc.onRoomInfo(info('Onyx Street', named(first).exits, first));
    const afterOne = r[0].links.n;
    go('s', block('Gate', ['e', 'n']));
    const back = store.pos?.roomId === r[0].id;
    go('n', block('Onyx Street', ['e', 'w']));
    const two = loc.onRoomInfo(info('Onyx Street', named(second).exits, second));
    return { store, r, one, afterOne, back, two };
  };
  {
    const { store, r, one, afterOne, back, two } = setup('o2', 'o2');
    check(
      one.kind === 'moved' && afterOne === r[1].id,
      `unsettled re-point: one visit moves the position, the link stays (${one.kind})`
    );
    check(back, 'unsettled re-point: back at the Gate');
    check(
      two.kind === 'moved' && store.pos?.roomId === r[2].id,
      `unsettled re-point: moved again (${two.kind})`
    );
    check(r[0].links.n === r[2].id, 'unsettled re-point: the second visit re-points it');
  }
  {
    const { store, r, two } = setup('o2', 'o3');
    check(
      two.kind === 'moved' && store.pos?.roomId === r[3].id,
      `unsettled re-point: two rooms: moved (${two.kind})`
    );
    check(
      r[0].links.n === r[1].id,
      'unsettled re-point: shown leading to two rooms, once each: the link stays'
    );
  }
}

// 25. A room's text again with no move to explain it, after a message
//     settled the room: the player may have stepped unseen into a
//     look-alike, so the next move's exit is re-pointed only as from a
//     room no message settled (until a message settles it again)
{
  const setup = (opts: { reprint: boolean; settleAgain?: boolean }) => {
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
    r[0].links.n = r[1].id; // a wrong link
    r[0].num = 'g';
    r[2].num = 'o2';
    r[0].numFirm = r[2].numFirm = true;
    const loc = standIn(store, town, r[0]);
    loc.onRoomInfo(info('Gate', ['e', 'n'], 'g'));
    const again = opts.reprint ? loc.onRoomBlock(block('Gate', ['e', 'n']), null, 2500) : null;
    if (opts.settleAgain) loc.onRoomInfo(info('Gate', ['e', 'n'], 'g'));
    walker(loc)('n', block('Onyx Street', ['e', 'w']));
    const res = loc.onRoomInfo(info('Onyx Street', ['e', 'w'], 'o2'));
    return { store, r, again, res };
  };
  {
    const { store, r, again, res } = setup({ reprint: true });
    check(again?.kind === 'stationary', `reprint: (setup) a re-print (${again?.kind})`);
    check(
      res.kind === 'moved' && store.pos?.roomId === r[2].id,
      `reprint: the number moves the position (${res.kind})`
    );
    check(r[0].links.n === r[1].id, 'reprint: the settle is doubted, the link stays');
  }
  {
    const { r } = setup({ reprint: true, settleAgain: true });
    check(r[0].links.n === r[2].id, 'reprint: a message settles the room again: re-pointed');
  }
  {
    const { r } = setup({ reprint: false });
    check(r[0].links.n === r[2].id, 'reprint: (control) no re-print: re-pointed');
  }
}

// 26. A copy whose neighbors differ from the original's (so the fold with
//     neighbors is refused) is folded alone once messages have moved the
//     position off it to the original on three visits
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Hall', 1, 0, 0, ['n', 'e', 'w']],
      ['Court', 2, 0, 0, ['w', 'n']],
      ['Hall', 1, -2, 0, ['n', 'e', 'w']],
      ['Yard', 2, -2, 0, ['w']],
      ['Square', 2, 1, 0, ['s']],
      ['Garden', 1, -1, 0, ['s']],
      ['Garden', 1, -3, 0, ['s']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
    ]
  );
  const [gate, hall, court, copy, yard, square, garden, garden2] = r;
  hall.num = 'h';
  hall.numFirm = true;
  // (Fewer visits than the copy ends with: each walk into it counts one
  // there, none here. The numbered room is kept all the same)
  hall.visits = 1;
  // Three wrong ways into the copy, and its east exit a wrong turn too
  copy.links = { w: gate.id, e: yard.id, n: garden2.id };
  hall.links.n = garden.id;
  garden.links.s = hall.id;
  garden2.links.s = copy.id;
  gate.links.e = copy.id;
  court.links.w = copy.id;
  court.links.n = square.id;
  square.links.s = copy.id;
  yard.links.w = copy.id;
  const loc = standIn(store, town, gate);
  const go = walker(loc);
  const hallInfo = () => loc.onRoomInfo(info('Hall', ['n', 'e', 'w'], 'h'));
  go('e', block('Hall', ['n', 'e', 'w']));
  const first = hallInfo();
  go('e', block('Court', ['w', 'n']));
  go('w', block('Hall', ['n', 'e', 'w']));
  const second = hallInfo();
  const afterTwo = town.rooms.has(copy.id);
  go('e', block('Court', ['w', 'n']));
  go('n', block('Square', ['s']));
  go('s', block('Hall', ['n', 'e', 'w']));
  check(store.pos?.roomId === copy.id, 'alone: (setup) the third walk ends in the copy');
  check(copy.visits > hall.visits, `alone: (setup) the copy is the busier (${copy.visits})`);
  const third = hallInfo();
  check(
    first.kind === 'moved' && second.kind === 'moved' && afterTwo,
    `alone: two visits move the position, nothing folded (${first.kind}, ${second.kind})`
  );
  check(third.kind === 'fused', `alone: the third folds it (${third.kind})`);
  check(
    !town.rooms.has(copy.id) && town.rooms.has(yard.id),
    'alone: the copy goes, the Yard stays'
  );
  check(
    town.rooms.has(garden2.id) && garden2.links.s === hall.id,
    "alone: the copy's neighbor stays a room of its own (only the pair folds)"
  );
  check(
    gate.links.e === hall.id &&
      court.links.w === hall.id &&
      square.links.s === hall.id &&
      yard.links.w === hall.id,
    'alone: every way into the copy leads to the Hall'
  );
  check(
    hall.links.e === court.id && hall.links.w === gate.id && hall.num === 'h',
    "alone: the Hall keeps its own exits and number (not the copy's wrong turn)"
  );
  check(store.pos?.roomId === hall.id, 'alone: the position is the Hall');
}

// 27. A room that takes a new number starts the game's record of it afresh:
//     confirmations of the old number do not shield the new one
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Onyx Street', 1, 0, 0, ['w']],
    ],
    [[0, 'e', 1]]
  );
  const onyx = r[1];
  const loc = standIn(store, town, r[0]);
  const go = walker(loc);
  const tell = (num: string) => loc.onRoomInfo(info('Onyx Street', ['w'], num));
  /** A visit to the Onyx Street room, with the messages it gets */
  const visit = (...nums: string[]) => {
    go('e', block('Onyx Street', ['w']));
    const out = nums.map(tell);
    go('w', block('Gate', ['e']));
    return out;
  };
  const first = visit('a', 'a'); // stamped, then repeated the same visit
  check(
    first[0].kind === 'stamped' && first[1].kind === 'confirmed' && !onyx.numFirm,
    `afresh: (setup) 'a' stamped, not firm (${first.map((x) => x.kind)})`
  );
  const second = visit('b');
  check(
    second[0].kind === 'stamped' && onyx.num === 'b',
    `afresh: (setup) a later visit's 'b' replaces it (${second[0].kind})`
  );
  visit('b');
  check(onyx.numFirm === true, "afresh: (setup) 'b' confirmed on a later visit is firm");
  visit('c');
  visit('c');
  check(
    !onyx.numFirm,
    "afresh: contradicted on two visits, confirmed on one: 'b' is no longer firm ('a''s confirmation does not count)"
  );
}

// 28. A renumbering counted on two misses is taken back when more saved
//     numbers then come back than went missing: the misses were the engine
//     in look-alikes the map lacks, and later sessions must not take every
//     number not sent since for a stale one
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const SQ: TownDir[] = ['n', 's', 'e', 'w'];
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Square', 1, 0, 0, SQ],
      ['Quay', 2, 0, 0, ['w']],
      ['Pier', 1, -1, 0, ['s']],
      ['Dock', 1, 1, 0, ['n']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [1, 'n', 3],
      [1, 's', 4],
    ]
  );
  const [gate, square, quay, pier, dock] = r;
  for (const [room, num] of [
    [gate, 'g'],
    [square, 's'],
    [quay, 'q'],
    [pier, 'p'],
    [dock, 'd'],
  ] as const) {
    room.num = num;
    room.numFirm = true;
  }
  const loc = standIn(store, town, gate);
  const go = walker(loc);
  // The player is in look-alikes the map lacks for the first two messages
  loc.onRoomInfo(info('Gate', ['e'], 'other-1'));
  go('e', block('Square', SQ));
  loc.onRoomInfo(info('Square', SQ, 'other-2'));
  check(
    store.renumbered === 1,
    `taken back: (setup) two misses count a renumbering (${store.renumbered})`
  );
  // then the saved numbers come back, room after room
  go('e', block('Quay', ['w']));
  loc.onRoomInfo(info('Quay', ['w'], 'q'));
  go('w', block('Square', SQ));
  go('n', block('Pier', ['s']));
  loc.onRoomInfo(info('Pier', ['s'], 'p'));
  check(store.renumbered === 1, 'taken back: as many back as missing: it still counts');
  go('s', block('Square', SQ));
  go('s', block('Dock', ['n']));
  loc.onRoomInfo(info('Dock', ['n'], 'd'));
  check(
    store.renumbered === 0,
    `taken back: a third saved number back takes it back (${store.renumbered})`
  );
  check(
    [...town.rooms.values()].every((x) => x.numEra === undefined),
    'taken back: no room keeps an age from the renumbering that never was'
  );
  // The next session: a firm number not sent since still holds
  const s2 = TownMapStore.deserialize(JSON.parse(JSON.stringify(store.serialize())));
  const t2 = s2.get(town.id)!;
  const gate2 = t2.rooms.get(gate.id)!;
  check(
    gate2.num === 'g' && !!gate2.numFirm,
    "taken back: (setup) the Gate's number was never sent again"
  );
  const loc2 = standIn(s2, t2, gate2);
  const res = loc2.onRoomInfo(info('Gate', ['e'], 'other-3'));
  check(
    res.kind === 'mismatch' && gate2.num === 'g',
    `taken back: the next session keeps a firm number against a stranger's (${res.kind})`
  );
}

if (failed > 0) {
  console.error(`${failed} room-number assertion(s) failed`);
  process.exit(1);
}
console.log(
  'PASS: town room numbers stamp, confirm, fold copies, tell twins apart, survive reboots and saves'
);
