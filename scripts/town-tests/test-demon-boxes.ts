/**
 * Demon boxes (src/lib/demonBoxes.ts): read from the list of things in a
 * room, kept with the room, found again by the search.
 */
import { BoxWatcher, describeBox, joinBoxes } from '../../src/lib/demonBoxes';
import { searchRooms } from '../../src/lib/roomSearch';
import { TownMapStore } from '../../src/lib/townMap';
import { parseTownExits } from '../../src/lib/townParser';

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures++;
  }
};

const towns = new TownMapStore();
const town = towns.createTown('Gilmore');
const add = (name: string, x: number) =>
  towns.addRoom(
    town,
    {
      name,
      descFirst: `${name}, described at a usable length.`,
      desc: `${name}, described at a usable length.`,
      exits: parseTownExits('There is one obvious exit: out.'),
    },
    x,
    0,
    0,
    0
  );
const room = add('Warehouse', 0);
const other = add('Blue Pearl', 1);
const w = new BoxWatcher();
let now = 1_000_000;
/** A look at the room, and the lines after it */
const look = (...lines: string[]) => {
  now += 60_000;
  w.onRoom(room, now);
  return lines.map((l) => w.onLine(l, now)).some(Boolean);
};
const is = (color: 'blue' | 'green', want: string, label: string) => {
  const b = room.boxes?.[color];
  const got = b ? `${b.finds} ${b.sealed ? 'sealed' : 'open'} ${b.here ? 'here' : 'gone'}` : 'none';
  check(got === want, `${label}: ${got}, not ${want}`);
};

// What is no box, or no box in this room
look('an oak desk, and a bed.', "You say in common, 'There was a gibbering blue box'");
look("Lixen tells you 'a gibbering green box was there'", 'a small blue box.');
look('> You open a tinder box.', 'Lixen says (OOC), a heavily gilded blue box!');
is('blue', 'none', 'talk');
w.onRoom(null, now);
check(!w.onLine('a heavily gilded blue box.', now), 'an unknown room');
w.onRoom(room, now);
check(!w.onLine('a heavily gilded blue box.', now + 60_000), 'long after the room');

// Found, looked at again, opened, looked at
check(look('a heavily gilded blue box.'), 'noted');
is('blue', '1 sealed here', 'found');
look('a heavily gilded blue box.');
is('blue', '1 sealed here', 'the same one');
check(w.onLine('You open a heavily gilded blue box.', now + 30_000), 'opened');
is('blue', '1 open here', 'opened');
look("Tarb's severed head, an iron longsword, and a gibbering blue box.");
is('blue', '1 open here', 'empty');

// Closed again (another one), beside the empty one: one find, not one a look
look('a gibbering blue box, and a heavily gilded blue box.');
look('a gibbering blue box, and a heavily gilded blue box.');
is('blue', '2 sealed here', 'another');

// Gone, and back
look('an oak desk.');
is('blue', '2 sealed gone', 'gone');
look('an oak desk.');
look(
  'a human head, a heavily gilded',
  'blue box, 3 gold rials, a gibbering green box, an',
  'oak desk.'
);
is('blue', '3 sealed here', 'cut in two by the line end');
is('green', '1 open here', 'the green one');
look('Blur_other, a heavily gilded blue box, a scroll of [magic]');
is('blue', '3 sealed here', 'a word carried over');
is('green', '1 open gone', 'only the blue one');

// Kept with the map; joining the same map again changes nothing
const back = TownMapStore.deserialize(JSON.parse(JSON.stringify(towns.serialize())));
const saved = back.get(town.id)!.rooms.get(room.id)!.boxes;
check(JSON.stringify(saved) === JSON.stringify(room.boxes), `saved (${JSON.stringify(saved)})`);
check(back.get(town.id)!.rooms.get(other.id)!.boxes === undefined, 'none stays none');
const twice = joinBoxes(room.boxes, saved);
check(JSON.stringify(twice) === JSON.stringify(room.boxes), 'joined twice');
const later = joinBoxes(room.boxes, {
  blue: { finds: 1, last: now + 1, sealed: false, here: true },
});
check(
  later.blue!.finds === 3 && !later.blue!.sealed && later.green!.finds === 1,
  `the later sighting is how it is now (${JSON.stringify(later)})`
);

// The search
const names = (text: string) => searchRooms(text, towns, null).hits.map((h) => h.name);
check(names('box').join() === 'Warehouse', `"box" (${names('box')})`);
check(names('blue box gilmore').join() === 'Warehouse', 'in one town');
check(names('blue').join() === 'Blue Pearl', `"blue" is a name (${names('blue')})`);
const hit = searchRooms('blue box', towns, null).hits[0];
check(
  hit.boxes.length === 2 && hit.boxes[0].startsWith('Blue box, not opened yet'),
  `says what was there (${hit.boxes})`
);
check(
  describeBox('green', room.boxes!.green!).includes('gone at your last visit'),
  'and what is gone'
);
towns.forgetBoxes(town.id, room.id);
check(room.boxes === undefined && names('box').length === 0, 'forgotten');

if (failures > 0) process.exit(1);
console.log('test-demon-boxes: all checks passed');
