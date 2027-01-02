/**
 * The heap behind the route searches (lib/minHeap.ts) gives what looking
 * through all that is open would: the cheapest, and of equals the one found
 * first. A route must not depend on how the search keeps its hexes.
 */
import { MinHeap } from '../../src/lib/minHeap';

let seed = 1;
const int = (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return Math.floor((seed / 2147483648) * n);
};

let fail = false;
for (let round = 0; round < 300; round++) {
  const heap = new MinHeap<number>();
  const open: { cost: number; turn: number }[] = [];
  // (Few different costs, so that many are equal)
  const costs = 1 + int(8);
  for (let turn = 0; turn < 200; turn++) {
    if (int(3) > 0) {
      const cost = int(costs);
      open.push({ cost, turn });
      heap.push(cost, turn, turn);
      continue;
    }
    const best = open.reduce<(typeof open)[number] | undefined>(
      (a, b) => (a && a.cost <= b.cost ? a : b),
      undefined
    );
    if (best) open.splice(open.indexOf(best), 1);
    const got = heap.pop();
    if (got !== best?.turn || heap.size !== open.length) fail = true;
  }
  let last = { cost: -1, turn: -1 };
  for (let left = open.length; left > 0; left--) {
    const turn = heap.pop();
    const at = open.find((o) => o.turn === turn)!;
    if (at.cost < last.cost || (at.cost === last.cost && at.turn < last.turn)) fail = true;
    last = at;
  }
  if (heap.size !== 0 || heap.pop() !== undefined) fail = true;
}
if (fail) {
  console.error('FAIL: the heap gives another order than a search through all of it');
  process.exit(1);
}
console.log('min heap: ok');
