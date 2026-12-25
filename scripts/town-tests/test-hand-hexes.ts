/**
 * Hexes the player set by hand (HexMapStore.byHand): only gaps can be set,
 * the game's terrain takes their place, they are saved and move along when
 * islands join, and nothing that finds the position or a route sees them.
 */
import { HexMapStore } from '../../src/lib/hexMap';
import { TownMapStore } from '../../src/lib/townMap';
import { joinMaps } from '../../src/lib/mapJoin';
import type { HexTerrainType } from '../../src/lib/hexTerrainPatterns';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const TERRAINS: HexTerrainType[] = ['plains', 'woods', 'hills', 'farmland', 'swamp'];
/** A round piece of land with a hole of radius 1 (seven hexes) in the middle */
function land(island = 0, radius = 5): HexMapStore {
  const map = new HexMapStore();
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      const far = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
      if (far > radius || far <= 1) continue;
      map.paint(island, q, r, TERRAINS[Math.abs(q * 7 + r * 13 + q * r) % 5], 1);
    }
  }
  return map;
}
const hand = (map: HexMapStore, island = 0) =>
  map
    .cellsByHand(island)
    .map((c) => `${c.q},${c.r} ${c.terrain}`)
    .sort();

const map = land();
const before = JSON.stringify(map.serialize());
const size = map.size;
same(map.gapAt(0, 0, 0)?.length, 7, 'the hole is a gap of seven');
same(map.gapAt(0, 1, 0)?.length, 7, 'from any of its hexes');
same(map.gapAt(0, 3, 0), null, 'a hex of the map is no gap');
same(map.gapAt(0, 9, 0), null, 'the world around it is open');

map.setByHand(0, map.gapAt(0, 0, 0)!, 'water');
map.setByHand(0, [{ q: 3, r: 0 }], 'water');
same(hand(map).length, 7, 'the gap is set, the hex the game showed is not');
same(map.gapAt(0, 0, 0)?.length, 7, 'it is still one gap, to set again or take back');
same(
  [map.size, map.get(0, 0, 0), map.keysWithTerrain('water'), map.terrainShare('water')],
  [size, undefined, undefined, 0],
  'none of them is a cell of the map'
);
same(
  map.findPath({ island: 0, q: -3, r: 0 }, { island: 0, q: 0, r: 0 }),
  null,
  'no route leads to one'
);

const loaded = HexMapStore.deserialize(JSON.parse(JSON.stringify(map.serialize())));
same(hand(loaded), hand(map), 'saved and loaded');

map.paint(0, 0, 0, 'unknown', 2);
same(map.terrainByHand(0, 0, 0), 'water', 'a hex known only by its address keeps it');
map.paint(0, 0, 0, 'woods', 2);
same(
  [map.terrainByHand(0, 0, 0), map.get(0, 0, 0)?.terrain, hand(map).length],
  [null, 'woods', 6],
  "the game's terrain takes its place"
);
map.setByHand(0, map.gapAt(0, 1, 0)!, null);
same(hand(map), [], 'and it can be taken back');
loaded.setByHand(0, loaded.gapAt(0, 0, 0)!, null);
const file = (m: HexMapStore) => JSON.stringify(m.serialize());
same(
  file(loaded) === file(HexMapStore.deserialize(JSON.parse(before))),
  true,
  'nothing of it is left in the file'
);

// Islands that join: hexes set on both, and one the other island knows
const joined = land();
joined.paint(4, 10, 10, 'hills', 1);
joined.paint(4, 11, 10, 'plains', 1);
joined.setByHand(4, [{ q: 12, r: 10 }], 'desert');
joined.setByHand(4, [{ q: 10, r: 11 }], 'water');
joined.setByHand(0, [{ q: 0, r: 0 }], 'water');
joined.setByHand(0, [{ q: 6, r: 0 }], 'swamp');
// 10,10 of island 4 is 5,0 here: 12,10 is 7,0 and 10,11 is 5,1
joined.mergeIslands(4, { q: 10, r: 10 }, 0, { q: 5, r: 0 });
same(hand(joined), ['0,0 water', '5,1 water', '7,0 desert'], 'they move, and make way');
same(hand(joined, 4), [], 'none stay behind');

// Two characters' maps
const base = { hex: land(), town: new TownMapStore() };
base.hex.setByHand(0, [{ q: 0, r: 0 }], 'water');
const other = () => {
  const hex = land();
  hex.setByHand(0, hex.gapAt(0, 0, 0)!, 'swamp');
  return { hex, town: new TownMapStore() };
};
joinMaps(base, other(), 'trilok');
const once = hand(base.hex);
same(
  [once.length, base.hex.terrainByHand(0, 0, 0), base.hex.terrainByHand(0, 1, 0)],
  [7, 'water', 'swamp'],
  "another character's come along, one's own stay"
);
joinMaps(base, other(), 'trilok');
same([hand(base.hex), base.hex.islandCount], [once, 1], 'joining again adds nothing');
base.hex.clear();
same(hand(base.hex), [], 'cleared with the map');

if (failures) {
  console.error(`${failures} of ${checks} checks failed`);
  process.exit(1);
}
console.log(`All ${checks} hand-set hex checks passed`);
