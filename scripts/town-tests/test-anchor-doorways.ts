/**
 * Regression test: one hex, several doorways into the same town (Kokyo,
 * session_2026-12-01T03-39-18-278.log / session_2026-12-03T00-20-20-161.log).
 *
 * Walking out of Kokyo's south end (a "Dirt Road" with a farmhouse to the
 * west) lands on the city's hex, and the exit taught the hex's anchor that
 * room. Two days later "enter city" from the same hex led to the bridge at
 * the city's north end: another "Dirt Road", other exits, other prose. The
 * entry took the anchor's room by name alone, overwrote it with the
 * bridge's exits and description, and walking south from it grew a second
 * copy of the whole city (39 rooms, 24 wrong-room visits in the replay).
 *
 *  A. The corpus case: the anchor names the south road, the block is the
 *     bridge. The entry lands on the mapped bridge, found in the anchor's
 *     town by name, exits and description (a look-alike crossroads makes
 *     the global entry match ambiguous), and the south road is untouched.
 *  B. The same when the player walks straight back in: the position they
 *     left by (the south road) is no resume either.
 *  C. A doorway never mapped: a new room in the same town, not a new town,
 *     and the next entry from the hex lands on it again.
 *  D. One disagreement alone is no veto: a hidden exit (door) or a changed
 *     sentence of prose still re-enters the anchor's room.
 */
import { parseTownExits, type TownRoomBlock } from '../../src/lib/townParser';
import { TownLocalizer } from '../../src/lib/townLocalizer';
import { TownMapStore, type Town, type TownRoom } from '../../src/lib/townMap';

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures++;
  } else console.log(`ok   ${msg}`);
};

const FIRST = 'This is a dirt road in the rural area near the city of Kokyo.';
const TERRACES =
  'Cleared and cultivated terraces rise up the mountain, punctuated by stands of bamboo, ' +
  'cedar and hinoki, also known as Adachian cypress.';
const dirtRoad = (exits: string, rest: string): TownRoomBlock => ({
  name: 'Dirt Road',
  descFirst: FIRST,
  desc: `${FIRST}  ${TERRACES}  ${rest}`,
  exits: parseTownExits(exits),
});
const BRIDGE = dirtRoad(
  'There are four exits: south, east, west, and north.',
  'A bridge crosses a stream here which seems to feed the flooded fields on either side of ' +
    'the road.  Just to the south a small farming village can be seen and further south is ' +
    'the city of Kokyo proper, rising up the mountainside in a series of coencentric terraces.'
);
const SOUTH_PROSE =
  'In the distance to the north is the city, and the road continues up into the mountains ' +
  'south of here.  To the west is a large farmhouse surrounded by well tended fields.';
const SOUTH = dirtRoad('There are three exits: north, south, and west.', SOUTH_PROSE);
/** Another four-way "Dirt Road" of the city: the bridge is not entry-grade unique */
const CROSSROADS = dirtRoad(
  'There are four exits: north, south, east, and west.',
  'A narrow lane crosses the road here, running east to the rice paddies and west towards ' +
    'the old millhouse by the stream.'
);
const VILLAGE: TownRoomBlock = {
  name: 'Farming Village',
  descFirst: 'This is a small farming village near the city of Kokyo.',
  desc:
    'This is a small farming village near the city of Kokyo.  There are a few minka or ' +
    'farmhouses here and a larger building to the east seems to be the local sakaba or tavern.',
  exits: parseTownExits('There are three exits: south, north, and east.'),
};
const GLADE: TownRoomBlock = {
  name: 'Secluded Glade',
  descFirst: 'This is a small glade hidden deep in the woods.',
  desc: 'This is a small glade hidden deep in the woods.  A sheet of silvery-white fire fills the portal.',
  exits: parseTownExits('There is one obvious exit: out.'),
};
const CITY_HEX = '0:30,1';
const GLADE_HEX = '0:29,-1';

interface Kokyo {
  map: TownMapStore;
  loc: TownLocalizer;
  town: Town;
  bridge: TownRoom;
  south: TownRoom;
}

/** Kokyo as mapped on Dec 1: the bridge entered from the city hex at the
 *  north end, the south road 16 rows away, the crossroads between */
function kokyo(): Kokyo {
  const map = new TownMapStore();
  const loc = new TownLocalizer(map);
  let t = 1_000;
  const bridgeRes = loc.onRoomBlock(BRIDGE, CITY_HEX, t);
  const town = map.get(bridgeRes.pos!.townId)!;
  const bridge = town.rooms.get(bridgeRes.pos!.roomId)!;
  loc.trackCommand('s', (t += 1_000));
  loc.onRoomBlock(VILLAGE, CITY_HEX, t);
  const south = map.addRoom(town, SOUTH, 0, 16, 0, t);
  map.addRoom(town, CROSSROADS, 8, 6, 0, t);
  return { map, loc, town, bridge, south };
}

/** Stand in `room`, walk out onto `hex`, and let the exit learn its anchor */
function leaveBy(k: Kokyo, room: TownRoom, block: TownRoomBlock, hex: string, t: number): void {
  k.map.pos = { townId: k.town.id, roomId: room.id };
  k.loc.onLogin();
  k.loc.onRoomBlock(block, null, t);
  k.loc.onWilderness();
  k.loc.noteOutdoorPosition(hex);
}

/** Through the portal glade and back out onto the woods: the position moves
 *  off Kokyo, and the next entry goes by the hex alone */
function visitGlade(k: Kokyo, t: number): void {
  k.loc.onRoomBlock(GLADE, GLADE_HEX, t);
  k.loc.onWilderness();
  k.loc.noteOutdoorPosition(GLADE_HEX);
}

const southIntact = (k: Kokyo) =>
  k.south.exits.join(',') === 'n,s,w' && k.south.desc === SOUTH.desc;

// --- A: the corpus case ---------------------------------------------------------
{
  const k = kokyo();
  check(k.town.anchors[CITY_HEX] === k.bridge.id, 'A: the first entry anchors the bridge');
  leaveBy(k, k.south, SOUTH, CITY_HEX, 10_000);
  check(k.town.anchors[CITY_HEX] === k.south.id, 'A: leaving by the south road re-anchors the hex');
  visitGlade(k, 20_000);
  check(k.map.findEntryMatchGlobal(BRIDGE) === null, 'A: the global entry match is ambiguous');
  const towns = k.map.towns.size;
  const res = k.loc.onRoomBlock(BRIDGE, CITY_HEX, 30_000);
  check(
    res.kind === 'entered' && res.pos?.townId === k.town.id && res.pos.roomId === k.bridge.id,
    `A: "enter city" lands on the bridge (${res.kind} ${JSON.stringify(res.pos)})`
  );
  check(southIntact(k), `A: the south road keeps its exits and prose ([${k.south.exits}])`);
  check(k.map.towns.size === towns, `A: no new town (${k.map.towns.size} vs ${towns})`);
  check(k.town.anchors[CITY_HEX] === k.bridge.id, 'A: the hex anchors the bridge again');
}

// --- B: straight back in after walking out ---------------------------------------
{
  const k = kokyo();
  leaveBy(k, k.south, SOUTH, CITY_HEX, 10_000);
  const res = k.loc.onRoomBlock(BRIDGE, CITY_HEX, 20_000);
  check(
    res.pos?.townId === k.town.id && res.pos.roomId === k.bridge.id,
    `B: the position left by is not resumed (${JSON.stringify(res.pos)})`
  );
  check(southIntact(k), 'B: the south road keeps its exits and prose');
}

// --- C: a doorway never mapped ---------------------------------------------------
{
  const k = kokyo();
  leaveBy(k, k.south, SOUTH, CITY_HEX, 10_000);
  visitGlade(k, 20_000);
  const WEST_ROAD = dirtRoad(
    'There are two exits: north and east.',
    'The road bends here around an old stone shrine, and a footpath climbs the terraces to the east.'
  );
  const towns = k.map.towns.size;
  const rooms = k.town.rooms.size;
  const res = k.loc.onRoomBlock(WEST_ROAD, CITY_HEX, 30_000);
  check(
    res.kind === 'entered' && res.pos?.townId === k.town.id,
    `C: the unmapped doorway is a room of Kokyo (${res.kind} ${JSON.stringify(res.pos)})`
  );
  check(k.map.towns.size === towns, `C: no new town (${k.map.towns.size} vs ${towns})`);
  check(k.town.rooms.size === rooms + 1, `C: one new room (${k.town.rooms.size - rooms})`);
  check(res.pos?.roomId !== k.south.id && southIntact(k), 'C: the south road is untouched');
  const newRoom = res.pos!.roomId;
  check(k.town.anchors[CITY_HEX] === newRoom, 'C: the hex anchors the new room');
  // Out by the south road again (the hex anchors it once more), then in
  // through the new doorway: the same room, no second copy
  leaveBy(k, k.south, SOUTH, CITY_HEX, 40_000);
  visitGlade(k, 50_000);
  const again = k.loc.onRoomBlock(WEST_ROAD, CITY_HEX, 60_000);
  check(
    again.pos?.townId === k.town.id && again.pos.roomId === newRoom,
    `C: the next entry lands on it again (${JSON.stringify(again.pos)})`
  );
  check(k.town.rooms.size === rooms + 1, 'C: ... with no second copy');
}

// --- D: one disagreement alone is no veto ----------------------------------------
{
  const k = kokyo();
  leaveBy(k, k.south, SOUTH, CITY_HEX, 10_000);
  visitGlade(k, 20_000);
  // The west exit hidden (a door shut), the prose the same
  const doorShut = { ...SOUTH, exits: parseTownExits('There are two exits: north and south.') };
  const res = k.loc.onRoomBlock(doorShut, CITY_HEX, 30_000);
  check(
    res.pos?.townId === k.town.id && res.pos.roomId === k.south.id,
    `D: exits alone differ: the anchor's room (${JSON.stringify(res.pos)})`
  );
  const k2 = kokyo();
  leaveBy(k2, k2.south, SOUTH, CITY_HEX, 10_000);
  visitGlade(k2, 20_000);
  // The same exits, a sentence of passing prose the volatile learning has not seen
  const busy = dirtRoad(
    'There are three exits: north, south, and west.',
    `A merchant caravan has stopped by the roadside to rest its oxen.  ${SOUTH_PROSE}`
  );
  const res2 = k2.loc.onRoomBlock(busy, CITY_HEX, 30_000);
  check(
    res2.pos?.townId === k2.town.id && res2.pos.roomId === k2.south.id,
    `D: prose alone differs: the anchor's room (${JSON.stringify(res2.pos)})`
  );
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('test-anchor-doorways: all checks passed');
