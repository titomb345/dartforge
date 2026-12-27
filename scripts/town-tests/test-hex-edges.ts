/**
 * Rivers and cliffs between hexes (HexMapStore.setVisitedEdges): a visited
 * hex's description decides, and a false edge between two visited hexes
 * goes away from either side, and when a map saved with one is loaded.
 */
import { HexMapStore } from '../../src/lib/hexMap';
import { describedEdges } from '../../src/lib/hexEdges';

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures++;
  }
};

const PLAIN = 'You are in a dry desert.  It is extremely light here.';
const CLIFF_N = 'You are in a dry desert.  There is a cliff to the north. It is bright.';
const CLIFF_S = 'You are in a dry desert.  There is a cliff to the south. It is bright.';

/** Two hexes, one north of the other */
const world = () => {
  const map = new HexMapStore();
  map.paint(0, 0, 0, 'desert', 1);
  map.paint(0, 0, -1, 'desert', 1);
  const stand = (r: number, description: string) => {
    map.markVisited(0, 0, r, description, 1);
    map.setVisitedEdges('cliff', 0, 0, r, describedEdges('cliff', description));
  };
  const marks = () =>
    `${map.get(0, 0, 0)!.cliffEdges.join()}/${map.get(0, 0, -1)!.cliffEdges.join()}`;
  return { map, stand, marks };
};

// A false one, drawn on both sides while the map was a hex off
for (const side of [0, -1]) {
  const { map, stand, marks } = world();
  stand(0, PLAIN);
  stand(-1, PLAIN);
  map.get(0, 0, 0)!.cliffEdges = ['n'];
  map.get(0, 0, -1)!.cliffEdges = ['s'];
  stand(side, PLAIN);
  check(marks() === '/', `gone, seen from ${side === 0 ? 'the south' : 'the north'} (${marks()})`);
}

// A real one stays, also when only one side's text names it
{
  const { stand, marks } = world();
  stand(0, CLIFF_N);
  stand(-1, CLIFF_S);
  stand(0, CLIFF_N);
  check(marks() === 'n/s', `named by both (${marks()})`);
  stand(-1, PLAIN);
  check(marks() === 'n/s', `named by the south side only (${marks()})`);
  stand(0, PLAIN);
  check(marks() === '/', `named by neither any more (${marks()})`);
}

// A preview from the drawing, toward a hex not visited yet
{
  const { map, stand, marks } = world();
  map.markEdge('cliff', 0, 0, 0, 'n', 'art');
  check(marks() === 'n/s', `a preview (${marks()})`);
  stand(0, PLAIN);
  check(marks() === '/', `the text rules it out (${marks()})`);
}

// Loading a map
{
  const load = (south: string, north: string) => {
    const { map, stand } = world();
    stand(0, south);
    stand(-1, north);
    map.get(0, 0, 0)!.cliffEdges = ['n'];
    map.get(0, 0, -1)!.cliffEdges = ['s'];
    const back = HexMapStore.deserialize(JSON.parse(JSON.stringify(map.serialize())));
    return `${back.get(0, 0, 0)!.cliffEdges.join()}/${back.get(0, 0, -1)!.cliffEdges.join()}`;
  };
  check(load(PLAIN, PLAIN) === '/', 'loaded: a false one goes');
  check(load(CLIFF_N, CLIFF_S) === 'n/s', 'loaded: a real one stays');
  check(load(PLAIN, CLIFF_S) === 'n/s', 'loaded: one side is enough');
  check(load('', '') === 'n/s', 'loaded: no text kept, no verdict');
}

if (failures > 0) process.exit(1);
console.log('test-hex-edges: all checks passed');
