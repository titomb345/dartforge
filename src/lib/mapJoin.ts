/**
 * Joining one character's map into another's, so that all characters can
 * share one (sharedMap.ts). DartMUD has one world: two maps of it are two
 * partly walked copies of the same hexes and rooms.
 *
 * Hexes first. Each island of the other map is laid over an island of the
 * base map where the two agree (`alignIsland`): on the game's own hex
 * addresses when both maps have them, else on terrain, with candidate spots
 * from shared landmarks and rare terrain. A join cannot be undone, so an
 * island that fits nowhere for certain stays an island of its own; walking
 * joins it later, as it does within one map.
 *
 * Then towns, room by room (`joinTown`). A pair of rooms that is one room
 * (same game number, same doorway on the same hex, the same room of a town
 * both maps have from one old copy, one sighting saved in both, or a room whose text and neighbors are
 * found once in each map) seeds TownMapStore.mergeTowns, which
 * walks both room graphs in step and refuses when they contradict each
 * other. Rooms only the other map has are placed beside their neighbors. The
 * base map's names, layout and icons win.
 */
import { cellKey, type HexCell, type HexMapStore } from './hexMap';
import type { HexTerrainType } from './hexTerrainPatterns';
import {
  hexAnchorKey,
  parseHexAnchor,
  type Town,
  type TownMapStore,
  type TownRoom,
} from './townMap';

export interface MapStores {
  hex: HexMapStore;
  town: TownMapStore;
}

export interface JoinReport {
  /** Hexes the base map did not have */
  hexesAdded: number;
  /** Islands of the other map that fit nowhere for certain */
  islandsApart: number;
  /** Rooms the base map did not have (whole towns included) */
  roomsAdded: number;
  /** Rooms found in both */
  roomsShared: number;
  /** Towns the base map did not have */
  townsAdded: string[];
  /** Rooms left out: loose copies of rooms the map already has */
  roomsLeftOut: number;
}

interface Alignment {
  island: number;
  dq: number;
  dr: number;
}

/** A landmark on more hexes than this ("a small stream") names no spot */
const LANDMARK_MAX = 12;
/** Most pairs of hexes of one rare terrain tried for candidate spots */
const TERRAIN_PAIRS_MAX = 60_000;
/** Candidate spots checked hex by hex */
const CANDIDATES = 40;
/** By terrain alone: hexes that must agree, of how many terrains, with at
 *  most one difference per DIFFER_PER agreeing, and how much rarer than
 *  chance the agreement is (bits) */
const AGREE_MIN = 30;
const TERRAINS_MIN = 3;
const DIFFER_PER = 10;
const BITS_MIN = 40;

/** Is the island in `base` as it is, hex for hex (one map copied from the
 *  other)? Then its size does not matter. */
function sameIsland(base: HexMapStore, cells: readonly HexCell[]): boolean {
  const terrains = new Set<string>();
  for (const c of cells) {
    const b = base.get(c.island, c.q, c.r);
    if (!b || b.terrain !== c.terrain || (b.addr && c.addr && b.addr !== c.addr)) return false;
    terrains.add(c.terrain);
  }
  return cells.length >= 7 && terrains.size >= 2;
}

/** Is it the island `base` has under the same number, both walked on since one
 *  was copied from the other? A hex untouched since then says so, by when it
 *  was seen, however small the island is. */
function copiedIsland(base: HexMapStore, cells: readonly HexCell[]): boolean {
  let untouched = 0;
  let agree = 0;
  let differ = 0;
  for (const c of cells) {
    const b = base.get(c.island, c.q, c.r);
    if (!b) continue;
    if (b.addr && c.addr && b.addr !== c.addr) return false;
    if (b.terrain !== c.terrain) differ++;
    else if (b.lastSeen === c.lastSeen) untouched++;
    else agree++;
  }
  return untouched > 0 && differ * DIFFER_PER <= agree + untouched;
}

/** Where island `cells` of another map lies on `base`; null when not certain */
export function alignIsland(base: HexMapStore, cells: readonly HexCell[]): Alignment | null {
  if (sameIsland(base, cells) || copiedIsland(base, cells))
    return { island: cells[0].island, dq: 0, dr: 0 };
  const votes = new Map<string, { at: Alignment; n: number }>();
  const vote = (b: { island: number; q: number; r: number }, c: HexCell, n: number) => {
    const at = { island: b.island, dq: b.q - c.q, dr: b.r - c.r };
    const key = cellKey(at.island, at.dq, at.dr);
    const had = votes.get(key);
    if (had) had.n += n;
    else votes.set(key, { at, n });
  };

  const byLandmark = new Map<string, HexCell[]>();
  const byTerrain = new Map<HexTerrainType, HexCell[]>();
  const add = <K>(index: Map<K, HexCell[]>, key: K, cell: HexCell) => {
    const list = index.get(key);
    if (list) list.push(cell);
    else index.set(key, [cell]);
  };
  for (const b of base.allCells()) {
    for (const l of b.landmarks) add(byLandmark, l.toLowerCase(), b);
    if (b.terrain !== 'unknown') add(byTerrain, b.terrain, b);
  }
  const mine = new Map<HexTerrainType, HexCell[]>();
  for (const c of cells) {
    const known = c.addr ? base.cellByAddr(c.addr) : undefined;
    if (known) vote(known, c, 100);
    for (const l of c.landmarks) {
      const there = byLandmark.get(l.toLowerCase()) ?? [];
      if (there.length <= LANDMARK_MAX) for (const b of there) vote(b, c, 1);
    }
    if (c.terrain !== 'unknown') add(mine, c.terrain, c);
  }
  const pairs = [...mine]
    .map(([t, list]) => ({ list, there: byTerrain.get(t) ?? [] }))
    .filter((p) => p.there.length > 0 && p.list.length * p.there.length <= TERRAIN_PAIRS_MAX)
    .sort((a, b) => a.list.length * a.there.length - b.list.length * b.there.length);
  if (pairs[0]) {
    for (const c of pairs[0].list) for (const b of pairs[0].there) vote(b, c, 0.1);
  }

  let best: (Alignment & { agree: number }) | null = null;
  let second = 0;
  const tried = [...votes.values()].sort((a, b) => b.n - a.n).slice(0, CANDIDATES);
  for (const { at } of tried) {
    let agree = 0;
    let differ = 0;
    let bits = 0;
    let addrs = 0;
    let clashes = 0;
    const terrains = new Set<string>();
    for (const c of cells) {
      const b = base.get(at.island, c.q + at.dq, c.r + at.dr);
      if (!b) continue;
      if (b.addr && c.addr) {
        if (b.addr === c.addr) addrs++;
        else clashes++;
      }
      if (b.terrain === 'unknown' || c.terrain === 'unknown') continue;
      if (b.terrain === c.terrain) {
        agree++;
        bits -= Math.log2(base.terrainShare(b.terrain));
        terrains.add(b.terrain);
      } else differ++;
    }
    const byAddress = addrs >= 2 && differ * 4 <= agree;
    const byGround =
      agree >= AGREE_MIN &&
      terrains.size >= TERRAINS_MIN &&
      differ * DIFFER_PER <= agree &&
      bits >= BITS_MIN;
    // (An address learned one hex off is known to happen; many are not)
    if (clashes * 10 > addrs || !(byAddress || byGround)) continue;
    const score = agree + addrs * 100;
    if (!best || score > best.agree) {
      second = best?.agree ?? 0;
      best = { ...at, agree: score };
    } else second = Math.max(second, score);
  }
  // Two spots about as good: not certain
  return best && second * 1.25 <= best.agree ? best : null;
}

/** A room's text and exits as one key ('' when there is too little of it) */
function identity(r: TownRoom): string {
  if (r.descFirst.length < 30) return '';
  return `${r.name}\n${r.descFirst.slice(0, 80)}\n${[...r.exitsEver].sort().join()}`;
}

/** Rooms whose identity (as `keyOf` has it) is found once among `towns` */
function uniqueRooms(
  towns: Iterable<Town>,
  keyOf: (r: TownRoom) => string = identity
): Map<string, { town: Town; room: TownRoom }> {
  const out = new Map<string, { town: Town; room: TownRoom }>();
  const twice = new Set<string>();
  for (const town of towns) {
    for (const room of town.rooms.values()) {
      const key = keyOf(room);
      if (!key || twice.has(key)) continue;
      if (out.delete(key)) twice.add(key);
      else out.set(key, { town, room });
    }
  }
  return out;
}

/** Do exits both rooms' maps have walked lead to rooms of one name (and at
 *  least one does)? */
function neighborsAgree(a: Town, ra: TownRoom, b: Town, rb: TownRoom): boolean {
  let same = 0;
  for (const [dir, idA] of Object.entries(ra.links)) {
    const idB = rb.links[dir as keyof TownRoom['links']];
    if (idA === undefined || idB === undefined) continue;
    if (a.rooms.get(idA)?.name !== b.rooms.get(idB)?.name) return false;
    same++;
  }
  return same > 0;
}

/** Room name and text, whatever its exits showed at the time */
const reading = (r: TownRoom) => `${r.name}\n${r.descFirst.slice(0, 80)}`;

/** The very sighting: a room last seen at one instant in both maps is a copy.
 *  (A place of one or two rooms can have nothing else to tell it by.) */
const sighting = (r: TownRoom) => `${reading(r)}\n${r.lastSeen}`;

/** Do two towns come from one old copy (a map copied from another character's
 *  keeps the room ids)? Their rooms of one id are then one room. */
function sameLineage(a: Town, b: Town): boolean {
  let same = 0;
  let differ = 0;
  for (const r of a.rooms.values()) {
    const there = b.rooms.get(r.id);
    if (!there) continue;
    if (reading(there) === reading(r)) same++;
    else differ++;
  }
  return same >= 3 && differ * 4 <= same;
}

/** Has the player named the town? (By itself it is called like a room) */
const ownName = (t: Town) => ![...t.rooms.values()].some((r) => r.name === t.name);

/** The room of `into` that is `r`, in towns of one lineage. (Look-alikes the
 *  two maps added since can share an id: an exit they share tells.) */
function twinOf(r: TownRoom, into: Town): number | undefined {
  const b = into.rooms.get(r.id);
  if (!b || reading(b) !== reading(r)) return undefined;
  const links = Object.entries(r.links);
  const shared = links.some(([dir, id]) => b.links[dir as keyof TownRoom['links']] === id);
  return shared || links.length === 0 ? b.id : undefined;
}

function dropNumber(room: TownRoom): void {
  delete room.num;
  delete room.numFirm;
  delete room.numEra;
}

/**
 * Join the adopted `town` into the towns of `base`. Its doorways and rooms
 * are tried one after the other until nothing more fits: a town can be in
 * pieces, and each needs its own match.
 */
function joinTown(map: TownMapStore, town: Town, base: ReadonlySet<Town>, report: JoinReport) {
  const targets = () => [...base].filter((t) => map.get(t.id) === t);
  const into = new Set<Town>();
  const kin = targets().filter((t) => sameLineage(town, t));
  const { size } = town.rooms;
  const layout = town.layout && new Map(town.layout);
  const named = ownName(town);
  /** Most of the town is in `t` now: its name and arrangement come along when
   *  they are the newer ones, or `t` has none from the player */
  const takeWords = (t: Town, rooms: ReadonlyMap<number, number>) => {
    const newer = (what: 'namedAt' | 'arrangedAt') => (town[what] ?? 0) > (t[what] ?? 0);
    if (newer('namedAt') || (named && !ownName(t))) {
      t.name = town.name;
      if (town.namedAt) t.namedAt = town.namedAt;
    }
    if (!newer('arrangedAt') && !(layout && !t.layout)) return;
    if (town.arrangedAt) t.arrangedAt = town.arrangedAt;
    const cells = new Map<number, { x: number; y: number }>();
    for (const [id, cell] of layout ?? []) {
      const at = rooms.get(id);
      if (at !== undefined) cells.set(at, cell);
    }
    // (Rooms it did not have keep their place where that is still free)
    const taken = new Set([...cells.values()].map((c) => `${c.x},${c.y}`));
    for (const [id, cell] of (layout && t.layout) || []) {
      if (!cells.has(id) && !taken.has(`${cell.x},${cell.y}`)) cells.set(id, cell);
    }
    if (cells.size > 0) t.layout = cells;
    else delete t.layout;
  };
  const attempt = (roomId: number, t: Town, tRoomId: number, sure = false): boolean => {
    const done = map.mergeTowns(town, roomId, t, tRoomId, {
      sameSeed: sure,
      otherMap: true,
      ...(kin.includes(t) ? { twin: (r: TownRoom) => twinOf(r, t) } : {}),
    });
    if (!done) return false;
    report.roomsShared += done.fused;
    report.roomsAdded += done.placed;
    into.add(t);
    if (done.moved * 2 >= size) takeWords(t, done.rooms);
    return true;
  };
  const joinOne = (): boolean => {
    const there = targets();
    // The game's own room numbers
    const byNum = new Map<string, { t: Town; room: TownRoom }>();
    for (const t of there)
      for (const r of t.rooms.values()) if (r.num) byNum.set(r.num, { t, room: r });
    for (const r of town.rooms.values()) {
      const hit = r.num ? byNum.get(r.num) : undefined;
      if (hit && hit.room.name === r.name && attempt(r.id, hit.t, hit.room.id)) return true;
    }
    // The same doorway on the same hex
    for (const [key, roomId] of Object.entries(town.anchors)) {
      const r = town.rooms.get(roomId);
      for (const t of there) {
        const b = t.anchors[key] !== undefined ? t.rooms.get(t.anchors[key]) : undefined;
        if (!r || !b || r.name !== b.name) continue;
        if (attempt(r.id, t, b.id) || attempt(r.id, t, b.id, true)) return true;
      }
    }
    // The same room of one old copy
    for (const t of kin) {
      for (const r of town.rooms.values()) {
        const twin = twinOf(r, t);
        if (twin !== undefined && attempt(r.id, t, twin)) return true;
      }
    }
    // One sighting in both
    const sighted = uniqueRooms(there, sighting);
    for (const [key, { room }] of uniqueRooms([town], sighting)) {
      const hit = sighted.get(key);
      if (hit && attempt(room.id, hit.town, hit.room.id, true)) return true;
    }
    // A room that reads like no other, with neighbors that agree
    const known = uniqueRooms(there);
    for (const [key, { room }] of uniqueRooms([town])) {
      const hit = known.get(key);
      if (!hit || !neighborsAgree(town, room, hit.town, hit.room)) continue;
      if (attempt(room.id, hit.town, hit.room.id)) return true;
    }
    return false;
  };
  const joinAll = () => {
    while (map.get(town.id) === town && joinOne());
  };
  joinAll();
  if (map.get(town.id) !== town) return;
  if ([...town.rooms.values()].some((r) => r.num)) {
    // Numbers from before a reboot say one room is two: go by the rest
    for (const r of town.rooms.values()) dropNumber(r);
    joinAll();
    if (map.get(town.id) !== town) return;
  }

  // What is left of a town that joined: loose pieces. One made only of rooms
  // the map has (by name in the towns it joined, by text anywhere) is a copy
  // the mapper left behind; the rest stays.
  if (into.size > 0) {
    const names = new Set<string>();
    for (const t of into) for (const r of t.rooms.values()) names.add(r.name);
    const texts = new Set<string>();
    for (const t of targets()) for (const r of t.rooms.values()) texts.add(reading(r));
    const known = (r: TownRoom) => names.has(r.name) || texts.has(reading(r));
    const seen = new Set<number>();
    const loose: number[] = [];
    for (const id of [...town.rooms.keys()]) {
      if (seen.has(id)) continue;
      const piece = [...map.componentOf(town, id)];
      for (const p of piece) seen.add(p);
      if (piece.every((p) => known(town.rooms.get(p)!))) loose.push(...piece);
    }
    report.roomsLeftOut += map.deleteRooms(town, loose);
    if (map.get(town.id) !== town) return;
  }
  report.roomsAdded += town.rooms.size;
  report.townsAdded.push(town.name);
}

/**
 * Join `other` (`character`'s map; not to be used afterwards) into `base`.
 * `character`'s position comes along (HexMapStore.places, TownMapStore.places).
 */
export function joinMaps(base: MapStores, other: MapStores, character: string): JoinReport {
  const report: JoinReport = {
    hexesAdded: 0,
    islandsApart: 0,
    roomsAdded: 0,
    roomsShared: 0,
    townsAdded: [],
    roomsLeftOut: 0,
  };

  // --- Hexes ---
  const had = base.hex.size;
  const moved = new Map<number, Alignment>();
  const islands = [...other.hex.islandSizes()].sort((a, b) => b[1] - a[1]);
  for (const [island] of islands) {
    const cells = other.hex.cellsOfIsland(island);
    const at = alignIsland(base.hex, cells);
    const adopted = base.hex.adopt(cells, other.hex.cellsByHand(island));
    if (at) {
      base.hex.mergeIslands(adopted, { q: 0, r: 0 }, at.island, { q: at.dq, r: at.dr }, true);
      moved.set(island, at);
    } else {
      if (had > 0) report.islandsApart++;
      moved.set(island, { island: adopted, dq: 0, dr: 0 });
    }
  }
  report.hexesAdded = base.hex.size - had;
  const hexPos = other.hex.pos;
  const by = hexPos ? moved.get(hexPos.island) : undefined;
  base.hex.places.set(character, {
    pos: hexPos && by ? { island: by.island, q: hexPos.q + by.dq, r: hexPos.r + by.dr } : null,
    lastStep: by ? other.hex.lastStep : null,
  });

  // --- Towns ---
  // Each map counts the game's renumberings for itself: numbers of maps that
  // counted differently cannot be compared, and stale ones say nothing
  const { town: map } = base;
  const sameCount = map.renumbered === other.town.renumbered;
  for (const t of other.town.towns.values()) {
    for (const r of t.rooms.values()) {
      if (r.num && (!sameCount || (r.numEra ?? 0) < other.town.renumbered)) dropNumber(r);
    }
  }
  const mine = new Set(map.towns.values());
  const anchored = new Map<string, Town>();
  for (const t of mine) for (const key of Object.keys(t.anchors)) anchored.set(key, t);
  const adopted = map.adopt(
    other.town,
    (key) => {
      const hex = parseHexAnchor(key);
      const m = hex ? moved.get(hex.island) : undefined;
      return hex && m ? hexAnchorKey(m.island, hex.q + m.dq, hex.r + m.dr) : null;
    },
    character
  );
  for (const t of adopted) joinTown(map, t, mine, report);

  // One hex leads into one place (TownMapStore.setAnchor): where the maps
  // differ the base map's holds, unless it is all the other place has
  for (const t of map.towns.values()) {
    for (const key of Object.keys(t.anchors)) {
      const owner = anchored.get(key);
      if (!owner || owner === t || map.get(owner.id) !== owner) continue;
      if (Object.keys(t.anchors).length > 1) delete t.anchors[key];
    }
  }
  return report;
}
