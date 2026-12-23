/**
 * Regression test: the town map editor's model (no UI).
 *  1. a hand-made layout: rooms are drawn where the player put them; a
 *     room mapped later goes beside its neighbor along the link (stairs:
 *     the same square), or the nearest free square; a new floater starts
 *     from its automatic square; two rooms claiming one square: the older
 *     keeps it; the layout cache sees every edit
 *  2. moves: a street shifts along itself (squares it leaves are free for
 *     it), a room in the way refuses the move
 *  3. selection helpers: the linked piece of a floor, a box
 *  4. the store: the layout survives a save (minus junk and deleted
 *     rooms); deleting rooms clears every link and memory naming them,
 *     and an emptied town goes; merges drop the copies' squares, and a
 *     same-town merge lets moved rooms sit beside their new neighbors
 *  5. copies: rooms nothing leads into, named like a reachable room; a
 *     real room hanging off a copy is no copy; numbered rooms are real
 *  6. a merge preview changes nothing and counts what the merge folds
 *  7. the localizer forgets deleted rooms without tripping over them
 *  8. merge rules: two rooms that lead into each other (by any exit, either
 *     way) are two real rooms; a selection dragged onto a twin merges the
 *     room under the pointer, found even when another room blocks first
 *  9. the editor's own keys (never a macro's)
 * 10. undo history: per town, bounded, and a map loaded since (another
 *     character's) is not undone into
 */
import { TownMapStore, type Town, type TownRoom } from '../../src/lib/townMap';
import { TownLocalizer } from '../../src/lib/townLocalizer';
import { parseTownExits, type TownDir, type TownRoomBlock } from '../../src/lib/townParser';
import {
  applyManualLayout,
  computeTownDisplayLayout,
  createTownDisplayLayoutCache,
  type DisplayCell,
} from '../../src/lib/townDisplayLayout';
import {
  dropTarget,
  isMapEditorKey,
  linkedDirectly,
  peekUndo,
  handFuseOptions,
  planHandMerge,
  planMove,
  pushUndo,
  restoredLayout,
  roomsInBox,
  takeUndo,
  type LayoutUndo,
  type LayoutUndoStacks,
} from '../../src/lib/townMapEdit';
import { parseRoomInfo } from '../../src/lib/gmcpRoom';

let failed = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    failed++;
    console.error(`FAIL: ${msg}`);
  } else console.log(`ok   ${msg}`);
};
const cellIs = (c: DisplayCell | undefined, x: number, y: number) => !!c && c.x === x && c.y === y;
const show = (c: DisplayCell | undefined) => (c ? `${c.x},${c.y}` : 'none');

const WORDS: Record<string, string> = {
  n: 'north',
  s: 'south',
  e: 'east',
  w: 'west',
  u: 'up',
  d: 'down',
  ne: 'northeast',
  nw: 'northwest',
  se: 'southeast',
  sw: 'southwest',
};
const REV: Record<string, TownDir> = {
  n: 's',
  s: 'n',
  e: 'w',
  w: 'e',
  u: 'd',
  d: 'u',
  ne: 'sw',
  sw: 'ne',
  nw: 'se',
  se: 'nw',
};

function block(name: string, dirs: TownDir[], desc?: string): TownRoomBlock {
  const text =
    desc ?? `This is the ${name.toLowerCase()}, a place with distinctive prose to compare.`;
  const list =
    dirs.length === 1
      ? `There is one obvious exit: ${WORDS[dirs[0]]}.`
      : `There are exits: ${dirs.map((d) => WORDS[d]).join(', ')}.`;
  return { name, descFirst: text.slice(0, 80), desc: text, exits: parseTownExits(list) };
}

type Spec = [string, number, number, number, TownDir[]];
function build(
  store: TownMapStore,
  town: Town,
  rooms: Spec[],
  links: [number, TownDir, number][],
  oneWay: [number, TownDir, number][] = []
): TownRoom[] {
  const out = rooms.map(([name, x, y, z, dirs]) =>
    store.addRoom(town, block(name, dirs), x, y, z, 0)
  );
  for (const [a, d, b] of links) {
    out[a].links[d] = out[b].id;
    out[b].links[REV[d]] = out[a].id;
  }
  for (const [a, d, b] of oneWay) out[a].links[d] = out[b].id;
  return out;
}

// 1. A hand-made layout
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']], // 0
      ['Road', 1, 0, 0, ['e', 'w', 'u']], // 1
      ['Square', 2, 0, 0, ['w']], // 2
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
    ]
  );
  // The player dragged the street apart: Gate at 0,0, Road at 5,5, Square at 9,9
  const manual = new Map<number, DisplayCell>([
    [r[0].id, { x: 0, y: 0 }],
    [r[1].id, { x: 5, y: 5 }],
    [r[2].id, { x: 9, y: 9 }],
  ]);
  // Mapped since: a lane north of the Road, a tower room up its stairs, a
  // room east of the Square (one-way: only the Square knows it), and a
  // floater
  const later = build(
    store,
    town,
    [
      ['Lane', 1, -1, 0, ['s']], // 0
      ['Tower', 1, 0, 1, ['d']], // 1
      ['Yard', 3, 0, 0, ['w']], // 2
      ['Floater', 7, 7, 0, []], // 3
    ],
    [[1, 'd', 1]]
  );
  later[0].links.s = r[1].id;
  r[1].links.n = later[0].id;
  later[1].links.d = r[1].id;
  r[1].links.u = later[1].id;
  r[2].links.e = later[2].id; // one-way into the Yard
  const rooms = [...town.rooms.values()];
  const lay = computeTownDisplayLayout(rooms, manual);
  check(cellIs(lay.pos(r[1].id), 5, 5), 'manual: a moved room is drawn where it was put');
  check(
    cellIs(lay.pos(later[0].id), 5, 4),
    `manual: a new room goes beside its neighbor (${show(lay.pos(later[0].id))})`
  );
  check(
    cellIs(lay.pos(later[1].id), 5, 5),
    `manual: a staircase leads to the same square (${show(lay.pos(later[1].id))})`
  );
  check(
    cellIs(lay.pos(later[2].id), 10, 9),
    `manual: a link into it places it too (${show(lay.pos(later[2].id))})`
  );
  check(
    cellIs(lay.pos(later[3].id), 7, 7),
    `manual: a floater starts from its own square (${show(lay.pos(later[3].id))})`
  );
  check(
    lay.roomAt(5, 4, 0) === later[0].id && lay.roomAt(5, 5, 1) === later[1].id,
    'manual: hit-testing agrees'
  );

  // The square beside is taken: the nearest free one
  const crowded = new Map(manual);
  crowded.set(r[0].id, { x: 5, y: 4 }); // the Gate sits where the Lane would go
  const lay2 = computeTownDisplayLayout(rooms, crowded);
  const lane = lay2.pos(later[0].id);
  check(
    !!lane &&
      !(lane.x === 5 && lane.y === 4) &&
      Math.max(Math.abs(lane.x - 5), Math.abs(lane.y - 4)) === 1,
    `manual: a taken square: the nearest free one (${show(lane)})`
  );

  // Two rooms claiming one square: the older keeps it, the other moves off
  const clash = new Map(manual);
  clash.set(r[2].id, { x: 5, y: 5 });
  const lay3 = computeTownDisplayLayout(rooms, clash);
  check(cellIs(lay3.pos(r[1].id), 5, 5), 'clash: the older room keeps the square');
  const sq = lay3.pos(r[2].id);
  check(
    !!sq && lay3.roomAt(sq.x, sq.y, 0) === r[2].id && !cellIs(sq, 5, 5),
    'clash: the other is drawn beside it'
  );

  // Every room gets one square of its own
  const seen = new Set<string>();
  let unique = true;
  for (const room of rooms) {
    const c = lay.pos(room.id)!;
    const k = `${c.x},${c.y},${room.z}`;
    if (seen.has(k)) unique = false;
    seen.add(k);
  }
  check(unique, 'manual: one room per square');

  // The cache recomputes on an edit, and only then
  const cache = createTownDisplayLayoutCache();
  const a = cache(town.id, rooms, manual);
  const b = cache(town.id, rooms, new Map(manual));
  const moved = new Map(manual);
  moved.set(r[2].id, { x: 9, y: 10 });
  const c = cache(town.id, rooms, moved);
  check(a === b, 'cache: the same arrangement is not recomputed');
  check(a !== c && cellIs(c.pos(r[2].id), 9, 10), 'cache: a move is');
  const d = cache(town.id, rooms, null);
  check(cellIs(d.pos(r[2].id), 2, 0), 'cache: no arrangement: the automatic layout');

  // A floater part seeds from the automatic layout only when needed
  let autoCalls = 0;
  applyManualLayout(
    rooms.filter((x) => x.id !== later[3].id),
    manual,
    () => {
      autoCalls++;
      return computeTownDisplayLayout(rooms);
    }
  );
  check(autoCalls === 0, 'manual: the automatic layout is not computed without a floater');
}

// 2. Moves
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['A', 0, 0, 0, ['e']],
      ['B', 1, 0, 0, ['e', 'w']],
      ['C', 2, 0, 0, ['w']],
      ['D', 0, 1, 0, []],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
    ]
  );
  const rooms = [...town.rooms.values()];
  const lay = computeTownDisplayLayout(rooms);
  const street = new Set([r[0].id, r[1].id, r[2].id]);
  const shift = planMove(rooms, lay, street, 1, 0);
  check(shift.blockedBy === null, 'move: a street shifts along itself');
  check(
    cellIs(shift.layout.get(r[0].id), 1, 0) && cellIs(shift.layout.get(r[2].id), 3, 0),
    'move: every room moves'
  );
  check(
    cellIs(shift.layout.get(r[3].id), 0, 1) && shift.layout.size === 4,
    'move: the layout holds every room'
  );
  const down = planMove(rooms, lay, new Set([r[0].id]), 0, 1);
  check(down.blockedBy === r[3].id, 'move: a room in the way refuses it');
}

// 3. Selection helpers
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['A', 0, 0, 0, ['e', 'u']],
      ['B', 1, 0, 0, ['w', 'se']],
      ['C', 2, 1, 0, ['nw']],
      ['Up', 0, 0, 1, ['d', 'e']],
      ['Up2', 1, 0, 1, ['w']],
      ['Alone', 5, 5, 0, []],
    ],
    [
      [0, 'e', 1],
      [1, 'se', 2],
      [0, 'u', 3],
      [3, 'e', 4],
    ]
  );
  const rooms = [...town.rooms.values()];
  const lay = computeTownDisplayLayout(rooms);
  const boxed = roomsInBox(rooms, lay, 0, { x: 2.4, y: 1.3 }, { x: 0.6, y: -0.5 });
  check(
    boxed.size === 2 && boxed.has(r[1].id) && boxed.has(r[2].id),
    'box: the rooms inside it, on its floor'
  );
  // Dragged from any corner to the opposite one: the same rooms
  const [lo, hi] = [
    { x: 0.6, y: -0.5 },
    { x: 2.4, y: 1.3 },
  ];
  const corners: [{ x: number; y: number }, { x: number; y: number }][] = [
    [lo, hi],
    [hi, lo],
    [
      { x: lo.x, y: hi.y },
      { x: hi.x, y: lo.y },
    ],
    [
      { x: hi.x, y: lo.y },
      { x: lo.x, y: hi.y },
    ],
  ];
  check(
    corners.every(([a, b]) => {
      const s = roomsInBox(rooms, lay, 0, a, b);
      return s.size === 2 && s.has(r[1].id) && s.has(r[2].id);
    }),
    'box: all four drag directions select the same rooms'
  );
  check(
    roomsInBox(rooms, lay, 1, lo, hi).size === 1 && roomsInBox(rooms, lay, 1, lo, hi).has(r[4].id),
    'box: on the floor above, only that floor'
  );
}

// 4. The store
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const other = store.createTown('Elsewhere');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Road', 1, 0, 0, ['e', 'w']],
      ['Shop', 2, 0, 0, ['w']],
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
    ]
  );
  const o = build(store, other, [['Hut', 0, 0, 0, []]], []);
  r[2].namedLinks['out'] = r[1].id;
  store.setLayout(
    town.id,
    new Map([
      [r[0].id, { x: 0, y: 0 }],
      [r[1].id, { x: 3, y: 0 }],
      [r[2].id, { x: 6, y: 0 }],
      [999, { x: 9, y: 9 }],
    ])
  );
  check(town.layout?.size === 3, 'store: a layout keeps known rooms only');
  const saved = JSON.parse(JSON.stringify(store.serialize())) as {
    towns: { id: number; layout?: unknown[] }[];
  };
  const own = saved.towns.find((t) => t.id === town.id)!;
  own.layout!.push(['x', 1, 2], [r[2].id, 1.5, 2], [12345, 1, 1]);
  const back = TownMapStore.deserialize(saved).get(town.id)!;
  check(
    back.layout?.size === 3 && back.layout.get(r[1].id)?.x === 3,
    `store: the layout survives a save, junk dropped (${back.layout?.size})`
  );
  check(
    saved.towns.find((t) => t.id === other.id)!.layout === undefined,
    'store: no layout: none saved'
  );

  // Delete the Road: everything naming it goes
  store.setAnchor(town, '0:1,1', r[1].id);
  town.entryRoomId = r[1].id;
  store.pos = { townId: town.id, roomId: r[1].id };
  store.teleportReturn = { townId: town.id, roomId: r[1].id };
  store.portalDests.set(`${town.id}:${r[1].id}:*`, { townId: other.id, roomId: o[0].id });
  store.portalDests.set(`${other.id}:${o[0].id}:*`, { townId: town.id, roomId: r[1].id });
  store.portalDests.set(`${other.id}:${o[0].id}:north`, { townId: town.id, roomId: r[0].id });
  const n = store.deleteRooms(town, [r[1].id, 4242]);
  check(n === 1 && !town.rooms.has(r[1].id), 'delete: the room goes (unknown ids ignored)');
  check(r[0].links.e === undefined && r[2].links.w === undefined, 'delete: links into it go');
  check(r[2].namedLinks['out'] === undefined, 'delete: named links into it go');
  check(
    town.anchors['0:1,1'] === undefined && town.entryRoomId === null,
    'delete: anchor and entry room go'
  );
  check(
    store.pos === null && store.teleportReturn === null,
    'delete: position and teleport return go'
  );
  check(
    store.portalDests.size === 1 && store.portalDests.has(`${other.id}:${o[0].id}:north`),
    'delete: portal memory naming it goes, the rest stays'
  );
  check(!town.layout?.has(r[1].id) && town.layout?.size === 2, 'delete: its square goes');
  check(town.grid.get('1,0,0') === undefined, 'delete: its grid cell is free');
  store.deleteRooms(other, [o[0].id]);
  check(store.get(other.id) === undefined, 'delete: an emptied town goes');

  // A fold drops the copy's square
  const t2 = store.createTown('Twins');
  const tw = build(
    store,
    t2,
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
  store.setLayout(t2.id, new Map(tw.map((x, i) => [x.id, { x: i * 2, y: 0 }])));
  store.fuseRooms(t2, tw[5].id, tw[1].id);
  check(!t2.layout?.has(tw[5].id) && t2.layout?.size === 5, "fold: the copy's square goes");

  // Same-town merge: moved rooms sit beside their new neighbors
  const t3 = store.createTown('Main');
  const main = build(
    store,
    t3,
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
  const floater = build(
    store,
    t3,
    [
      ['Square', 10, 5, 0, ['e', 'w', 'n']],
      ['Market', 10, 4, 0, ['s']],
    ],
    [[0, 'n', 1]]
  );
  store.setLayout(t3.id, new Map([...t3.rooms.values()].map((x) => [x.id, { x: x.x, y: x.y }])));
  const merged = store.mergeTowns(t3, floater[0].id, t3, main[1].id);
  check(!!merged, 'same-town merge: done');
  check(
    !t3.layout?.has(floater[1].id) && t3.rooms.has(floater[1].id),
    'same-town merge: a room moved beside its neighbors loses its old square'
  );
  const lay = computeTownDisplayLayout([...t3.rooms.values()], t3.layout);
  check(
    cellIs(lay.pos(floater[1].id), 1, -1),
    `same-town merge: drawn beside them (${show(lay.pos(floater[1].id))})`
  );
}

// 5. Copies
{
  const store = new TownMapStore();
  const town = store.createTown('Soriktos');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']], // 0 entry
      ['Onyx Street', 1, 0, 0, ['e', 'w']], // 1
      ['Onyx Street', 2, 0, 0, ['e', 'w', 'n']], // 2
      ['Port Street', 3, 0, 0, ['w']], // 3
      ['Onyx Street', 1, -2, 0, ['e', 'w']], // 4 copy, leads into 2
      ['Port Street', 5, -2, 0, ['w', 's']], // 5 copy chain
      ['Scrap Shop', 5, -1, 0, ['n']], // 6 real shop reached only via a copy
      ['Hermit Hut', 8, 8, 0, []], // 7 unreachable, unique name
      ['Port Street', 9, 9, 0, []], // 8 unreachable, but numbered (real)
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [2, 'e', 3],
      [5, 's', 6],
    ],
    [
      [4, 'e', 2],
      [5, 'w', 4],
    ]
  );
  town.entryRoomId = r[0].id;
  r[8].num = 'abc';
  const copies = store.unreachableCopies(town);
  check(
    copies.has(r[4].id) && copies.has(r[5].id),
    'copies: rooms nothing leads into, named like reachable ones'
  );
  check(!copies.has(r[6].id), 'copies: a real room hanging off a copy is no copy');
  check(!copies.has(r[7].id), 'copies: an unreachable room with a name of its own is no copy');
  check(!copies.has(r[8].id), 'copies: a numbered room is real');
  check(copies.size === 2, `copies: nothing else (${copies.size})`);
  // A portal arrival is a way in
  store.portalDests.set('9:9:*', { townId: town.id, roomId: r[5].id });
  check(!store.unreachableCopies(town).has(r[5].id), 'copies: a portal arrival is reachable');
  // No root at all: nothing to compare with
  const bare = store.createTown('Fragment');
  build(
    store,
    bare,
    [
      ['A', 0, 0, 0, []],
      ['A', 1, 0, 0, []],
    ],
    []
  );
  check(
    store.unreachableCopies(bare).size === 0,
    'copies: a town without a known way in flags nothing'
  );
}

// 6. Merge preview
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']],
      ['Market', 1, 0, 0, ['e', 'w', 'n']],
      ['Stall', 1, -1, 0, ['s']],
      ['Lane', 2, 0, 0, ['e', 'w']],
      ['Path', 3, 0, 0, ['e', 'w']],
      ['Track', 4, 0, 0, ['e', 'w']],
      ['Market', 5, 0, 0, ['w', 'n']],
      ['Stall', 5, -1, 0, ['s']],
      ['Other', 6, 0, 0, ['w']],
    ],
    [
      [0, 'e', 1],
      [1, 'n', 2],
      [1, 'e', 3],
      [3, 'e', 4],
      [4, 'e', 5],
      [5, 'e', 6],
      [6, 'n', 7],
    ]
  );
  const before = JSON.stringify(store.serialize());
  const plan = store.fusePlan(town, r[6].id, r[1].id);
  check(JSON.stringify(store.serialize()) === before, 'preview: changes nothing');
  check(plan?.size === 2, `preview: the copy and its neighbor's copy (${plan?.size})`);
  check(store.fusePlan(town, r[6].id, r[8].id) === null, 'preview: different names: no merge');
  check(
    store.fuseRooms(town, r[6].id, r[1].id) === plan?.size,
    'preview: the merge folds what it said'
  );
}

// 7. The localizer forgets deleted rooms
{
  const store = new TownMapStore();
  const town = store.createTown('Gate');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 1, 0, ['e', 'n']],
      ['Onyx Street', 1, 0, 0, ['e', 'w']],
      ['Onyx Street', 2, 0, 0, ['w']],
    ],
    [[1, 'e', 2]]
  );
  r[0].links.n = r[1].id;
  r[2].num = 'o2';
  r[2].numFirm = true; // a twin's number moves the position only when confirmed
  const loc = new TownLocalizer(store);
  store.pos = { townId: town.id, roomId: r[0].id };
  loc.onLogin();
  loc.onRoomBlock(block('Gate', ['e', 'n']), null, 1000);
  loc.trackCommand('n', 2000);
  loc.onRoomBlock(block('Onyx Street', ['e', 'w']), null, 3000);
  // The editor deletes the Gate (the room the player came from)
  store.deleteRooms(town, [r[0].id]);
  loc.onRoomsRemoved(town.id, new Map([[r[0].id, null]]));
  const info = parseRoomInfo(
    JSON.stringify({
      exits: { east: '', west: '' },
      area: 'nonhex',
      name: 'Onyx Street: x \n< e w >',
      num: 'o2',
    })
  )!;
  let threw = false;
  let kind = '';
  try {
    kind = loc.onRoomInfo(info).kind;
  } catch {
    threw = true;
  }
  check(!threw && kind === 'moved', `forget: the number still places the player (${kind})`);
  check(
    !town.rooms.has(r[0].id) && store.pos?.roomId === r[2].id,
    'forget: no link revived into a deleted room'
  );
}

// 8. Merge rules
{
  const store = new TownMapStore();
  const town = store.createTown('Soriktos');
  const r = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']], // 0
      ['Onyx Street', 1, 0, 0, ['e', 'w']], // 1
      ['Onyx Street', 2, 0, 0, ['e', 'w']], // 2
      ['Onyx Street', 3, 0, 0, ['e', 'w']], // 3
      ['Plaza', 4, 0, 0, ['w']], // 4
      ['Onyx Street', 2, -3, 0, ['e', 'w']], // 5 copy of 2: leads into 3, nothing back
      ['Tower', 6, 6, 0, ['d']], // 6
      ['Tower', 6, 6, 1, ['u']], // 7 the same name up a stair
      ['Hut', 9, 9, 0, []], // 8
      ['Hut', 9, 8, 0, []], // 9 linked to 8 by a named exit only
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [2, 'e', 3],
      [3, 'e', 4],
      [6, 'u', 7],
    ],
    [[5, 'e', 3]]
  );
  r[9].namedLinks['back'] = r[8].id;
  check(
    linkedDirectly(r[2], r[3]) && linkedDirectly(r[3], r[2]),
    'neighbors: the middle Onyx Street and the next one are two real rooms'
  );
  check(linkedDirectly(r[6], r[7]), 'neighbors: a stair between two same-named rooms counts');
  check(
    linkedDirectly(r[8], r[9]) && linkedDirectly(r[9], r[8]),
    'neighbors: a named exit counts, either way round'
  );
  check(
    !linkedDirectly(r[5], r[2]) && !linkedDirectly(r[2], r[5]),
    'neighbors: a copy and its original are not linked to each other'
  );
  check(linkedDirectly(r[5], r[3]), 'neighbors: a one-way link counts');

  // Dropping onto a twin
  const rooms = [...town.rooms.values()];
  // (Drawn on the store's cells: this is about drops, not the layout)
  const lay = applyManualLayout(rooms, new Map(rooms.map((x) => [x.id, x])), () =>
    computeTownDisplayLayout(rooms)
  );
  const one = new Set([r[5].id]);
  check(
    dropTarget(lay, r[5], one, 0, 3) === r[2].id,
    'drop: a room dropped on another lands on it'
  );
  check(dropTarget(lay, r[5], one, 0, 2) === null, 'drop: an empty square: nothing');
  const street = new Set([r[1].id, r[2].id, r[3].id]);
  check(
    dropTarget(lay, r[1], street, 1, 0) === null,
    'drop: a square another moving room leaves is no target'
  );
  check(
    dropTarget(lay, r[3], street, 1, 0) === r[4].id,
    'drop: the end of a dragged street lands on the room beyond'
  );
  // A selection of copies (the Copies button): the one under the pointer
  // goes onto its twin, another selected room is blocked first
  const t2 = store.createTown('Market');
  const m = build(
    store,
    t2,
    [
      ['Stall', 0, 0, 0, []], // 0 original
      ['Well', 0, 1, 0, []], // 1
      ['Bench', 0, 2, 0, []], // 2
      ['Bench', 3, 1, 0, []], // 3 copy of the bench, selected too (id lower than the next)
      ['Stall', 3, 0, 0, []], // 4 copy of the stall, grabbed
    ],
    []
  );
  const mRooms = [...t2.rooms.values()];
  const mLay = computeTownDisplayLayout(mRooms);
  const selection = new Set([m[3].id, m[4].id]);
  const plan = planMove(mRooms, mLay, selection, -3, 0);
  check(
    plan.blockedBy === m[1].id,
    `drop: the selection is blocked first by the well (${plan.blockedBy})`
  );
  check(
    dropTarget(mLay, m[4], selection, -3, 0) === m[0].id,
    'drop: the grabbed copy still finds its twin'
  );
}

// 9. The editor's keys
{
  const key = (k: string, mods: Partial<Record<'ctrl' | 'meta' | 'alt' | 'shift', boolean>> = {}) =>
    isMapEditorKey({
      key: k,
      ctrlKey: !!mods.ctrl,
      metaKey: !!mods.meta,
      altKey: !!mods.alt,
      shiftKey: !!mods.shift,
    });
  check(key('Escape') && key('ArrowLeft') && key('ArrowDown'), 'keys: Esc and the arrows');
  check(key('ArrowRight', { shift: true }), 'keys: Shift+arrow still nudges');
  check(
    !key('ArrowLeft', { ctrl: true }) && !key('ArrowUp', { alt: true }),
    'keys: Ctrl/Alt+arrow are not'
  );
  check(
    key('z', { ctrl: true }) && key('Z', { ctrl: true }) && key('z', { meta: true }),
    'keys: Ctrl+Z'
  );
  check(
    !key('z') && !key('z', { ctrl: true, shift: true }) && !key('z', { ctrl: true, alt: true }),
    'keys: a plain z, Ctrl+Shift+Z, Ctrl+Alt+Z are not'
  );
  check(!key('F5') && !key('a') && !key('Enter'), "keys: anything else is a macro's");
}

// 10. Undo history
{
  const stacks: LayoutUndoStacks = new WeakMap();
  const [townA, townB, townC] = [{}, {}, {}];
  const step = (what: string): LayoutUndo => ({
    layout: new Map([[1, { x: 0, y: 0 }]]),
    what,
    floor: 0,
  });
  pushUndo(stacks, townA, step('moving A'), 3);
  pushUndo(stacks, townB, step('moving B'), 3);
  pushUndo(stacks, townA, step('moving C'), 3);
  check(peekUndo(stacks, townA)?.what === 'moving C', 'undo: the newest step is next');
  check(takeUndo(stacks, townA)?.what === 'moving C', 'undo: takes the newest step');
  check(peekUndo(stacks, townB)?.what === 'moving B', 'undo: another town keeps its own history');
  check(takeUndo(stacks, townA)?.what === 'moving A', 'undo: then the one before');
  check(takeUndo(stacks, townA) === null, 'undo: then nothing');
  for (const w of ['1', '2', '3', '4', '5']) pushUndo(stacks, townC, step(w), 3);
  check(
    stacks.get(townC)?.length === 3 && stacks.get(townC)?.[0].what === '3',
    'undo: only the newest steps are kept'
  );
  check(peekUndo(stacks, null) === null, 'undo: no town, no step');
}

// 10b. Another character's map numbers its towns from 0 too: a town there
//      with the same id never reaches this one's history, even when it has
//      no room of the ids the first town's rooms have (an id-keyed history
//      checked one room, and applied the step to the other character's town)
{
  const stacks: LayoutUndoStacks = new WeakMap();
  const storeA = new TownMapStore();
  const townA = storeA.createTown('Gate');
  build(storeA, townA, [['Gate', 0, 0, 0, []]], []);
  const storeB = new TownMapStore();
  const townB = storeB.createTown('Gate');
  check(townA.id === townB.id, 'undo across maps: setup, the two towns share an id');
  pushUndo(stacks, townA, { layout: null, what: 'moving Gate', floor: 0 }, 9);
  check(
    peekUndo(stacks, townB) === null && takeUndo(stacks, townB) === null,
    "undo across maps: the other character's town has none of this history"
  );
  check(
    takeUndo(stacks, townA)?.what === 'moving Gate',
    'undo across maps: the first town keeps it'
  );
  // A map loaded again (deserialize) makes new towns: an old history is not theirs
  pushUndo(stacks, townA, { layout: null, what: 'moving Gate', floor: 0 }, 9);
  const reloaded = TownMapStore.deserialize(JSON.parse(JSON.stringify(storeA.serialize())));
  check(
    takeUndo(stacks, reloaded.get(townA.id)!) === null,
    'undo across maps: a reloaded map starts without history'
  );
}

// 11. A hand merge never folds two rooms of the map together beside the
//     pair the player chose: on a street of identical rooms, a copy dropped
//     onto the wrong twin used to fold the real rooms beside them too
{
  const store = new TownMapStore();
  const town = store.createTown('Soriktos');
  const st = build(
    store,
    town,
    [
      ['Gate', 0, 0, 0, ['e']], // 0 entry
      ['Onyx Street', 1, 0, 0, ['e', 'w']], // 1
      ['Onyx Street', 2, 0, 0, ['e', 'w']], // 2
      ['Onyx Street', 3, 0, 0, ['e', 'w']], // 3
      ['Onyx Street', 4, 0, 0, ['e', 'w']], // 4
      ['Onyx Street', 5, 0, 0, ['e', 'w']], // 5
      ['Onyx Street', 6, 0, 0, ['w']], // 6
      ['Onyx Street', 2, -3, 0, ['e', 'w']], // 7 copy of 2: walking east from it reached 3
      ['Onyx Street', 2, 3, 0, ['e', 'w']], // 8 a copy chain: copy of 2 ...
      ['Onyx Street', 3, 3, 0, ['e', 'w']], // 9 ... and of 3, walking on reached 4
    ],
    [
      [0, 'e', 1],
      [1, 'e', 2],
      [2, 'e', 3],
      [3, 'e', 4],
      [4, 'e', 5],
      [5, 'e', 6],
      [8, 'e', 9],
    ],
    [
      [7, 'e', 3],
      [9, 'e', 4],
    ]
  );
  town.entryRoomId = st[0].id;
  const id = (i: number) => st[i].id;
  check(
    store.unreachableCopies(town).size === 3,
    `hand merge: the copies are flagged (${[...store.unreachableCopies(town)]})`
  );
  const reached = store.reachableRooms(town);
  check(
    reached.has(id(5)) && !reached.has(id(7)) && !reached.has(id(9)),
    'hand merge: the map reaches the street, not the copies'
  );
  const before = JSON.stringify(store.serialize());
  const right = planHandMerge(store, town, id(7), id(2));
  check(
    right?.doubt === null && right.plan.size === 1,
    'hand merge: a copy onto the room it copies'
  );
  for (const [a, b, what] of [
    [7, 4, 'onto the wrong twin'],
    [4, 7, 'the wrong twin onto the copy'],
    [1, 3, 'two real rooms two apart'],
  ] as const) {
    const m = planHandMerge(store, town, id(a), id(b));
    check(
      m?.doubt === 'mapped' && m.plan.size === 1,
      `hand merge: ${what}: warned, and no other real room folds (${JSON.stringify(m)})`
    );
  }
  const chain = planHandMerge(store, town, id(8), id(2));
  check(
    chain?.doubt === null && chain.plan.size === 2 && chain.plan.get(id(9)) === id(3),
    'hand merge: a copied street folds along with its copy'
  );
  const chainBack = planHandMerge(store, town, id(2), id(8));
  check(chainBack?.doubt === null && chainBack.plan.size === 2, 'hand merge: either way round');
  const next = planHandMerge(store, town, id(2), id(3));
  check(
    next?.doubt === 'neighbors' && next.plan.size === 1,
    'hand merge: two rooms that lead into each other: warned, merged alone'
  );
  check(
    planHandMerge(store, town, id(7), id(0)) === null,
    'hand merge: rooms of different names never merge'
  );
  check(JSON.stringify(store.serialize()) === before, 'hand merge: planning changes nothing');
}

// 11b. The copies a one-step slip makes (Gilmore, Dec 23 2026): the dead
//      `w` in the petshop linked it west to a second corner. The copy is
//      reached over that link and differs in its number, yet the player can
//      merge it, and the false link goes with it.
{
  const store = new TownMapStore();
  const town = store.createTown('Gilmore');
  const g = build(
    store,
    town,
    [
      ['Market', 0, 0, 0, ['w']], // 0 entry
      ['Corner', -1, 0, 0, ['e', 'n', 's', 'w']], // 1
      ['Petshop', -1, -1, 0, ['s', 'w']], // 2
      ['Corner', -2, -1, 0, ['e', 'n', 's', 'w']], // 3 the copy
      ['Boardwalk', -1, 1, 0, ['n']], // 4
      ['Boardwalk', -2, 0, 0, ['n']], // 5 its copy
    ],
    [
      [0, 'w', 1],
      [1, 'n', 2],
      [1, 's', 4],
      [2, 'w', 3],
      [3, 's', 5],
    ]
  );
  town.entryRoomId = g[0].id;
  g[1].num = 'aaa';
  g[3].num = 'bbb';
  const m = planHandMerge(store, town, g[3].id, g[1].id);
  check(m?.doubt === 'differ', 'slip copy: the numbers speak against it, the player decides');
  if (m) store.fuseRooms(town, g[3].id, g[1].id, handFuseOptions(m));
  check(!town.rooms.has(g[3].id) && town.rooms.size === 5, 'slip copy: merged alone');
  check(
    g[2].links.w === undefined && g[2].links.s === g[1].id && g[1].links.n === g[2].id,
    'slip copy: the false exit goes, the real one stays'
  );
  check(g[1].num === undefined, 'slip copy: numbers that disagree wait for the next message');
  const m2 = planHandMerge(store, town, g[5].id, g[4].id);
  if (m2) store.fuseRooms(town, g[5].id, g[4].id, handFuseOptions(m2));
  check(
    town.rooms.size === 4 && g[4].links.n === g[1].id && g[1].links.s === g[4].id,
    'slip copy: the next one merges after it'
  );
}

// 12. Ctrl+Z after the mapper re-placed rooms: a same-town merge draws a
//     fragment beside the street it joined (its squares are dropped); an
//     undo of an earlier move must not put it back where it floated
{
  const store = new TownMapStore();
  const town = store.createTown('Main');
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
  const floater = build(
    store,
    town,
    [
      ['Square', 10, 5, 0, ['e', 'w', 'n']],
      ['Market', 10, 4, 0, ['s']],
    ],
    [[0, 'n', 1]]
  );
  const rooms = () => [...town.rooms.values()];
  // Two moves: the Pier one square down, then the Gate one square up
  const stacks: LayoutUndoStacks = new WeakMap();
  const commit = (ids: number[], dx: number, dy: number) => {
    const lay = computeTownDisplayLayout(rooms(), town.layout);
    const plan = planMove(rooms(), lay, new Set(ids), dx, dy);
    pushUndo(stacks, town, { layout: town.layout ?? null, what: 'move', floor: 0 }, 9);
    store.setLayout(town.id, plan.layout);
  };
  commit([main[3].id], 0, 1);
  commit([main[0].id], 0, -1);
  check(cellIs(town.layout?.get(floater[1].id), 10, 4), 'undo: the fragment had its own square');
  // The mapper joins the fragment onto the Square
  check(!!store.mergeTowns(town, floater[0].id, town, main[1].id), 'undo: the mapper merged');
  check(
    !town.layout?.has(floater[1].id),
    'undo: the merge dropped the square of the room it moved'
  );
  const step = takeUndo(stacks, town)!;
  store.setLayout(town.id, restoredLayout(step.layout, town.layout ?? null));
  const lay = computeTownDisplayLayout(rooms(), town.layout);
  check(
    cellIs(lay.pos(main[0].id), 0, 0) && cellIs(lay.pos(main[3].id), 3, 1),
    'undo: the move is undone'
  );
  check(
    cellIs(lay.pos(floater[1].id), 1, -1),
    `undo: the market stays beside the Square it joined (${show(lay.pos(floater[1].id))})`
  );
  // Undoing "Auto layout" (nothing hand-placed now): everything comes back
  const back = new Map([[main[0].id, { x: 5, y: 5 }]]);
  check(
    restoredLayout(back, null) === back,
    'undo: from Auto layout the arrangement returns whole'
  );
  check(restoredLayout(null, back) === null, 'undo: back to Auto layout');
}

if (failed > 0) {
  console.error(`${failed} map editor assertion(s) failed`);
  process.exit(1);
}
console.log('PASS: town map editor: layouts, moves, deletes, copies, merges, saves');
