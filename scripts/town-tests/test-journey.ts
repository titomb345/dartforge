/**
 * Trips between towns (src/lib/journey.ts) and the doorways they go through
 * (src/lib/townDoorways.ts). A small game answers what the trip sends: two
 * towns on a strip of hexes, driven through the real walk executors, town
 * localizer and map stores, wired in the order useMapTracker wires them (the
 * hex localizer is played by the game: it places every view right away).
 *
 *  A. Doorways are learned: walking out and in records the hex, the room and
 *     the command; of several ways in typed at once the one the game took;
 *     the movement mode's verb is left off; a portal, "back" and a login
 *     teach nothing. They survive a save, follow folds, merges, deletes and
 *     joined islands, and an outvoted command gives way.
 *  B. A map saved before doorways were recorded: the way out is the room's
 *     one unwalked exit, the way in comes from the landmarks, and anchors on
 *     hexes with nothing to enter are left out when there is a better one.
 *  C. A trip from a room of one town to a room of another; the first way in
 *     tried fails; the doorway it used is learned. From a hex; to a hex; and
 *     within a town whose two parts only connect outside.
 *  D. What stops it: a move of the player's, a locked way in, no way in
 *     found, a room where the hex should be, another town, the dark, no
 *     answer, cancel (one message each, and nothing sent after). A look or a
 *     survey typed on the way does not.
 *  E. A map correction mid-walk plans again; the action blocker holds the
 *     steps through a doorway; an unknown position is waited for, not for
 *     ever.
 *  F. Without a way, it says which town's doorway is missing, and sends
 *     nothing.
 *  G. Portals: used when shorter and the character can light them (known by
 *     their own touch lighting one); through the hub and on; one that stays
 *     dead sends the trip on foot; a look on the way changes nothing. From
 *     the hexes, through a town that is not the goal, for its portal.
 */
import { HexMapStore, type HexPos } from '../../src/lib/hexMap';
import { applyDirection, parseDirection, type Direction } from '../../src/lib/hexUtils';
import { HexWalkExecutor } from '../../src/lib/hexWalk';
import { JourneyExecutor } from '../../src/lib/journey';
import {
  EnterTracker,
  enterCommand,
  guessWayOut,
  guessWaysIn,
  learnWay,
  townDoorways,
  townsByHex,
  waysOut,
} from '../../src/lib/townDoorways';
import { PortalUse } from '../../src/lib/portals';
import { dispatchTownLine } from '../../src/lib/townLineEvents';
import { TownLocalizer } from '../../src/lib/townLocalizer';
import { TownMapStore, hexAnchorKey, type Town, type TownRoom } from '../../src/lib/townMap';
import { parseTownExits, type TownDir, type TownRoomBlock } from '../../src/lib/townParser';
import { TownWalkExecutor } from '../../src/lib/townWalk';
import { FakeTimers } from '../lib/fakeTimers';

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures++;
  }
};
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const block = (name: string, exits: string): TownRoomBlock => ({
  name,
  descFirst: `${name} is a place in town, described at a usable length.`,
  desc: `${name} is a place in town, described at a usable length.  It is bright.`,
  exits: parseTownExits(exits),
});

const EXITS: Record<string, string> = {
  'East Gate': 'There are two exits: east and west.',
  'High Street': 'There are two exits: east and west.',
  Market: 'There is one obvious exit: east.',
  'Cave Mouth': 'There are two exits: down and up.',
  'Deep Cave': 'There is one obvious exit: up.',
  'Portal Chamber': 'There is one obvious exit: east.',
};

/** Alder (a town at 0,0, its gate out to the east) and Barrow (a cave at
 *  4,0, out by "up") on a row of plains */
function world() {
  const hexes = new HexMapStore();
  for (let q = -1; q <= 6; q++) hexes.paint(0, q, 0, 'plains', 0);
  hexes.get(0, 0, 0)!.landmarks = ['a small town'];
  hexes.get(0, 4, 0)!.landmarks = ['a jagged cave in the side of a mountain'];
  const towns = new TownMapStore();
  const add = (town: Town, name: string, x: number, z = 0) =>
    towns.addRoom(town, block(name, EXITS[name]), x, 0, z, 0);
  const alder = towns.createTown('Alder');
  const gate = add(alder, 'East Gate', 0);
  const street = add(alder, 'High Street', -1);
  const market = add(alder, 'Market', -2);
  towns.link(alder, gate, 'w', street);
  towns.link(alder, street, 'w', market);
  const barrow = towns.createTown('Barrow');
  const mouth = add(barrow, 'Cave Mouth', 0);
  const deep = add(barrow, 'Deep Cave', 0, -1);
  towns.link(barrow, mouth, 'd', deep);
  alder.anchors['0:0,0'] = gate.id;
  barrow.anchors['0:4,0'] = mouth.id;
  return { hexes, towns, alder, gate, street, market, barrow, mouth, deep };
}

type World = ReturnType<typeof world>;

/** The game, and everything wired to it */
function setup(w: World) {
  const loc = new TownLocalizer(w.towns);
  const g = {
    ...w,
    loc,
    now: 100_000,
    sent: [] as string[],
    echoes: [] as string[],
    held: false,
    /** The hex map doesn't know where the player is */
    blind: false,
    /** Answers to commands, before the world's own (null: no answer) */
    script: new Map<string, (() => void) | null>(),
    /** The ways in, by hex */
    ways: new Map<string, [string, Town, TownRoom]>([
      ['0,0', ['enter town', w.alder, w.gate]],
      ['4,0', ['enter hole', w.barrow, w.mouth]],
    ]),
    ways_out: new Map<TownRoom, [string, number]>([
      [w.gate, ['e', 0]],
      [w.mouth, ['u', 4]],
    ]),
    /** Where a room's unmapped exit leads */
    answerFrom: new Map<TownRoom, () => void>(),
    /** Where the player really is */
    at: null as { town: Town; room: TownRoom } | { q: number } | null,
    replies: [] as (() => void)[],
    timers: null as unknown as FakeTimers,
    hexWalk: null as unknown as HexWalkExecutor,
    townWalk: null as unknown as TownWalkExecutor,
    trip: null as unknown as JourneyExecutor,
    /** The character can take portals */
    knight: false,

    /** Every command, sent or typed, in useMapTracker's order */
    command(cmd: string): void {
      g.hexWalk.onCommand(cmd);
      g.townWalk.onCommand(cmd, g.now);
      g.trip.onCommand(cmd);
      loc.trackCommand(cmd, g.now);
      const scripted = g.script.get(cmd);
      if (scripted === undefined) g.replies.push(() => g.answer(cmd));
      else if (scripted) g.replies.push(scripted);
    },
    line(text: string): void {
      const events = dispatchTownLine(text, loc, g.now);
      g.trip.onLineEvents(events);
      g.townWalk.onLineEvents(events);
    },
    fail(): void {
      g.trip.onMoveFailed();
      if (loc.active) {
        loc.onMoveFailed();
        g.townWalk.onMoveFailed();
      } else g.hexWalk.cancel('movement blocked');
    },
    room(town: Town, room: { name: string }, exits = EXITS[room.name]): void {
      const anchor = w.hexes.pos ? hexAnchorKey(0, w.hexes.pos.q, 0) : null;
      g.at = { town, room: room as TownRoom };
      const res = loc.onRoomBlock(block(room.name, exits), anchor, g.now);
      if (!g.trip.onRoom(res)) g.townWalk.onResolution(res);
    },
    view(q: number, moved: Direction | null): void {
      g.at = { q };
      loc.onWilderness();
      g.townWalk.onWilderness();
      w.hexes.pos = { island: 0, q, r: 0 };
      loc.noteOutdoorPosition(g.blind ? null : hexAnchorKey(0, q, 0));
      const kind = moved ? 'expected' : 'stationary';
      g.hexWalk.onResolution({ kind, pos: w.hexes.pos, moved, conflicts: 0 });
      g.trip.onOutdoors();
    },
    answer(cmd: string): void {
      const at = g.at!;
      if (cmd === 'look' || cmd === 'survey') {
        if ('q' in at) g.view(at.q, null);
        else g.room(at.town, at.room);
        return;
      }
      if ('q' in at) {
        const way = g.ways.get(`${at.q},0`);
        const dir = parseDirection(cmd);
        if (way?.[0] === cmd) g.room(way[1], way[2]);
        else if (dir) {
          const to = applyDirection({ q: at.q, r: 0 }, dir);
          if (to.r === 0) g.view(to.q, dir);
          else g.fail();
        } else g.line('What ?');
        return;
      }
      const out = g.ways_out.get(at.room);
      const to = at.room.links[cmd as TownDir];
      if (out?.[0] === cmd) g.view(out[1], null);
      else if (to !== undefined) g.room(at.town, at.town.rooms.get(to)!);
      else if (g.answerFrom.has(at.room)) g.answerFrom.get(at.room)!();
      else g.line('What ?');
    },
    /** The game answers everything, a little time passing each round */
    async run(rounds = 60): Promise<void> {
      for (let i = 0; i < rounds; i++) {
        await settle();
        g.now += 200;
        g.replies.shift()?.();
        g.timers.run();
      }
      await settle();
    },
    /** Put the player in a room, or on a hex */
    put(place: { town: Town; room: TownRoom } | { q: number }): void {
      g.at = place;
      if ('q' in place) {
        w.hexes.pos = { island: 0, q: place.q, r: 0 } as HexPos;
        loc.active = false;
      } else {
        loc.active = true;
        w.towns.pos = { townId: place.town.id, roomId: place.room.id };
      }
    },
    stopped: () => g.echoes.filter((e) => e.includes('stopped')),
  };
  g.timers = new FakeTimers(() => g.now);
  const common = {
    send: async (cmd: string) => {
      g.sent.push(cmd);
      g.command(cmd);
    },
    sendsHeld: () => g.held,
    echo: (m: string) => g.echoes.push(m),
    changed: () => {},
    timers: g.timers,
  };
  g.hexWalk = new HexWalkExecutor(common);
  g.townWalk = new TownWalkExecutor({
    ...common,
    map: () => w.towns,
    localizer: () => loc,
    doorKeys: () => 1,
    indoors: () => loc.active,
    now: () => g.now,
  });
  g.trip = new JourneyExecutor({
    ...common,
    towns: () => w.towns,
    hexes: () => w.hexes,
    place: () => {
      if (loc.active) return w.towns.pos ? { kind: 'room', pos: w.towns.pos } : null;
      return g.blind || !w.hexes.pos ? null : { kind: 'hex', hex: w.hexes.pos };
    },
    oldestMove: () => loc.pendingMoves.find((m) => m.kind !== 'look')?.at ?? null,
    townWalk: () => g.townWalk,
    hexWalk: () => g.hexWalk,
    portals: () => (g.knight ? w.towns.portalLinks() : []),
    doorKeys: () => 1,
    now: () => g.now,
  });
  return g;
}

const toRoom = (town: Town, room: TownRoom) =>
  ({ kind: 'room', townId: town.id, roomId: room.id }) as const;
const toHex = (q: number) => ({ kind: 'hex', hex: { island: 0, q, r: 0 } }) as const;
/** Where the trip under way goes (null: none) */
const going = (g: ReturnType<typeof setup>) => g.trip.trip?.label ?? null;
const inRoom = (g: ReturnType<typeof setup>, room: TownRoom) =>
  g.loc.active && g.towns.room(g.towns.pos) === room;

// --- A: learning ----------------------------------------------------------------
{
  const g = setup(world());
  g.put({ town: g.alder, room: g.gate });
  g.command('e');
  await g.run(2);
  const way = g.alder.ways?.[0];
  check(
    g.alder.ways?.length === 1 && way?.hex === '0:0,0' && way.out?.cmd === 'e',
    `A: the way out (${JSON.stringify(g.alder.ways)})`
  );
  // An alias tries three ways in: the game took the second
  g.ways.set('0,0', ['enter graveyard', g.alder, g.gate]);
  for (const c of ['enter glade', 'enter graveyard', 'enter grave']) g.command(c);
  await g.run(5);
  check(way?.in?.cmd === 'enter graveyard', `A: the way in taken (${JSON.stringify(way)})`);

  check(enterCommand('lead enter town') === 'enter town', 'A: no movement mode verb');
  check(enterCommand('enter portal') === null, 'A: a portal is no way in');
  check(enterCommand('n') === null && enterCommand('equip held') === null, 'A: other commands');
  const t = new EnterTracker();
  t.onCommand('enter pier', 0);
  t.onUnknownCommand(null); // "What ?" to a typo before it
  check(t.take(100) === 'enter pier', 'A: the only one typed is the one');
  t.onCommand('enter cave', 0);
  check(t.take(60_000) === null, 'A: typed long ago');

  // "back" is a way out only where the room lists it
  const b = setup(world());
  b.put({ town: b.alder, room: b.gate });
  b.script.set('back', () => b.view(0, null));
  b.command('back');
  await b.run(2);
  check(b.alder.anchors['0:0,0'] === b.gate.id && !b.alder.ways, 'A: "back" teaches no way out');

  // After a login the hex is no doorway until a view places the player
  const l = setup(world());
  l.put({ q: 0 });
  l.loc.onLogin();
  l.command('enter town');
  await l.run(2);
  check(l.loc.active && !l.alder.ways, 'A: a login teaches nothing');

  // Votes
  const town = world().alder;
  for (const c of ['w', 'w', 'sw', 'w']) learnWay(town, '0:0,0', 0, 'out', c);
  check(town.ways?.[0].out?.cmd === 'w', 'A: one stray command changes nothing');
  for (let i = 0; i < 4; i++) learnWay(town, '0:0,0', 0, 'out', 'sw');
  check(town.ways?.[0].out?.cmd === 'sw', 'A: a lasting change wins');
}
{
  // Kept with the map
  const w = world();
  learnWay(w.alder, '0:0,0', w.gate.id, 'out', 'e');
  learnWay(w.barrow, '3:1,1', w.mouth.id, 'in', 'enter cave');
  const saved = JSON.parse(JSON.stringify(w.towns.serialize()));
  saved.towns[0].ways.push({ hex: 'junk', roomId: 0 }, null, {
    hex: '0:1,0',
    roomId: 99,
    out: { cmd: 'e', n: 1 },
  });
  const back = TownMapStore.deserialize(saved);
  check(
    JSON.stringify(back.get(w.alder.id)?.ways) === JSON.stringify(w.alder.ways),
    `A: saved and loaded (${JSON.stringify(back.get(w.alder.id)?.ways)})`
  );
  w.towns.rekeyAnchors(3, 0, 3, -1);
  check(w.barrow.ways?.[0].hex === '0:4,0', 'A: follows a joined island');
  const copy = w.towns.addRoom(w.alder, block('East Gate', EXITS['East Gate']), 0, 5, 0, 0);
  learnWay(w.alder, '0:0,0', copy.id, 'in', 'enter town');
  w.towns.fuseRooms(w.alder, copy.id, w.gate.id, { byHand: true, alone: true });
  check(
    w.alder.ways?.length === 1 && w.alder.ways[0].in?.cmd === 'enter town' && !!w.alder.ways[0].out,
    `A: a fold joins them (${JSON.stringify(w.alder.ways)})`
  );
  w.towns.deleteRooms(w.alder, [w.gate.id]);
  check(!w.alder.ways, 'A: gone with its room');
  w.towns.forgetHexes();
  check(!w.barrow.ways && Object.keys(w.barrow.anchors).length === 0, 'A: gone with the hexes');
}

// --- B: maps from before doorways were recorded ----------------------------------
{
  const w = world();
  check(guessWayOut(w.gate) === 'e' && guessWayOut(w.mouth) === 'u', 'B: the unwalked exit');
  check(guessWayOut(w.street) === null, 'B: a street with every exit walked has none');
  const plaza = w.towns.addRoom(
    w.alder,
    block('Plaza', 'There are three exits: north, south and out.'),
    9,
    9,
    0,
    0
  );
  check(guessWayOut(plaza) === 'out', 'B: "out" among unexplored exits');
  plaza.namedExits = [];
  check(guessWayOut(plaza) === null, 'B: two unexplored exits: not known');
  check(guessWaysIn(['a large port city']).join() === 'enter town,enter city', 'B: a city');
  check(
    guessWaysIn(['a path leading to a fortress on a crag'])[0] === 'enter path',
    'B: a path to a fortress'
  );
  check(
    guessWaysIn(['a cabin at the base of a mountain']).includes('approach cabin'),
    'B: a cabin that is approached'
  );
  check(guessWaysIn(['a ragged chasm in the ground'])[0] === 'enter cave', 'B: a chasm');

  w.alder.anchors['0:2,0'] = w.gate.id; // learned while the map was lost
  let doors = townDoorways(w.alder, w.towns, w.hexes);
  check(doors.length === 1 && doors[0].hex.q === 0, 'B: no town in an empty field');
  // ... but the only one there is stays
  delete w.alder.anchors['0:0,0'];
  doors = townDoorways(w.alder, w.towns, w.hexes);
  check(doors.length === 1 && doors[0].hex.q === 2, 'B: unless it is all there is');
  w.alder.anchors['0:0,0'] = w.gate.id;
  // A doorway walked since beats every older anchor of that room
  learnWay(w.alder, '0:0,0', w.gate.id, 'out', 'e');
  w.hexes.get(0, 2, 0)!.landmarks = ['a distant town'];
  doors = townDoorways(w.alder, w.towns, w.hexes);
  check(doors.length === 1 && doors[0].out === 'e', 'B: a walked doorway replaces the guesses');
  // A place that moves about (a fountain): each spot far from the walked one
  // with something to enter on it stays, as an anchor or a walked doorway
  w.hexes.paint(0, 9, 0, 'woods', 1);
  w.hexes.addLandmark(0, 9, 0, 'a hidden path', 1);
  w.alder.anchors['0:9,0'] = w.gate.id;
  const spots = () => townDoorways(w.alder, w.towns, w.hexes).map((d) => d.hex.q);
  check(spots().join() === '0,9', `B: a far spot is kept (${spots()})`);
  learnWay(w.alder, '0:9,0', w.gate.id, 'in', 'enter path');
  for (let i = 0; i < 5; i++) learnWay(w.alder, '0:0,0', w.gate.id, 'out', 'e');
  check(spots().join() === '0,9', `B: also when walked less (${spots()})`);
  // Clearing the hex: no entrance, no landmark, the hex itself stays
  w.hexes.setNotes(0, 9, 0, 'mine');
  check(w.towns.townsAtHex('0:9,0')[0] === w.alder, 'B: whose entrance it is');
  w.towns.forgetHex('0:9,0');
  w.hexes.clearPlaces(0, 9, 0);
  const cleared = w.hexes.get(0, 9, 0)!;
  check(spots().join() === '0', `B: cleared (${spots()})`);
  check(
    cleared.landmarks.length === 0 && cleared.terrain === 'woods' && cleared.notes === 'mine',
    'B: the hex stays'
  );
  w.hexes.setMarker(0, 9, 0, 'none');
  w.hexes.clearPlaces(0, 9, 0);
  check(cleared.marker === 'none', 'B: "No icon" stays');
  const outs = () => JSON.stringify([...waysOut(w.alder, w.towns, w.hexes)]);
  check(
    outs() === `[[${w.gate.id},{"cmd":"e","hexes":[{"island":0,"q":0,"r":0,"terrain":"plains"}]}]]`,
    `B: ways out (${outs()})`
  );
  // A place that moves about: the hex last walked on first, else the most walked
  const { ways } = w.alder;
  w.alder.ways = [
    { hex: '0:1,0', roomId: w.gate.id, out: { cmd: 'e', n: 2 } },
    { hex: '0:2,0', roomId: w.gate.id, out: { cmd: 'e', n: 5 } },
  ];
  const first = () => waysOut(w.alder, w.towns, w.hexes).get(w.gate.id)!.hexes[0].q;
  check(first() === 2, `B: the most walked hex first (${first()})`);
  const pos = w.hexes.pos;
  w.hexes.pos = { island: 0, q: 1, r: 0 };
  check(first() === 1, `B: the one last walked on before it (${first()})`);
  w.hexes.pos = pos;
  w.alder.ways = ways;
  const map = townsByHex(w.towns, w.hexes, 0);
  check(
    [...map].map(([k, t]) => `${k}=${t.map((x) => x.name)}`).join(' ') === '0,0=Alder 4,0=Barrow',
    `B: the towns by hex (${JSON.stringify([...map])})`
  );
}

// --- C: trips ------------------------------------------------------------------------
{
  const g = setup(world());
  g.put({ town: g.alder, room: g.market });
  // The landmark says "cave"; the way in is "enter mountain", the last guess
  g.ways.set('4,0', ['enter mountain', g.barrow, g.mouth]);
  check(g.trip.start(toRoom(g.barrow, g.deep), 'Deep Cave in Barrow'), 'C: sets out');
  check(going(g) === 'Deep Cave in Barrow', 'C: says where to');
  check(g.trip.trip?.left === 7, `C: all that is left of it (${g.trip.trip?.left})`);
  await g.run();
  check(
    g.sent.join(' ') === 'e e e se se se se enter cave enter mountain d',
    `C: the way there (${g.sent})`
  );
  check(inRoom(g, g.deep) && going(g) === null, `C: arrived (${g.echoes})`);
  check(
    g.echoes.length === 2 && g.echoes[1] === '[Map] Arrived.',
    `C: one line out, one line there (${JSON.stringify(g.echoes)})`
  );
  check(
    g.barrow.ways?.[0].in?.cmd === 'enter mountain' && g.alder.ways?.[0].out?.cmd === 'e',
    'C: the doorways are learned'
  );

  // And back, by the learned way: no guessing
  g.sent = [];
  g.ways.set('4,0', ['enter mountain', g.barrow, g.mouth]);
  g.trip.start(toRoom(g.alder, g.market), 'Market in Alder');
  await g.run();
  check(inRoom(g, g.market), `C: and back (${g.echoes})`);
  check(!g.stopped().length, `C: never stopped (${g.stopped()})`);
  g.trip.start(toRoom(g.alder, g.market), 'Market in Alder');
  check(g.echoes[g.echoes.length - 1] === '[Map] You are already there.', 'C: already there');

  // From a hex; and to one
  const h = setup(world());
  h.put({ q: 2 });
  h.trip.start(toRoom(h.alder, h.market), 'Market in Alder');
  await h.run();
  check(inRoom(h, h.market), `C: from a hex (${h.echoes} ${h.sent})`);
  h.trip.start(toHex(3), 'a hex');
  await h.run();
  check(!h.loc.active && h.hexes.pos?.q === 3 && !going(h), `C: to a hex (${h.echoes})`);

  // Two parts of one town, joined only outside
  const two = setup(world());
  two.barrow.anchors = {};
  const cellar = two.towns.addRoom(two.alder, block('Deep Cave', EXITS['Deep Cave']), 20, 0, 0, 0);
  two.alder.anchors['0:4,0'] = cellar.id;
  two.ways.set('4,0', ['enter cave', two.alder, cellar]);
  two.towns.deleteTown(two.barrow.id);
  two.put({ town: two.alder, room: two.street });
  two.trip.start(toRoom(two.alder, cellar), 'Deep Cave in Alder');
  await two.run();
  check(inRoom(two, cellar), `C: around the outside (${two.echoes} ${two.sent})`);
}

// --- D: what stops a trip ---------------------------------------------------------------
{
  /** A trip from Alder's market to the deep cave with one thing changed */
  const trip = async (
    change: (g: ReturnType<typeof setup>) => void,
    reason: string | null,
    label: string
  ) => {
    const g = setup(world());
    g.ways.set('4,0', ['enter cave', g.barrow, g.mouth]);
    g.put({ town: g.alder, room: g.market });
    change(g);
    g.trip.start(toRoom(g.barrow, g.deep), 'Deep Cave in Barrow');
    await g.run(120);
    if (reason === null) {
      check(inRoom(g, g.deep) && !g.stopped().length, `D: ${label} goes on (${g.echoes})`);
    } else {
      check(
        going(g) === null && g.stopped().length === 1 && g.stopped()[0].includes(reason),
        `D: ${label} (${JSON.stringify(g.echoes)})`
      );
      const n = g.sent.length;
      await g.run(60);
      check(g.sent.length === n, `D: ${label}: nothing sent after (${g.sent.slice(n)})`);
    }
    return g;
  };
  /** Do something the moment the trip sends `cmd`, before the answer */
  const on = (g: ReturnType<typeof setup>, cmd: string, also: () => void) =>
    g.script.set(cmd, () => {
      g.script.delete(cmd);
      also();
      g.answer(cmd);
    });

  await trip(() => {}, null, 'nothing in the way');
  await trip((g) => on(g, 'enter cave', () => g.command('n')), 'manual movement', 'a move typed');
  await trip((g) => on(g, 'enter cave', () => g.command('survey')), null, 'a survey');
  await trip((g) => on(g, 'e', () => g.command('look')), null, 'a look');
  await trip(
    (g) => g.script.set('enter cave', () => g.fail()),
    "won't let you in",
    'a way in that is shut'
  );
  await trip(
    (g) => g.ways.set('4,0', ['enter burrow', g.barrow, g.mouth]),
    "couldn't find the way in",
    'no guess works'
  );
  await trip(
    (g) => g.ways.set('4,0', ['enter cave', g.alder, g.gate]),
    'somewhere else',
    'another town'
  );
  await trip(
    (g) => {
      // The gate's unexplored exit leads to one more room
      g.ways_out.delete(g.gate);
      const yard = { name: 'Yard' };
      g.answerFrom.set(g.gate, () => g.room(g.alder, yard, 'There is one obvious exit: west.'));
    },
    'not the way out',
    'a room where the hex should be'
  );
  await trip(
    (g) => g.script.set('enter cave', () => g.line('It is pitch black.')),
    'too dark',
    'the dark'
  );
  await trip((g) => g.script.set('enter cave', null), 'no response', 'no answer');
  await trip(
    (g) => on(g, 'enter cave', () => g.line('You step into the north portal.')),
    'taken elsewhere',
    'a portal'
  );
  await trip(
    (g) => on(g, 'enter cave', () => g.trip.cancel('cancelled')),
    'cancelled',
    'the player cancels'
  );
}

// --- E: corrections, the action blocker, an unknown position -----------------------------
{
  const g = setup(world());
  g.ways.set('4,0', ['enter cave', g.barrow, g.mouth]);
  g.put({ town: g.alder, room: g.market });
  g.trip.start(toRoom(g.barrow, g.deep), 'Deep Cave in Barrow');
  await settle();
  g.townWalk.onMapCorrected();
  check(going(g) !== null, 'E: a map correction does not end the trip');
  await g.run(120);
  check(inRoom(g, g.deep) && !g.stopped().length, `E: it plans again (${g.echoes} ${g.sent})`);

  const h = setup(world());
  h.put({ town: h.alder, room: h.gate });
  h.held = true;
  h.trip.start(toHex(2), 'a hex');
  await h.run(80);
  check(h.sent.length === 0 && going(h) !== null, `E: held during a cast (${h.sent})`);
  h.held = false;
  await h.run();
  check(h.hexes.pos?.q === 2 && !h.stopped().length, `E: goes on after it (${h.echoes})`);

  const b = setup(world());
  b.put({ town: b.alder, room: b.gate });
  b.blind = true;
  b.trip.start(toHex(2), 'a hex');
  await b.run(20);
  check(b.sent.join() === 'e' && going(b) !== null, 'E: waits to be placed');
  b.blind = false;
  await b.run();
  check(b.hexes.pos?.q === 2, 'E: goes on once placed');
  b.put({ town: b.alder, room: b.gate });
  b.blind = true;
  b.trip.start(toHex(2), 'a hex');
  await b.run(100);
  check(
    b.stopped().length === 1 && b.stopped()[0].includes("doesn't know where you are"),
    `E: but not for ever (${b.stopped()})`
  );
}

// --- F: no way known ---------------------------------------------------------------------
{
  const g = setup(world());
  g.put({ town: g.alder, room: g.market });
  g.barrow.anchors = {};
  check(!g.trip.start(toRoom(g.barrow, g.deep), 'x'), 'F: does not set out');
  check(g.echoes[0].includes('the way into Barrow'), `F: names the town (${g.echoes})`);
  g.alder.anchors = {};
  g.trip.start(toHex(2), 'x');
  check(g.echoes[1].includes('the way out of Alder'), `F: names the town (${g.echoes})`);
  g.loc.active = false;
  g.blind = true;
  g.trip.start(toHex(2), 'x');
  check(g.echoes[2].includes("Type 'look'"), `F: position unknown (${g.echoes})`);
  await settle();
  check(g.sent.length === 0 && going(g) === null, 'F: nothing sent');
}

// --- G: portals ------------------------------------------------------------------------
{
  /** Alder's market and Barrow's deep cave have a portal to a hub nobody
   *  walks to; the hub names its two by direction */
  const setupPortals = () => {
    const w = world();
    const star = w.towns.createTown('Star Knight');
    const exits = 'There is one obvious exit: east.';
    const hub = w.towns.addRoom(star, block('Portal Chamber', exits), 0, 0, 0, 0);
    const at = (town: Town, room: TownRoom) => ({ townId: town.id, roomId: room.id });
    w.towns.setPortalDest(at(w.alder, w.market), null, at(star, hub));
    w.towns.setPortalDest(at(w.barrow, w.deep), null, at(star, hub));
    w.towns.setPortalDest(at(star, hub), 'north', at(w.alder, w.market));
    w.towns.setPortalDest(at(star, hub), 'west', at(w.barrow, w.deep));
    const g = setup(w);
    g.knight = true;
    g.ways.set('4,0', ['enter cave', g.barrow, g.mouth]);
    const dead = 'You touch the portal but nothng happens.';
    const portal = (cmd: string, word: string, room: () => void, open = true) => {
      g.script.set(`activate ${cmd}`, () => g.line(open ? `You touch the ${word}.` : dead));
      g.script.set(`enter ${cmd}`, () => {
        g.line(open ? `You step into the ${word}.` : 'The portal has not been activated.');
        if (open) room();
      });
    };
    const inHub = () => g.room(star, hub, exits);
    portal('portal', 'portal', inHub);
    portal('north portal', 'north portal', () => g.room(g.alder, g.market));
    portal('west portal', 'west portal', () => g.room(g.barrow, g.deep));
    return { ...g, g, star, hub, portal, inHub };
  };
  const goal = (g: ReturnType<typeof setup>) => toRoom(g.barrow, g.deep);

  const a = setupPortals();
  a.g.put({ town: a.alder, room: a.street });
  a.trip.start(goal(a.g), 'Deep Cave in Barrow');
  check(a.echoes[0].includes('2 portals, 1 room'), `G: says so (${a.echoes})`);
  await a.g.run();
  check(
    a.sent.join() === 'w,activate portal,enter portal,activate west portal,enter west portal',
    `G: through both portals (${a.sent})`
  );
  check(inRoom(a.g, a.deep) && !a.g.stopped().length, `G: arrived (${a.echoes})`);

  // Not for a character never seen lighting one
  const b = setupPortals();
  b.g.knight = false;
  b.g.put({ town: b.alder, room: b.street });
  b.trip.start(goal(b.g), 'x');
  await b.g.run(120);
  check(
    inRoom(b.g, b.deep) && !b.sent.some((c) => c.includes('portal')),
    `G: on foot for others (${b.sent} ${b.echoes})`
  );

  // Nor when walking is shorter
  const c = setupPortals();
  c.g.put({ town: c.alder, room: c.street });
  c.trip.start(toHex(1), 'x');
  await c.g.run();
  check(!c.sent.some((s) => s.includes('portal')), `G: not out of the way (${c.sent})`);

  // From the hexes, in at a town that is not the goal, for its portal (Dec 25
  // 2026: every trip through Soriktos ended at its gate)
  for (const far of ['room', 'hex'] as const) {
    const t = setupPortals();
    for (const q of [1, 2, 3]) t.hexes.paint(0, q, 0, 'mountains', 0);
    t.g.ways.set('0,0', ['enter town', t.alder, t.gate]);
    t.g.put({ q: 0 });
    t.trip.start(far === 'room' ? goal(t.g) : toHex(5), 'x');
    await t.g.run(200);
    const there = far === 'room' ? inRoom(t.g, t.deep) : !t.loc.active && t.hexes.pos?.q === 5;
    check(
      there && t.sent.includes('enter west portal') && !t.g.stopped().length,
      `G: through a town on the way to a ${far} (${JSON.stringify(t.echoes)} ${t.sent})`
    );
  }

  // The first portal stays dead: on foot from there
  const d = setupPortals();
  d.portal('portal', 'portal', d.inHub, false);
  d.g.put({ town: d.alder, room: d.street });
  d.trip.start(goal(d.g), 'x');
  await d.g.run(200);
  check(
    inRoom(d.g, d.deep) && d.echoes[1]?.includes('did not open. Going on foot: 4 hexes'),
    `G: a dead portal (${JSON.stringify(d.echoes)} ${d.sent})`
  );
  check(d.sent.filter((s) => s === 'enter portal').length === 1, `G: tried once (${d.sent})`);

  // Dead in the hub, which has no other way out
  const e = setupPortals();
  e.portal('west portal', 'west portal', e.inHub, false);
  e.g.put({ town: e.alder, room: e.market });
  e.trip.start(goal(e.g), 'x');
  await e.g.run(200);
  check(
    going(e) === null &&
      e.g.stopped().length === 1 &&
      e.g.stopped()[0].includes('the portal did not open'),
    `G: stuck in the hub (${JSON.stringify(e.echoes)})`
  );

  // No portal there at all, and a look typed in between
  const f = setupPortals();
  f.g.script.delete('activate portal');
  f.g.script.delete('enter portal');
  f.g.put({ town: f.alder, room: f.market });
  f.trip.start(goal(f.g), 'x');
  await f.g.run(200);
  check(inRoom(f.g, f.deep), `G: "What ?" (${JSON.stringify(f.echoes)} ${f.sent})`);
  const h = setupPortals();
  h.g.put({ town: h.alder, room: h.market });
  h.g.script.set('activate portal', () => {
    h.g.command('look');
    h.g.line('You touch the portal.');
  });
  h.trip.start(goal(h.g), 'x');
  await h.g.run();
  check(inRoom(h.g, h.deep) && !h.g.stopped().length, `G: a look (${h.echoes} ${h.sent})`);

  // Water in between, though the player was on it before (swum, or in a boat)
  const sea = () => {
    const t = setupPortals();
    t.hexes.paint(0, 2, 0, 'water', 0);
    const cell = t.hexes.get(0, 2, 0)!;
    cell.visited = true;
    cell.visitCount = 9;
    t.g.put({ town: t.alder, room: t.street });
    return t;
  };
  for (const far of ['room', 'hex'] as const) {
    const t = sea();
    t.trip.start(far === 'room' ? goal(t.g) : toHex(5), 'x');
    await t.g.run(200);
    const there = far === 'room' ? inRoom(t.g, t.deep) : !t.loc.active && t.hexes.pos?.q === 5;
    check(
      there && t.sent.includes('enter west portal') && !t.g.stopped().length,
      `G: a portal over the water to a ${far} (${JSON.stringify(t.echoes)} ${t.sent})`
    );
    const foot = sea();
    foot.g.knight = false;
    const went = foot.trip.start(far === 'room' ? goal(foot.g) : toHex(5), 'x');
    check(
      !went && foot.sent.length === 0 && foot.echoes[0] === '[Map] No known way there over land.',
      `G: no way without portals to a ${far} (${foot.echoes} ${foot.sent})`
    );
  }
  const wet = sea();
  const at = (q: number) => ({ island: 0, q, r: 0 });
  check(wet.hexes.findRoute(at(1), at(2)) === null, 'G: no route ends in the water');
  check(wet.hexes.findRoute(at(2), at(4))?.dirs.length === 2, 'G: one may begin there');
  const reach = wet.hexes.reachFrom([{ hex: at(2), cost: 0 }]);
  check(reach.has('0:3,0') && reach.has('0:1,0'), 'G: also for all goals at once');
  check(!wet.hexes.reachFrom([{ hex: at(1), cost: 0 }]).has('0:2,0'), 'G: nor lead into it');

  // Who can: their own touch, and the fire after it
  const seen = (...lines: string[]) => {
    const use = new PortalUse();
    return lines.map((l) => use.onLine(l, 1000)).some(Boolean);
  };
  const fire = 'A sheet of silvery-white fire suddenly appears in the north portal.';
  check(seen('You touch the north portal.', fire), 'G: lit by the player');
  check(!seen(fire), 'G: lit by someone else');
  check(!seen('You touch the northwest portal but nothng happens.', fire), 'G: a dead one');
  check(!seen('You touch the portal.', fire), 'G: another portal');
  a.towns.portalUsers.add('tester');
  const saved = TownMapStore.deserialize(JSON.parse(JSON.stringify(a.towns.serialize())));
  check(
    saved.portalUsers.has('tester') && saved.portalLinks().length === 4,
    'G: saved with the map'
  );
}

if (failures > 0) process.exit(1);
console.log('test-journey: all checks passed');
