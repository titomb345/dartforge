/**
 * Hex map store — the global wilderness hex grid.
 *
 * The DartMUD wilderness is one fixed hex grid, so cells are keyed by
 * absolute axial coordinates. Every survey paints all visible hexes
 * (1, 7, or 19) onto this grid; the center hex is additionally marked
 * as visited.
 *
 * Islands: when the player teleports/recalls into unmapped territory and
 * the view can't be matched to any known position, mapping continues in a
 * fresh "island" (an independent coordinate frame). Islands merge back
 * into the main map when a survey inside one uniquely matches another.
 */

import type { Direction, HexCoord } from './hexUtils';
import { applyDirection, oppositeDirection, COMPASS_DIRECTIONS } from './hexUtils';
import type { HexTerrainType } from './hexTerrainPatterns';
import { MinHeap } from './minHeap';
import { EDGE_KINDS, describedEdges, type EdgeKind } from './hexEdges';
import {
  classifyLandmark,
  classifyLandmarks,
  isVesselLandmark,
  type HexMarkerType,
} from './mapMarkers';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface HexPos {
  island: number;
  q: number;
  r: number;
}

/** A route over the hex map (HexMapStore.findRoute) */
export interface HexRoute {
  dirs: Direction[];
  cost: number;
  /** Steps that cost concentration (rough ground, rivers, cliffs, water) */
  rough: number;
}

/** What it takes to get to a hex (HexMapStore.reachFrom) */
export interface HexReach {
  hex: HexPos;
  /** What the start it is reached from cost by itself */
  first: number;
  /** All of it, `first` included */
  cost: number;
  /** Hexes walked */
  steps: number;
  /** Steps that cost concentration */
  rough: number;
}

export interface HexCell {
  q: number;
  r: number;
  island: number;
  /** Terrain from hex art (authoritative; 'unknown' only if never resolved) */
  terrain: HexTerrainType;
  /** True if a river runs through this hex (overlay on top of terrain) */
  river: boolean;
  /** Hex sides a river runs along (drawn as blue edges) */
  riverEdges: Direction[];
  /** Hex sides with a cliff (climbing across costs concentration) */
  cliffEdges: Direction[];
  /** Hex sides with a bridge — a zero-concentration river crossing */
  bridgeEdges: Direction[];
  /** True if the player has stood in this hex */
  visited: boolean;
  visitCount: number;
  lastSeen: number;
  /** Landmark descriptions seen for this hex (deduped, capped) */
  landmarks: string[];
  /**
   * Point-of-interest marker. A HexMarkerType renders that icon instead of
   * the landmark diamond; 'none' means the user explicitly removed it (auto
   * classification must not re-add); null = unclassified (auto may fill it).
   */
  marker: HexMarkerType | 'none' | null;
  notes: string;
  /** Directions confirmed blocked from this cell (failed moves) */
  blocked: Direction[];
  /** Last room description seen while standing here */
  description: string;
  /**
   * The game's address for this hex: the id its neighbors' exits give it in
   * GMCP Room.Info (see gmcpRoom.ts). It stays the same through reboots,
   * so a later Room.Info naming it places the player exactly. Absent until
   * learned (and on maps saved before GMCP).
   */
  addr?: string;
}

export interface SerializedHexMap {
  version: 2;
  cells: Record<string, HexCell>;
  pos: HexPos | null;
  /** HexMapStore.lastStep (absent: unknown) */
  lastStep?: Direction;
  nextIsland: number;
  /** HexMapStore.places (absent: none) */
  places?: Record<string, HexPlace>;
  /** HexMapStore.byHand (absent: none) */
  byHand?: Record<string, HexTerrainType>;
}

/** Where one character stands on a map several share (HexMapStore.places) */
export interface HexPlace {
  pos: HexPos | null;
  lastStep: Direction | null;
}

const MAX_LANDMARKS_PER_CELL = 4;

/**
 * Movement is binary in DartMUD: a step either costs concentration or it
 * doesn't, and every concentration event (any rough hex, any river
 * crossing) hurts the same. Routing therefore minimizes
 * the NUMBER of concentration events first — one event costs as much as
 * 1000 free steps, so no realistic detour length ever trades against an
 * extra hit — and uses free-step count only as a tiebreaker among routes
 * with equally many events. Free terrain stays at 1 (not 0) for exactly
 * that tiebreak, and so the A* distance heuristic remains admissible.
 */
const CONC_HIT = 1000;

// Concentration terrain: mountains, hills, swamp, wasteland,
// desert — all identical. Plains, farmland, woods are free and equal.
const TERRAIN_COST: Record<HexTerrainType, number> = {
  plains: 1,
  farmland: 1,
  woods: 1,
  desert: CONC_HIT,
  hills: CONC_HIT,
  wasteland: CONC_HIT,
  swamp: CONC_HIT,
  mountains: CONC_HIT,
  river: CONC_HIT, // crossable (auto-swim) but a concentration event
  water: Infinity, // never on a route (see crossable)
  ocean: Infinity,
  unknown: 2,
};

/** Stepping across a river edge is a concentration event (swim across) */
const RIVER_CROSSING_COST = CONC_HIT;
/** A hex with a river through it likely means crossing it — same event */
const RIVER_INTERIOR_COST = CONC_HIT;

/** Can a route lead over the hex, or end there? Never when it is water, however
 *  often the player was on it: a step into it is refused ("You must swim to
 *  enter a body of water."), and boats have ways of their own */
export function crossable(cell: HexCell): boolean {
  return cell.terrain !== 'water' && cell.terrain !== 'ocean';
}

/** What the step `dir` from one hex into the next costs a route */
function stepInto(
  from: HexCell | undefined,
  to: HexCell,
  dir: Direction
): { cost: number; rough: boolean } {
  let cost = TERRAIN_COST[to.terrain] ?? 2;
  if (to.river) cost += RIVER_INTERIOR_COST;
  const opp = oppositeDirection(dir);
  // Crossing a river edge (swim) or a cliff edge (climb) is a
  // concentration event, same as rough terrain — unless a bridge
  // spans the edge (a zero-concentration crossing).
  const bridged = from?.bridgeEdges.includes(dir) || to.bridgeEdges.includes(opp);
  if (!bridged && (from?.riverEdges.includes(dir) || to.riverEdges.includes(opp))) {
    cost += RIVER_CROSSING_COST;
  }
  if (!bridged && (from?.cliffEdges.includes(dir) || to.cliffEdges.includes(opp))) {
    cost += CONC_HIT;
  }
  const rough = cost >= CONC_HIT;
  return { cost: to.visited ? cost : cost * 1.15, rough };
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export function cellKey(island: number, q: number, r: number): string {
  return `${island}:${q},${r}`;
}

const emptyCell = (
  island: number,
  q: number,
  r: number,
  terrain: HexTerrainType,
  now: number
): HexCell => ({
  q,
  r,
  island,
  terrain,
  river: false,
  riverEdges: [],
  cliffEdges: [],
  bridgeEdges: [],
  marker: null,
  visited: false,
  visitCount: 0,
  lastSeen: now,
  landmarks: [],
  notes: '',
  blocked: [],
  description: '',
});

/** Largest gap that counts as closed in (see HexMapStore.gapAt) */
const GAP_MAX = 400;

export class HexMapStore {
  private cells = new Map<string, HexCell>();
  /** terrain → set of cell keys, for fast global relocalization */
  private terrainIndex = new Map<HexTerrainType, Set<string>>();
  /** GMCP address → cell key (see HexCell.addr): one cell per address */
  private addrIndex = new Map<string, string>();
  pos: HexPos | null = null;
  /**
   * The step that brought the player to `pos` (what "back" retraces), null
   * when unknown. HexLocalizer keeps it; it is saved with the position so
   * an app restart and a reconnect to the character still in the game
   * keep it too (a fresh login forgets it: HexLocalizer.onLogin).
   */
  lastStep: Direction | null = null;
  nextIsland = 1;
  /** Where each character using this map was last (sharedMap.ts): `pos` and
   *  `lastStep` are those of the one playing. They follow island joins. */
  places = new Map<string, HexPlace>();
  /**
   * Terrain the player set for hexes the game has not shown (cell key →
   * terrain). Only drawn: it is a guess, so nothing that finds the position,
   * joins islands or plans a route may read it. The game's own terrain takes
   * its place (paint).
   */
  private byHand = new Map<string, HexTerrainType>();
  /** cellsByHand per island (drawn every frame); emptied when byHand changes */
  private handCells = new Map<number, HexCell[]>();
  /**
   * Told when an island is joined into another (mergeIslands): its hexes
   * moved by (dq, dr) into `into`'s frame. The owner moves what it keys by
   * hex (town anchors) along. Not saved.
   */
  onIslandsMerged: ((from: number, into: number, dq: number, dr: number) => void) | null = null;
  /**
   * islandSizes() as a scan of the cells would give it (null: not computed
   * since the last join or clear). Every survey and every redraw asks for
   * it, so it is kept: a new cell counts in here (paint), while a join of
   * islands, which moves cells, drops it for the next scan. A new island
   * comes last in a scan too (its one cell is the newest).
   */
  private islandCounts: Map<number, number> | null = null;
  /** visitedCount as a scan would give it, kept the same way (null: not
   *  computed since the last join or clear) */
  private visited: number | null = null;

  get size(): number {
    return this.cells.size;
  }

  get(island: number, q: number, r: number): HexCell | undefined {
    return this.cells.get(cellKey(island, q, r));
  }

  getAt(pos: HexPos): HexCell | undefined {
    return this.get(pos.island, pos.q, pos.r);
  }

  allCells(): IterableIterator<HexCell> {
    return this.cells.values();
  }

  cellsOfIsland(island: number): HexCell[] {
    const out: HexCell[] = [];
    for (const c of this.cells.values()) {
      if (c.island === island) out.push(c);
    }
    return out;
  }

  /** Distinct island ids present in the map, with cell counts (in the
   *  order the cells first show each island) */
  islandSizes(): Map<number, number> {
    return new Map(this.islandCountsNow());
  }

  /** islandSizes without the copy (callers only read it) */
  private islandCountsNow(): ReadonlyMap<number, number> {
    if (!this.islandCounts) {
      const sizes = new Map<number, number>();
      for (const c of this.cells.values()) {
        sizes.set(c.island, (sizes.get(c.island) ?? 0) + 1);
      }
      this.islandCounts = sizes;
    }
    return this.islandCounts;
  }

  /** How many islands the map has: islandSizes().size */
  get islandCount(): number {
    return this.islandCountsNow().size;
  }

  /** How many hexes the player has stood in */
  get visitedCount(): number {
    if (this.visited === null) {
      let visited = 0;
      for (const c of this.cells.values()) if (c.visited) visited++;
      this.visited = visited;
    }
    return this.visited;
  }

  /** The island with the most cells (the "main" map). Defaults to 0. */
  primaryIsland(): number {
    let best = 0;
    let bestCount = -1;
    for (const [island, count] of this.islandCountsNow()) {
      if (count > bestCount) {
        best = island;
        bestCount = count;
      }
    }
    return bestCount < 0 ? 0 : best;
  }

  /** Cell keys whose terrain matches (for relocalization candidate seeds) */
  keysWithTerrain(terrain: HexTerrainType): Set<string> | undefined {
    return this.terrainIndex.get(terrain);
  }

  /** How many cells have a known terrain */
  get knownCount(): number {
    let known = 0;
    for (const set of this.terrainIndex.values()) known += set.size;
    return known;
  }

  /** The share of the map's known cells that have this terrain */
  terrainShare(terrain: HexTerrainType): number {
    const known = this.knownCount;
    return known > 0 ? (this.terrainIndex.get(terrain)?.size ?? 0) / known : 0;
  }

  /** The cell the game's address names, if learned */
  cellByAddr(addr: string): HexCell | undefined {
    const key = this.addrIndex.get(addr);
    return key === undefined ? undefined : this.cells.get(key);
  }

  /** How many cells have a learned address */
  get addrCount(): number {
    return this.addrIndex.size;
  }

  /**
   * Give the cell at (island, q, r) the game's address for it, creating the
   * cell (terrain unknown) if needed. An address names one hex, so it moves
   * here from any cell that had it, and the cell's own old address (another
   * one) is forgotten. Returns true when anything changed.
   */
  setAddr(island: number, q: number, r: number, addr: string, now: number): boolean {
    const key = cellKey(island, q, r);
    const cell = this.cells.get(key);
    if (cell?.addr === addr && this.addrIndex.get(addr) === key) return false;
    const holder = this.addrIndex.get(addr);
    if (holder !== undefined && holder !== key) {
      const other = this.cells.get(holder);
      if (other) delete other.addr;
    }
    if (!cell) this.paint(island, q, r, 'unknown', now);
    const target = this.cells.get(key)!;
    if (target.addr && target.addr !== addr && this.addrIndex.get(target.addr) === key) {
      this.addrIndex.delete(target.addr);
    }
    target.addr = addr;
    this.addrIndex.set(addr, key);
    return true;
  }

  /** Forget an address (it was learned in the wrong place) */
  forgetAddr(addr: string): void {
    const key = this.addrIndex.get(addr);
    if (key === undefined) return;
    this.addrIndex.delete(addr);
    const cell = this.cells.get(key);
    if (cell?.addr === addr) delete cell.addr;
  }

  /** Remember the position as `character`'s */
  keepPlace(character: string): void {
    this.places.set(character, { pos: this.pos, lastStep: this.lastStep });
  }

  /** Go on from where `character` was (nowhere known: no position) */
  takePlace(character: string): void {
    const place = this.places.get(character);
    this.pos = place?.pos ?? null;
    this.lastStep = this.pos ? (place?.lastStep ?? null) : null;
  }

  /**
   * Take over an island of another map as a new island here (its cells must
   * not be used there afterwards). An address a cell here holds stays there.
   * `byHand`: its hexes set by hand (cellsByHand). Returns the new island's id.
   */
  adopt(cells: Iterable<HexCell>, byHand: Iterable<HexCell> = []): number {
    const island = this.nextIsland++;
    for (const { q, r, terrain } of byHand) this.byHand.set(cellKey(island, q, r), terrain);
    this.handCells.clear();
    for (const cell of cells) {
      cell.island = island;
      const key = cellKey(island, cell.q, cell.r);
      this.cells.set(key, cell);
      this.indexTerrain(key, cell.terrain);
      this.reindexAddr(cell, key);
    }
    this.islandCounts = null;
    this.visited = null;
    return island;
  }

  parseKey(key: string): HexPos {
    const colon = key.indexOf(':');
    const comma = key.indexOf(',', colon);
    return {
      island: Number(key.slice(0, colon)),
      q: Number(key.slice(colon + 1, comma)),
      r: Number(key.slice(comma + 1)),
    };
  }

  /**
   * Paint terrain onto a cell, creating it if needed.
   * Returns true if this overwrote a *different* known terrain (a conflict).
   */
  paint(island: number, q: number, r: number, terrain: HexTerrainType, now: number): boolean {
    const key = cellKey(island, q, r);
    if (terrain !== 'unknown' && this.byHand.delete(key)) this.handCells.clear();
    const existing = this.cells.get(key);
    if (!existing) {
      this.cells.set(key, emptyCell(island, q, r, terrain, now));
      this.indexTerrain(key, terrain);
      const counts = this.islandCounts;
      if (counts) counts.set(island, (counts.get(island) ?? 0) + 1);
      return false;
    }

    existing.lastSeen = now;
    if (terrain === 'unknown' || existing.terrain === terrain) return false;

    const conflict = existing.terrain !== 'unknown';
    this.deindexTerrain(key, existing.terrain);
    existing.terrain = terrain;
    this.indexTerrain(key, terrain);
    return conflict;
  }

  /** Has the game shown this hex? */
  private shown(key: string): boolean {
    return (this.cells.get(key)?.terrain ?? 'unknown') !== 'unknown';
  }

  /** Set the terrain of hexes the game has not shown; null takes it off */
  setByHand(island: number, hexes: Iterable<HexCoord>, terrain: HexTerrainType | null): void {
    this.handCells.clear();
    for (const { q, r } of hexes) {
      const key = cellKey(island, q, r);
      if (this.shown(key)) continue;
      if (terrain) this.byHand.set(key, terrain);
      else this.byHand.delete(key);
    }
  }

  /** The terrain the player set for a hex */
  terrainByHand(island: number, q: number, r: number): HexTerrainType | null {
    return this.byHand.get(cellKey(island, q, r)) ?? null;
  }

  /** The hexes set by hand, as cells to draw (not cells of the map) */
  cellsByHand(island: number): readonly HexCell[] {
    const had = this.handCells.get(island);
    if (had) return had;
    const out: HexCell[] = [];
    for (const [key, terrain] of this.byHand) {
      const at = this.parseKey(key);
      if (at.island === island) out.push(emptyCell(island, at.q, at.r, terrain, 0));
    }
    this.handCells.set(island, out);
    return out;
  }

  /**
   * The gap a hex is in: all hexes around it the game has not shown, those
   * set by hand among them. Null when nothing closes it in.
   */
  gapAt(island: number, q: number, r: number): HexCoord[] | null {
    if (this.shown(cellKey(island, q, r))) return null;
    const gap: HexCoord[] = [{ q, r }];
    const seen = new Set([cellKey(island, q, r)]);
    for (let i = 0; i < gap.length; i++) {
      if (gap.length > GAP_MAX) return null;
      for (const dir of COMPASS_DIRECTIONS) {
        const next = applyDirection(gap[i], dir);
        const key = cellKey(island, next.q, next.r);
        if (seen.has(key) || this.shown(key)) continue;
        seen.add(key);
        gap.push(next);
      }
    }
    return gap;
  }

  /** Mark a river running through a cell (sticky — rivers don't move). */
  markRiver(island: number, q: number, r: number): void {
    const cell = this.cells.get(cellKey(island, q, r));
    if (cell) cell.river = true;
  }

  private edgesOf(cell: HexCell, kind: EdgeKind): Direction[] {
    if (kind === 'river') return cell.riverEdges;
    if (kind === 'cliff') return cell.cliffEdges;
    return cell.bridgeEdges;
  }

  private setEdgesOf(cell: HexCell, kind: EdgeKind, edges: Direction[]): void {
    if (kind === 'river') cell.riverEdges = edges;
    else if (kind === 'cliff') cell.cliffEdges = edges;
    else cell.bridgeEdges = edges;
  }

  /**
   * Mark a river/cliff along one side of a cell, mirroring onto the
   * neighbor's opposite side (the edge is shared). Art detection is a
   * heuristic PREVIEW — it may only touch unvisited cells; visited cells'
   * edges are owned by their room descriptions (see setVisitedEdges).
   */
  markEdge(
    kind: EdgeKind,
    island: number,
    q: number,
    r: number,
    dir: Direction,
    source: 'art' | 'description' = 'description'
  ): void {
    const cell = this.cells.get(cellKey(island, q, r));
    const n = applyDirection({ q, r }, dir);
    const neighbor = this.cells.get(cellKey(island, n.q, n.r));
    const opp = oppositeDirection(dir);

    if (source === 'art') {
      // A shared edge is OWNED by whichever side has been visited — its
      // room description already ruled on it. Art previews may not add
      // what a visited side's description didn't confirm, on EITHER side.
      if (cell?.visited && !this.edgesOf(cell, kind).includes(dir)) return;
      if (neighbor?.visited && !this.edgesOf(neighbor, kind).includes(opp)) return;
    }

    if (cell && !this.edgesOf(cell, kind).includes(dir)) this.edgesOf(cell, kind).push(dir);
    if (neighbor && !this.edgesOf(neighbor, kind).includes(opp)) {
      this.edgesOf(neighbor, kind).push(opp);
    }
  }

  /** Does a hex's own description vouch for an edge it is marked with?
   *  (Visited but no description kept: the mark is taken at its word) */
  private confirms(cell: HexCell, kind: EdgeKind, dir: Direction): boolean {
    if (!cell.visited) return false;
    return !cell.description || describedEdges(kind, cell.description).includes(dir);
  }

  /** Remove edges between two visited hexes that neither description names
   *  (maps saved while setVisitedEdges could not) */
  private dropDeniedEdges(): void {
    for (const cell of this.cells.values()) {
      if (!cell.visited) continue;
      for (const kind of EDGE_KINDS) {
        for (const dir of [...this.edgesOf(cell, kind)]) {
          const n = applyDirection(cell, dir);
          const neighbor = this.cells.get(cellKey(cell.island, n.q, n.r));
          const opp = oppositeDirection(dir);
          if (!neighbor?.visited || this.confirms(cell, kind, dir)) continue;
          if (this.confirms(neighbor, kind, opp)) continue;
          for (const [c, d] of [
            [cell, dir],
            [neighbor, opp],
          ] as const) {
            this.setEdgesOf(
              c,
              kind,
              this.edgesOf(c, kind).filter((x) => x !== d)
            );
          }
        }
      }
    }
  }

  /**
   * Authoritatively set a VISITED cell's river/cliff edges from its room
   * description. The description lists every such side of the hex you're
   * standing on, so this REPLACES whatever art previews had painted —
   * wrong art-based marks disappear the moment you stand on the hex.
   * Edges confirmed by visited neighbors' own descriptions are kept, and
   * this cell's edges mirror onto its neighbors. (Their descriptions, not
   * their marks: a mark drawn on both sides while the map was a hex off was
   * kept by each side because the other had it, for good.)
   */
  setVisitedEdges(kind: EdgeKind, island: number, q: number, r: number, dirs: Direction[]): void {
    const cell = this.cells.get(cellKey(island, q, r));
    if (!cell) return;
    const edges = [...dirs];
    for (const dir of COMPASS_DIRECTIONS) {
      const n = applyDirection({ q, r }, dir);
      const neighbor = this.cells.get(cellKey(island, n.q, n.r));
      if (!neighbor) continue;
      const opp = oppositeDirection(dir);
      if (dirs.includes(dir)) continue;
      if (this.edgesOf(neighbor, kind).includes(opp) && this.confirms(neighbor, kind, opp)) {
        edges.push(dir);
      } else {
        // This description says NO river/cliff on that side, and nothing
        // says otherwise: scrub the stale mirror off the neighbor
        this.setEdgesOf(
          neighbor,
          kind,
          this.edgesOf(neighbor, kind).filter((d) => d !== opp)
        );
      }
    }
    this.setEdgesOf(cell, kind, edges);
    for (const dir of dirs) {
      const n = applyDirection({ q, r }, dir);
      const neighbor = this.cells.get(cellKey(island, n.q, n.r));
      const opp = oppositeDirection(dir);
      if (neighbor && !this.edgesOf(neighbor, kind).includes(opp)) {
        this.edgesOf(neighbor, kind).push(opp);
      }
    }
  }

  /** Mark a cell visited (creates it if needed) and store its description. */
  markVisited(island: number, q: number, r: number, description: string, now: number): HexCell {
    this.paint(island, q, r, 'unknown', now);
    const cell = this.cells.get(cellKey(island, q, r))!;
    if (!cell.visited && this.visited !== null) this.visited++;
    cell.visited = true;
    cell.visitCount += 1;
    cell.lastSeen = now;
    if (description) cell.description = description;
    return cell;
  }

  addLandmark(island: number, q: number, r: number, text: string, now: number): void {
    const trimmed = text.trim().replace(/\.$/, '');
    if (!trimmed || isVesselLandmark(trimmed)) return; // boats move (see isVesselLandmark)
    this.paint(island, q, r, 'unknown', now);
    const cell = this.cells.get(cellKey(island, q, r))!;
    // Auto-classify landmarks (never overrides a user's explicit choice)
    if (cell.marker === null) cell.marker = classifyLandmark(trimmed);
    const lower = trimmed.toLowerCase();
    if (cell.landmarks.some((l) => l.toLowerCase() === lower)) return;
    cell.landmarks.push(trimmed);
    if (cell.landmarks.length > MAX_LANDMARKS_PER_CELL) cell.landmarks.shift();
  }

  /**
   * Set a hex's marker from the picker. 'none' records the user's explicit
   * removal so auto classification won't re-add one; null returns the hex
   * to AUTO and immediately re-classifies from its known landmarks.
   */
  setMarker(island: number, q: number, r: number, marker: HexMarkerType | 'none' | null): void {
    const cell = this.cells.get(cellKey(island, q, r));
    if (!cell) return;
    cell.marker = marker === null ? classifyLandmarks(cell.landmarks) : marker;
  }

  /** Record a blocked exit (both sides if the target cell exists). */
  markBlocked(pos: HexPos, dir: Direction): void {
    const cell = this.getAt(pos);
    if (cell && !cell.blocked.includes(dir)) cell.blocked.push(dir);
    const t = applyDirection(pos, dir);
    const target = this.get(pos.island, t.q, t.r);
    const opp = oppositeDirection(dir);
    if (target && !target.blocked.includes(opp)) target.blocked.push(opp);
  }

  /** Remove a blocked mark (both sides) — a move through it succeeded. */
  unmarkBlocked(pos: HexPos, dir: Direction): void {
    const cell = this.getAt(pos);
    if (cell) cell.blocked = cell.blocked.filter((d) => d !== dir);
    const t = applyDirection(pos, dir);
    const target = this.get(pos.island, t.q, t.r);
    const opp = oppositeDirection(dir);
    if (target) target.blocked = target.blocked.filter((d) => d !== opp);
  }

  /** Clear ALL blocked marks on a cell, including the mirrored neighbor sides. */
  clearBlocked(island: number, q: number, r: number): void {
    const cell = this.get(island, q, r);
    if (!cell) return;
    for (const dir of cell.blocked) {
      const t = applyDirection({ q, r }, dir);
      const target = this.get(island, t.q, t.r);
      if (target) {
        const opp = oppositeDirection(dir);
        target.blocked = target.blocked.filter((d) => d !== opp);
      }
    }
    cell.blocked = [];
  }

  /**
   * Clear river and cliff marks on a cell (interior + edges, including the
   * mirrored neighbor sides). Correct marks re-detect on the next survey.
   */
  clearOverlayMarks(island: number, q: number, r: number): void {
    const cell = this.get(island, q, r);
    if (!cell) return;
    for (const kind of ['river', 'cliff', 'bridge'] as const) {
      for (const dir of this.edgesOf(cell, kind)) {
        const t = applyDirection({ q, r }, dir);
        const target = this.get(island, t.q, t.r);
        if (target) {
          const opp = oppositeDirection(dir);
          this.setEdgesOf(
            target,
            kind,
            this.edgesOf(target, kind).filter((d) => d !== opp)
          );
        }
      }
      this.setEdgesOf(cell, kind, []);
    }
    cell.river = false;
  }

  /**
   * Forget what the hex has on it: its landmarks and its icon ("No icon"
   * stays). The hex, its terrain, notes and edges are kept; a landmark that
   * is really there comes back with the next look at it.
   */
  clearPlaces(island: number, q: number, r: number): void {
    const cell = this.get(island, q, r);
    if (!cell) return;
    cell.landmarks = [];
    if (cell.marker !== 'none') cell.marker = null;
  }

  setNotes(island: number, q: number, r: number, notes: string): void {
    const cell = this.cells.get(cellKey(island, q, r));
    if (cell) cell.notes = notes;
  }

  clear(): void {
    this.cells.clear();
    this.islandCounts = null;
    this.visited = null;
    this.terrainIndex.clear();
    this.addrIndex.clear();
    this.pos = null;
    this.lastStep = null;
    this.places.clear();
    this.byHand.clear();
    this.handCells.clear();
    this.nextIsland = 1;
  }

  // -------------------------------------------------------------------------
  // Island merging
  // -------------------------------------------------------------------------

  /**
   * Would joining island `from` into `into`, with `fromAnchor` on
   * `intoAnchor`, keep every address on one cell? False when a cell of
   * `from` lands on one of `into` holding another address: the game's ids
   * say the two pieces do not line up there. (An address is on one cell at
   * a time, setAddr, so it cannot be on both islands already.)
   */
  addressesAgree(from: number, fromAnchor: HexCoord, into: number, intoAnchor: HexCoord): boolean {
    if (from === into) return true;
    const dq = intoAnchor.q - fromAnchor.q;
    const dr = intoAnchor.r - fromAnchor.r;
    for (const cell of this.cellsOfIsland(from)) {
      if (!cell.addr) continue;
      const there = this.get(into, cell.q + dq, cell.r + dr)?.addr;
      if (there && there !== cell.addr) return false;
    }
    return true;
  }

  /**
   * Merge island `from` into island `into`, translating all cells so that
   * `fromAnchor` (a position in `from`) lands on `intoAnchor` (in `into`).
   * Cell data at colliding coordinates is merged (visited wins, landmarks union).
   * `otherMap`: `from` is of another map, which may be a copy of this one, so
   * visits are not added up.
   */
  mergeIslands(
    from: number,
    fromAnchor: HexCoord,
    into: number,
    intoAnchor: HexCoord,
    otherMap = false
  ): void {
    if (from === into) return;
    const dq = intoAnchor.q - fromAnchor.q;
    const dr = intoAnchor.r - fromAnchor.r;
    // (Moved cells go to the end of the cells' order: counted afresh)
    this.islandCounts = null;
    this.visited = null;

    const moving = this.cellsOfIsland(from);
    for (const cell of moving) {
      this.cells.delete(cellKey(from, cell.q, cell.r));
      this.deindexTerrain(cellKey(from, cell.q, cell.r), cell.terrain);
      if (cell.addr && this.addrIndex.get(cell.addr) === cellKey(from, cell.q, cell.r)) {
        this.addrIndex.delete(cell.addr);
      }
      const nq = cell.q + dq;
      const nr = cell.r + dr;
      const targetKey = cellKey(into, nq, nr);
      const existing = this.cells.get(targetKey);
      if (!existing) {
        cell.q = nq;
        cell.r = nr;
        cell.island = into;
        this.cells.set(targetKey, cell);
        this.indexTerrain(targetKey, cell.terrain);
        this.reindexAddr(cell, targetKey);
      } else {
        // Merge: prefer the fresher terrain, keep visited status from either
        if (cell.lastSeen > existing.lastSeen && cell.terrain !== 'unknown') {
          this.deindexTerrain(targetKey, existing.terrain);
          existing.terrain = cell.terrain;
          this.indexTerrain(targetKey, existing.terrain);
        }
        existing.river = existing.river || cell.river;
        for (const re of cell.riverEdges) {
          if (!existing.riverEdges.includes(re)) existing.riverEdges.push(re);
        }
        for (const ce of cell.cliffEdges) {
          if (!existing.cliffEdges.includes(ce)) existing.cliffEdges.push(ce);
        }
        for (const be of cell.bridgeEdges) {
          if (!existing.bridgeEdges.includes(be)) existing.bridgeEdges.push(be);
        }
        existing.visited = existing.visited || cell.visited;
        existing.visitCount = otherMap
          ? Math.max(existing.visitCount, cell.visitCount)
          : existing.visitCount + cell.visitCount;
        existing.lastSeen = Math.max(existing.lastSeen, cell.lastSeen);
        // (A marker the player chose, or took off, over one that came by itself)
        const own = (c: HexCell) => c.marker !== classifyLandmarks(c.landmarks);
        const takesMarker =
          existing.marker === null || (cell.marker !== null && own(cell) && !own(existing));
        for (const l of cell.landmarks) {
          if (!existing.landmarks.some((e) => e.toLowerCase() === l.toLowerCase())) {
            existing.landmarks.push(l);
          }
        }
        existing.landmarks = existing.landmarks.slice(-MAX_LANDMARKS_PER_CELL);
        if (takesMarker) existing.marker = cell.marker;
        if (!existing.notes) existing.notes = cell.notes;
        else if (cell.notes && !existing.notes.includes(cell.notes)) {
          existing.notes += `\n${cell.notes}`;
        }
        if (!existing.description) existing.description = cell.description;
        for (const b of cell.blocked) {
          if (!existing.blocked.includes(b)) existing.blocked.push(b);
        }
        // Two addresses for one hex: the one already here stays (the merge
        // was decided on its frame); the moving one is forgotten
        if (!existing.addr && cell.addr) {
          existing.addr = cell.addr;
          this.reindexAddr(existing, targetKey);
        }
      }
    }

    this.handCells.clear();
    for (const [key, terrain] of [...this.byHand]) {
      const at = this.parseKey(key);
      if (at.island !== from && at.island !== into) continue;
      if (at.island === from) this.byHand.delete(key);
      const there =
        at.island === from ? cellKey(into, at.q + dq, at.r + dr) : cellKey(into, at.q, at.r);
      if (this.shown(there)) this.byHand.delete(there);
      else if (!this.byHand.has(there)) this.byHand.set(there, terrain);
    }

    if (this.pos && this.pos.island === from) {
      this.pos = { island: into, q: this.pos.q + dq, r: this.pos.r + dr };
    }
    for (const place of this.places.values()) {
      if (place.pos?.island !== from) continue;
      place.pos = { island: into, q: place.pos.q + dq, r: place.pos.r + dr };
    }
    this.onIslandsMerged?.(from, into, dq, dr);
  }

  // -------------------------------------------------------------------------
  // Pathfinding — A* over known cells
  // -------------------------------------------------------------------------

  /**
   * Find a path from `from` to `to` (same island) through known cells.
   * Water is never stepped into; a route may begin there (a swimmer's).
   * Blocked edges are respected. Returns null if unreachable.
   *
   * Step costs are terrain-aware: swamp/hills/mountains/wasteland carry
   * concentration hits in DartMUD, so routes prefer plains/farmland/woods
   * and only cut through rough terrain when the detour would be far longer.
   * Costs are weights, not exclusions — if the only route is rough, it's
   * still taken. The minimum cost is 1, keeping the A* heuristic admissible.
   */
  findPath(from: HexPos, to: HexPos, maxNodes = 30000): Direction[] | null {
    return this.findRoute(from, to, maxNodes)?.dirs ?? null;
  }

  /** findPath, with what the route costs (to compare routes) and how many
   *  of its steps cost concentration */
  findRoute(from: HexPos, to: HexPos, maxNodes = 30000): HexRoute | null {
    if (from.island !== to.island) return null;
    if (from.q === to.q && from.r === to.r) return { dirs: [], cost: 0, rough: 0 };
    if (!this.get(to.island, to.q, to.r)) return null;

    const island = from.island;
    const startKey = `${from.q},${from.r}`;
    const goalKey = `${to.q},${to.r}`;

    const dist = (a: HexCoord, b: HexCoord) =>
      (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;

    interface Node {
      q: number;
      r: number;
      g: number;
      f: number;
      /** When it was first found: of hexes as good as each other the first goes on */
      turn: number;
      /** Steps up to here that cost concentration */
      rough: number;
      parent: string | null;
      dir: Direction | null;
    }

    const open = new Map<string, Node>();
    const closed = new Map<string, Node>();
    // (A hex found again by a better way is in here twice: its better entry
    // comes first, and the other finds the hex done)
    const next = new MinHeap<string>();
    let found = 0;
    const put = (key: string, node: Node) => {
      open.set(key, node);
      next.push(node.f, node.turn, key);
    };
    put(startKey, {
      q: from.q,
      r: from.r,
      g: 0,
      f: dist(from, to),
      turn: found++,
      rough: 0,
      parent: null,
      dir: null,
    });

    let explored = 0;
    while (open.size > 0 && explored < maxNodes) {
      const bestKey = next.pop()!;
      const best = open.get(bestKey);
      if (!best) continue;
      open.delete(bestKey);
      closed.set(bestKey, best);
      explored++;

      if (bestKey === goalKey) {
        // Reconstruct
        const dirs: Direction[] = [];
        let cur: Node | null = best;
        while (cur && cur.dir) {
          dirs.unshift(cur.dir);
          cur = cur.parent ? (closed.get(cur.parent) ?? null) : null;
        }
        return { dirs, cost: best.g, rough: best.rough };
      }

      const cell = this.get(island, best.q, best.r);
      for (const dir of COMPASS_DIRECTIONS) {
        if (cell?.blocked.includes(dir)) continue;
        const n = applyDirection(best, dir);
        const nKey = `${n.q},${n.r}`;
        if (closed.has(nKey)) continue;
        const nCell = this.get(island, n.q, n.r);
        if (!nCell) continue;
        if (!crossable(nCell)) continue;
        const step = stepInto(cell, nCell, dir);
        const rough = best.rough + (step.rough ? 1 : 0);
        const g = best.g + step.cost;
        const existing = open.get(nKey);
        if (!existing || g < existing.g) {
          put(nKey, {
            q: n.q,
            r: n.r,
            g,
            f: g + dist(n, to),
            turn: existing?.turn ?? found++,
            rough,
            parent: bestKey,
            dir,
          });
        }
      }
    }

    return null;
  }

  /**
   * Every hex that can be walked to from any of `starts` (each with what it
   * costs to get there first), by cell key: what findRoute gives for the
   * best start, for all goals at once.
   */
  reachFrom(starts: readonly { hex: HexPos; cost: number }[]): Map<string, HexReach> {
    type Open = HexReach & { turn: number };
    const open = new Map<string, Open>();
    const done = new Map<string, HexReach>();
    // (As in findRoute)
    const next = new MinHeap<string>();
    let found = 0;
    const put = (key: string, at: Open) => {
      open.set(key, at);
      next.push(at.cost, at.turn, key);
    };
    for (const { hex, cost } of starts) {
      const key = cellKey(hex.island, hex.q, hex.r);
      const same = open.get(key);
      if (same && same.cost <= cost) continue;
      const turn = same?.turn ?? found++;
      put(key, { hex, first: cost, cost, steps: 0, rough: 0, turn });
    }
    while (open.size > 0) {
      const key = next.pop()!;
      const best = open.get(key);
      if (!best) continue;
      const { turn: _turn, ...at } = best;
      const { cost } = at;
      open.delete(key);
      done.set(key, at);
      const { island } = at.hex;
      const cell = this.cells.get(key);
      for (const dir of COMPASS_DIRECTIONS) {
        if (cell?.blocked.includes(dir)) continue;
        const n = applyDirection(at.hex, dir);
        const nKey = cellKey(island, n.q, n.r);
        const nCell = this.cells.get(nKey);
        if (!nCell || done.has(nKey) || !crossable(nCell)) continue;
        const step = stepInto(cell, nCell, dir);
        const known = open.get(nKey);
        if (known && known.cost <= cost + step.cost) continue;
        put(nKey, {
          hex: { island, q: n.q, r: n.r },
          first: at.first,
          cost: cost + step.cost,
          steps: at.steps + 1,
          rough: at.rough + (step.rough ? 1 : 0),
          turn: known?.turn ?? found++,
        });
      }
    }
    return done;
  }

  // -------------------------------------------------------------------------
  // Serialization
  // -------------------------------------------------------------------------

  serialize(): SerializedHexMap {
    const cells: Record<string, HexCell> = {};
    for (const [key, cell] of this.cells) {
      cells[key] = cell;
    }
    return {
      version: 2,
      cells,
      pos: this.pos,
      ...(this.lastStep ? { lastStep: this.lastStep } : {}),
      nextIsland: this.nextIsland,
      ...(this.places.size > 0 ? { places: Object.fromEntries(this.places) } : {}),
      ...(this.byHand.size > 0 ? { byHand: Object.fromEntries(this.byHand) } : {}),
    };
  }

  static deserialize(data: unknown): HexMapStore {
    const store = new HexMapStore();
    if (!data || typeof data !== 'object') return store;
    const d = data as Partial<SerializedHexMap>;
    // Older formats (v1 room-graph maps) are discarded — they were built by
    // the broken pre-v2 mapper and contain no salvageable data.
    if (d.version !== 2 || !d.cells) return store;
    for (const [key, cell] of Object.entries(d.cells)) {
      if (!cell || typeof cell.q !== 'number' || typeof cell.r !== 'number') continue;
      // Boats saved as landmarks before they were told apart (every hex a
      // rowboat crossed got a boat icon): drop them, and the boat icon they
      // gave the hex goes with them (re-classified from what is left)
      const saved = Array.isArray(cell.landmarks) ? cell.landmarks : [];
      const landmarks = saved.filter((l) => typeof l === 'string' && !isVesselLandmark(l));
      const marker =
        landmarks.length < saved.length && cell.marker === 'boat'
          ? classifyLandmarks(landmarks)
          : (cell.marker ?? classifyLandmarks(landmarks));
      const c: HexCell = {
        q: cell.q,
        r: cell.r,
        island: cell.island ?? 0,
        terrain: cell.terrain ?? 'unknown',
        river: !!cell.river,
        riverEdges: Array.isArray(cell.riverEdges) ? cell.riverEdges : [],
        cliffEdges: Array.isArray(cell.cliffEdges) ? cell.cliffEdges : [],
        bridgeEdges: Array.isArray(cell.bridgeEdges) ? cell.bridgeEdges : [],
        visited: !!cell.visited,
        visitCount: cell.visitCount ?? 0,
        lastSeen: cell.lastSeen ?? 0,
        landmarks,
        // Classify pre-existing saved landmarks on load — unclassified cells
        // pick up the current icon vocabulary; explicit choices (any type,
        // or 'none') are preserved verbatim.
        marker,
        notes: cell.notes ?? '',
        blocked: Array.isArray(cell.blocked) ? cell.blocked : [],
        description: cell.description ?? '',
      };
      // An address names one hex: a second cell claiming it keeps none
      if (typeof cell.addr === 'string' && cell.addr && !store.addrIndex.has(cell.addr)) {
        c.addr = cell.addr;
        store.addrIndex.set(cell.addr, key);
      }
      store.cells.set(key, c);
      store.indexTerrain(key, c.terrain);
    }
    store.dropDeniedEdges();
    const step = (pos: HexPos | null, dir: unknown) =>
      pos && (COMPASS_DIRECTIONS as readonly unknown[]).includes(dir) ? (dir as Direction) : null;
    store.pos = d.pos ?? null;
    store.lastStep = step(store.pos, d.lastStep);
    for (const [character, p] of Object.entries(d.places ?? {})) {
      const pos = p?.pos ?? null;
      store.places.set(character, { pos, lastStep: step(pos, p?.lastStep) });
    }
    for (const [key, terrain] of Object.entries(d.byHand ?? {})) {
      if (terrain in TERRAIN_COST && terrain !== 'unknown' && !store.shown(key)) {
        store.byHand.set(key, terrain);
      }
    }
    store.nextIsland = d.nextIsland ?? 1;
    return store;
  }

  /**
   * For a copy of another map (mapNews.ts): `changed` holds the cells that are
   * new or different there now, and all else that is saved with a map. `gone`:
   * the keys of cells it does not have any more.
   */
  takeOver(changed: HexMapStore, gone: readonly string[]): void {
    const forget = (key: string) => {
      const cell = this.cells.get(key);
      if (!cell) return;
      this.deindexTerrain(key, cell.terrain);
      if (cell.addr && this.addrIndex.get(cell.addr) === key) this.addrIndex.delete(cell.addr);
    };
    for (const key of gone) {
      forget(key);
      this.cells.delete(key);
    }
    // (All of the old ones first: an address may have moved to another cell)
    for (const key of changed.cells.keys()) forget(key);
    for (const [key, cell] of changed.cells) {
      this.cells.set(key, cell);
      this.indexTerrain(key, cell.terrain);
      if (cell.addr) this.addrIndex.set(cell.addr, key);
    }
    this.islandCounts = null;
    this.visited = null;
    this.pos = changed.pos;
    this.lastStep = changed.lastStep;
    this.nextIsland = changed.nextIsland;
    this.places = changed.places;
    this.byHand = changed.byHand;
    this.handCells.clear();
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private indexTerrain(key: string, terrain: HexTerrainType): void {
    if (terrain === 'unknown') return;
    let set = this.terrainIndex.get(terrain);
    if (!set) {
      set = new Set();
      this.terrainIndex.set(terrain, set);
    }
    set.add(key);
  }

  private deindexTerrain(key: string, terrain: HexTerrainType): void {
    this.terrainIndex.get(terrain)?.delete(key);
  }

  /** Index a moved cell's address at its new key (an address already held
   *  by another cell there stays with that cell) */
  private reindexAddr(cell: HexCell, key: string): void {
    if (!cell.addr) return;
    const holder = this.addrIndex.get(cell.addr);
    if (holder === undefined || holder === key) this.addrIndex.set(cell.addr, key);
    else delete cell.addr;
  }
}
