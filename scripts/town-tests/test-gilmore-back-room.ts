/**
 * Regression test: a shop's back room that turns the player away (Gilmore,
 * session_2026-12-23T05-54-50-988.log:21112-21153). "w" in the petshop drew
 * "You aren't allowed back there.", which no pattern knew: the dead move
 * took the corner reached by the next "s", and the market was mapped twice.
 *
 * 1. The message (and the others found with it) is a failed move.
 * 2. With a message nobody knows, the block of the next move's known room
 *    still goes to that move, unless a look-alike could be meant.
 */
import { TownMapStore } from '../../src/lib/townMap';
import { TownLocalizer } from '../../src/lib/townLocalizer';
import { parseTownExits, type TownRoomBlock } from '../../src/lib/townParser';
import { RoomParser } from '../../src/lib/roomParser';

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures++;
  }
};

for (const line of [
  "You aren't allowed back there.",
  '> You are not allowed back there.',
  "You wouldn't get anywhere that way.",
  'You are too large to go that way.',
  'You try to squeeze under the portcullis but you are too large.',
  'You try to enter the backroom, but a powerful odor repels you.',
  'You try to descend into the hold, but an awful stench repels you.',
  'A very large eunuch, apparently the cook, glares at you, waving a cleaver and',
]) {
  let failed = 0;
  const parser = new RoomParser((e) => {
    if (e.type === 'move-failed') failed++;
  });
  parser.feedLine(line);
  check(failed === 1, `a failed move: ${line}`);
}

const block = (name: string, exits: string, desc: string): TownRoomBlock => ({
  name,
  descFirst: desc,
  desc,
  exits: parseTownExits(`There are exits: ${exits}.`),
});
const CORNER = block(
  'Northwest Corner of the Gilmore Market',
  'west, south, east, southeast, and north',
  'This is the northwest corner of the market. Stalls line the square on every side.'
);
const PETSHOP = block(
  "Shaudra's petshop",
  'south and west',
  'Cages of every size are stacked along the walls of this small and noisy shop.'
);

{
  const map = new TownMapStore();
  const loc = new TownLocalizer(map);
  let t = 1000;
  loc.onRoomBlock(CORNER, '0:0,0', (t += 1000));
  const corner = map.pos!.roomId;
  loc.trackCommand('n', (t += 100));
  loc.onRoomBlock(PETSHOP, null, (t += 100));
  const shop = map.pos!.roomId;
  loc.trackCommand('w', (t += 100)); // refused in words nobody knows
  loc.trackCommand('s', (t += 100));
  loc.onRoomBlock(CORNER, null, (t += 100));
  const town = map.get(map.pos!.townId)!;
  check(map.pos!.roomId === corner, 'unknown refusal: back in the corner');
  check(town.rooms.size === 2, `unknown refusal: no second corner (${town.rooms.size} rooms)`);
  check(town.rooms.get(shop)!.links.w === undefined, 'unknown refusal: no exit west');
  check(loc.pendingMoves.length === 0, 'unknown refusal: nothing left queued');
}

if (failures > 0) process.exit(1);
console.log('gilmore-back-room: ok');
