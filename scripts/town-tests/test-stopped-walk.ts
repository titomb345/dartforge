/** A walk that stopped on the way is offered again (src/lib/stoppedWalk.ts) */
import { HexWalkExecutor } from '../../src/lib/hexWalk';
import type { JourneyPlace, JourneyTarget } from '../../src/lib/journey';
import { OFFER_MS, StoppedWalk } from '../../src/lib/stoppedWalk';

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (cond) return;
  console.error(`FAIL: ${msg}`);
  failures++;
};

const bank: JourneyTarget = { kind: 'room', townId: 2, roomId: 7 };
const hill: JourneyTarget = { kind: 'hex', hex: { island: 0, q: 3, r: 1 } };
const inRoom = (roomId: number): JourneyPlace => ({ kind: 'room', pos: { townId: 2, roomId } });
let now = 1000;
const make = (target = bank) => {
  const walk = new StoppedWalk(() => now);
  walk.asked(target, 'the bank');
  return walk;
};
const offered = (w: StoppedWalk, place: JourneyPlace | null = null, exists = true) =>
  w.offer(place, () => exists)?.label ?? null;

let w = make();
check(offered(w) === null, 'not while it runs');
w.onStopped('movement blocked');
check(offered(w, inRoom(1)) === 'the bank', 'stopped on the way');
check(offered(w, inRoom(7)) === null, 'there by hand');
check(offered(w, inRoom(1)) === null, 'and then no more');

for (const reason of ['cancelled', 'new destination']) {
  w = make();
  w.onStopped(reason);
  check(offered(w) === null, `the player's own end: ${reason}`);
}

w = make();
w.onStopped('manual movement');
now += OFFER_MS - 1;
check(offered(w) === 'the bank', 'some minutes later');
now += 1;
check(offered(w) === null, 'not for ever');

w = make();
w.onStopped('map changed');
check(offered(w, null, false) === null, 'its goal is gone from the map');

w = make(hill);
w.onStopped('no response from the MUD');
check(offered(w, { kind: 'hex', hex: { island: 0, q: 3, r: 0 } }) !== null, 'a hex beside it');
check(offered(w, { kind: 'hex', hex: { island: 0, q: 3, r: 1 } }) === null, 'the hex itself');

w = make();
w.onStopped('manual movement');
w.asked(hill, 'the hill');
check(offered(w) === null, 'another walk takes its place');

// The walks say when they stop, but not for the leg of a trip (the trip does)
for (const ended of [undefined, () => {}]) {
  const heard: string[] = [];
  const walk = new HexWalkExecutor({
    send: async () => {},
    sendsHeld: () => false,
    echo: () => {},
    changed: () => {},
    stopped: (reason) => heard.push(reason),
  });
  walk.start(['n', 'n'], { q: 0, r: -2 }, ended);
  await new Promise((r) => setTimeout(r)); // (its own step is out)
  walk.onCommand('s');
  check(heard.length === (ended ? 0 : 1), `heard once: ${heard}`);
}

if (failures > 0) process.exit(1);
console.log('test-stopped-walk: all checks passed');
