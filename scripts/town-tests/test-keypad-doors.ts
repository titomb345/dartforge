/**
 * Doors by the number pad, and the word a door goes by (TownLocalizer.doorAhead,
 * withDoorWord; lib/doorSequence.ts throughDoor).
 *
 *  A. The gate ahead is closed: unlocked, opened, gone through, closed and
 *     locked by its own word on both sides; the step keeps its movement mode.
 *     A plain exit and an open gate are no door to open.
 *  B. Two keys in a row: the second is asked about the room the first leads
 *     to, not the one the player still stands in. Past a room nobody has
 *     been to, nothing is known.
 *  C. "open w door" becomes "open w gate" where the exits line says gate
 *     (Dec 23 2026: the cedar gate answers "What ?" to "door"), also for the
 *     gate behind, sent right after the move. Doors, pairs of doors, exits
 *     without a door and other commands stay as typed.
 *  D. A bump into a gate the map had down as open shuts it on the map: the
 *     same key goes through the next time.
 *  E. The way out to the hexes: nothing is closed behind.
 */
import { DOOR_LOCKED_RE, seesToDoor, throughDoor } from '../../src/lib/doorSequence';
import { TownLocalizer } from '../../src/lib/townLocalizer';
import { TownMapStore } from '../../src/lib/townMap';
import { parseTownExits, type TownRoomBlock } from '../../src/lib/townParser';

let failures = 0;
const same = (got: unknown, want: unknown, msg: string) => {
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
  failures++;
};

const map = new TownMapStore();
const loc = new TownLocalizer(map);
let now = 1_000_000;
const block = (name: string, exits: string): TownRoomBlock =>
  ({
    name,
    desc: `This is the ${name} of the test. It is unlike any other place, being the ${name}.`,
    descFirst: `This is the ${name} of the test.`,
    exits: parseTownExits(exits),
    dark: false,
    complete: true,
  }) as TownRoomBlock;
const see = (name: string, exits: string) =>
  loc.onRoomBlock(block(name, exits), null, (now += 500));
const go = (cmd: string) => loc.trackCommand(cmd, (now += 500));

const YARD =
  'There are four exits: a closed cedar gate leading west, an open iron gate leading east, a closed pair of oak doors leading north, and south.';
const KEEP = 'There are two exits: a closed cedar gate leading east and north.';
const HALL = 'There are two exits: south and a closed oak door leading east.';
const LANE = 'There is one obvious exit: an open iron gate leading west.';

// The rooms, walked once
see('Yard', YARD);
go('w');
see('Keep', KEEP.replace('a closed', 'an open'));
go('n');
see('Hall', HALL);
go('s');
see('Keep', KEEP);
go('e');
see('Yard', YARD);

// --- A
const west = loc.doorAhead('w');
same(
  west && throughDoor(west, 'w', 2),
  [
    'unlock w gate with key',
    'unlock w gate with key 2',
    'open w gate',
    'w',
    'close e gate',
    'lock e gate with key',
    'lock e gate with key 2',
  ],
  'A: through the closed gate'
);
const led = loc.doorAhead('lead w');
same(led && throughDoor(led, 'lead w', 1)[2], 'lead w', 'A: the step keeps "lead"');
same(loc.doorAhead('s'), null, 'A: a plain exit is no door');
same(loc.doorAhead('e')?.open, true, 'A: the iron gate stands open');
same(loc.doorAhead('look'), null, 'A: a look goes through nothing');

// --- C, standing still
same(loc.withDoorWord('open w door'), 'open w gate', 'C: the gate by its word');
same(
  loc.withDoorWord('unlock west door with key 2'),
  'unlock west gate with key 2',
  'C: with a key, and the direction in full'
);
same(loc.withDoorWord('pick w door'), 'pick w gate', 'C: picking');
for (const cmd of [
  'open n door',
  'open s door',
  'open door',
  'say open w door',
  'open w doorway',
  'open w gate',
])
  same(loc.withDoorWord(cmd), cmd, `C: "${cmd}" stays`);

// --- B
go('w');
same(
  loc.withDoorWord('close e door'),
  'close e gate',
  'C: the gate behind, the move still on its way'
);
same(loc.doorAhead('n'), null, 'B: north of the Keep is no door (the Yard has one there)');
go('n');
same(loc.doorAhead('e')?.noun, 'door', "B: two rooms on, the Hall's door");
go('e');
same(loc.doorAhead('n'), null, 'B: beyond where anybody has been');
same(loc.withDoorWord('close w door'), 'close w door', 'C: behind an oak door');
see('Keep', KEEP);
see('Hall', HALL);
loc.onMoveFailed(true);
go('s');
see('Keep', KEEP);
go('e');
see('Yard', YARD);

// --- C: a gate never gone through before
go('e');
same(
  loc.withDoorWord('close w door'),
  'close w gate',
  'C: behind a gate gone through the first time'
);
see('Lane', LANE);
go('w');
see('Yard', YARD);

// --- D
go('e');
loc.onMoveFailed();
same(loc.doorAhead('e')?.open, true, 'D: stopped by something else, the gate is still open');
go('e');
loc.onMoveFailed(true);
same(loc.doorAhead('e')?.open, false, 'D: the bump shut it on the map');

// --- F: opened by hand (Bill types "oe", then "e")
same(loc.doorAhead('w')?.open, false, 'F: the cedar gate is closed');
go('open w gate');
same(loc.doorAhead('w')?.open, true, 'F: opened by hand: a plain step');
same(loc.doorAhead('n')?.open, false, 'F: the other doors are not');
same(map.room(map.pos)?.openDoorDirs.includes('w'), false, 'F: the map waits for the exits line');
loc.onDoorLocked();
same(loc.doorAhead('w')?.open, false, 'F: it was locked');
go('open w door');
go('w');
loc.onMoveFailed(true);
same(loc.doorAhead('w')?.open, false, 'F: it never opened: the bump tells');
go('open door');
same(loc.doorAhead('n')?.open, true, 'F: "open door" where only one goes by that word');
go('close n door');
same(loc.doorAhead('n')?.open, false, 'F: closed again');
go('open chest');
go('open s door');
same(loc.doorAhead('n')?.open, false, 'F: a chest is no door');
go('open w gate');
go('w');
same(loc.doorAhead('e')?.open, false, 'F: in the next room it counts for nothing');
see('Keep', KEEP);
go('e');
see('Yard', YARD);
for (const [line, locked] of [
  ['The oak door is locked!', true],
  ['> The pair of oak doors is locked.', true],
  ['The oak door has no lock!', false],
  ["Kyfiri says 'The door is locked!'", false],
] as const)
  same(DOOR_LOCKED_RE.test(line), locked, `F: "${line}"`);
for (const [cmd, own] of [
  ['open w door', true],
  ['pick e door', true],
  ['/door w', true],
  ['w', false],
  ['lead w', false],
  ['look', false],
] as const)
  same(seesToDoor(cmd), own, `F: "${cmd}" sees to a door`);

// --- E
const pos = map.pos!;
const town = map.get(pos.townId)!;
delete town.rooms.get(pos.roomId)!.links.w;
town.ways = [{ hex: '1:0,0', roomId: pos.roomId, out: { cmd: 'west', n: 1 } }];
const out = loc.doorAhead('w');
same(
  out && throughDoor(out, 'w', 1),
  ['unlock w gate with key', 'open w gate', 'w'],
  'E: out to the hexes, nothing closed behind'
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('test-keypad-doors: all checks passed');
