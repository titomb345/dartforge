/**
 * Regression test: the world map's hex addresses from GMCP Room.Info
 * (HexLocalizer.onRoomInfo, HexMapStore addresses). A synthetic world with
 * look-alike-free terrain; every hex's neighbors give it a fixed address.
 *  1. learning: a message on a sound position learns the six neighbors'
 *     addresses, and the next hex's message confirms the position
 *  2. a one-hex view: the game's terrain fills the ring it cannot see
 *  3. correction: addresses that put the player one hex on (a move no
 *     survey showed) move the position, and the move is spent
 *  4. a portal: the survey that cannot be placed waits for its message
 *     and is placed by address; one the player walks on from is dropped
 *     (the next waits in its place), and a building entered meanwhile
 *     leaves the position unknown instead of guessing
 *  5. no message for a long wait, or a login: surveys go by terrain again
 *  6. a terrain search's wrong match: what is learned meanwhile is
 *     provisional (no evidence for the guess, never over a learned
 *     address) and moves with the position when known addresses correct it
 *  7. islands: addresses another island holds are never taken; when they
 *     are the majority, the islands join
 *  8. repair: addresses learned in the wrong place, which the terrain
 *     plainly contradicts, are forgotten
 *  9. HexMapStore: addresses survive a save (one cell per address) and an
 *     island merge
 */
import { HexLocalizer, type SurveyInput } from '../../src/lib/hexLocalizer';
import { HexMapStore, type HexPos } from '../../src/lib/hexMap';
import { applyDirection, type Direction } from '../../src/lib/hexUtils';
import type { HexTerrainType } from '../../src/lib/hexTerrainPatterns';
import type { ParsedHexArt } from '../../src/lib/hexArtParser';
import { parseRoomInfo, type GmcpRoomInfo } from '../../src/lib/gmcpRoom';

let failed = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) {
    failed++;
    console.error(`FAIL: ${msg}`);
  } else console.log(`ok   ${msg}`);
};
const show = (v: unknown) => JSON.stringify(v);

// --- The world -------------------------------------------------------------

const TERRAINS: HexTerrainType[] = [
  'plains',
  'farmland',
  'hills',
  'swamp',
  'woods',
  'mountains',
  'desert',
];
const NAME: Record<string, string> = {
  plains: 'vast plains',
  farmland: 'farmland',
  hills: 'hills',
  swamp: 'swamp',
  woods: 'woods',
  mountains: 'tall mountains',
  desert: 'desert',
};
const CODE: Record<string, string> = {
  plains: 'Pln',
  farmland: 'Frm',
  hills: 'Hls',
  swamp: 'Swp',
  woods: 'Wds',
  mountains: 'Mtn',
  desert: 'Dst',
};
const WORD: Record<Direction, string> = {
  n: 'north',
  ne: 'northeast',
  se: 'southeast',
  s: 'south',
  sw: 'southwest',
  nw: 'northwest',
};
const DIRS: Direction[] = ['n', 'ne', 'se', 's', 'sw', 'nw'];

/** Deterministic, varied terrain: no two 19-hex patches alike */
function terrainAt(q: number, r: number): HexTerrainType {
  let h = (q * 374761393 + r * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return TERRAINS[Math.abs(h) % TERRAINS.length];
}
const addressAt = (q: number, r: number) => `addr_${q}_${r}`;

/** The survey a player at world (q, r) sees: `rings` 2 (19 hexes) or 0 */
function survey(q: number, r: number, now: number, rings = 2): SurveyInput {
  const hexes = new Map<string, HexTerrainType>();
  for (let dq = -rings; dq <= rings; dq++) {
    for (let dr = -rings; dr <= rings; dr++) {
      if (Math.abs(dq + dr) > rings) continue;
      hexes.set(`${dq},${dr}`, terrainAt(q + dq, r + dr));
    }
  }
  const art: ParsedHexArt = {
    hexes,
    rivers: [],
    riverEdges: [],
    cliffEdges: [],
    bridgeEdges: [],
    rings,
    landmarks: [],
    rawLines: [],
    source: 'template',
  };
  return { art, description: `You stand at ${q},${r}.`, now };
}

/** The Room.Info the game sends for world hex (q, r) */
function roomInfo(q: number, r: number): GmcpRoomInfo {
  const exits: Record<string, string> = {};
  const adjacent: Record<string, string> = {};
  for (const d of DIRS) {
    const n = applyDirection({ q, r }, d);
    exits[WORD[d]] = addressAt(n.q, n.r);
    adjacent[WORD[d]] = CODE[terrainAt(n.q, n.r)];
  }
  return parseRoomInfo(
    JSON.stringify({
      adjacent_terrain: adjacent,
      exits,
      area: '',
      name: NAME[terrainAt(q, r)],
      num: `own_${q}_${r}_${Math.random()}`,
    })
  )!;
}

const step = (p: { q: number; r: number }, d: Direction) => applyDirection(p, d);
const posStr = (p: HexPos | null) => (p ? `${p.island}:${p.q},${p.r}` : 'none');
const isAt = (p: HexPos | null, island: number, q: number, r: number) =>
  !!p && p.island === island && p.q === q && p.r === r;

/** A localizer mapping the world from (0,0): map coordinates = world */
function explorer() {
  const map = new HexMapStore();
  const loc = new HexLocalizer(map);
  let t = 1_000_000;
  let at = { q: 0, r: 0 };
  loc.onSurvey(survey(0, 0, (t += 1000)));
  return {
    map,
    loc,
    get at() {
      return at;
    },
    get t() {
      return t;
    },
    tick(ms: number) {
      t += ms;
      return t;
    },
    /** Walk one hex; `info` false: no Room.Info this step */
    walk(d: Direction, info = true) {
      loc.trackCommand(d, (t += 100));
      at = step(at, d);
      const res = loc.onSurvey(survey(at.q, at.r, (t += 900)));
      const ri = info ? loc.onRoomInfo(roomInfo(at.q, at.r), (t += 100)) : null;
      return { res, ri };
    },
    /** Stand somewhere else without the map knowing how (a portal) */
    teleport(q: number, r: number) {
      at = { q, r };
    },
  };
}

// 1. Learning and confirming
{
  const w = explorer();
  const first = w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  check(first.kind === 'learned' && first.learned === 6, `learn: six addresses (${show(first)})`);
  check(
    isAt(w.map.cellByAddr(addressAt(0, -1)) as HexPos, 0, 0, -1),
    'learn: the north address is on the north cell'
  );
  const next = w.walk('n').ri!;
  check(next.kind === 'confirmed', `learn: the next hex confirms (${next.kind})`);
  check(w.map.addrCount >= 9, `learn: more addresses learned (${w.map.addrCount})`);
}

// 2. A one-hex view: the game's terrain fills the ring
{
  const map = new HexMapStore();
  const loc = new HexLocalizer(map);
  loc.onSurvey(survey(0, 0, 1000, 0));
  check(map.get(0, 0, -1) === undefined, 'one hex: the ring is unseen');
  loc.onRoomInfo(roomInfo(0, 0), 1100);
  const filled = DIRS.every((d) => {
    const n = step({ q: 0, r: 0 }, d);
    return map.get(0, n.q, n.r)?.terrain === terrainAt(n.q, n.r);
  });
  check(filled, 'one hex: the six neighbors take the game terrain');
}

// 3. Correction: a move no survey showed
{
  const w = explorer();
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  for (const d of ['n', 'se', 's', 'sw', 'nw', 'ne'] as Direction[]) w.walk(d);
  check(w.at.q === 0 && w.at.r === 0, 'correct: the loop is back at (0,0)');
  // Back at (0,0) with addresses all around. A step north the surveys never
  // showed (dark): the map still says (0,0) and the move is still queued
  w.loc.trackCommand('n', w.tick(100));
  w.teleport(0, -1);
  const res = w.loc.onRoomInfo(roomInfo(0, -1), w.tick(500));
  check(res.kind === 'corrected', `correct: moved by address (${res.kind})`);
  check(isAt(w.map.pos, 0, 0, -1), `correct: at the hex the game says (${posStr(w.map.pos)})`);
  check(w.loc.pendingMoves.length === 0, 'correct: the unseen move is spent');
}

// 4. A portal: wait for the message, drop what the player walks on from
{
  const w = explorer();
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  for (const d of ['n', 'n', 'ne', 'se', 's', 's', 's', 'sw', 'nw', 'n']) w.walk(d as Direction);
  const home = w.at;
  for (const d of ['se', 'se', 'se', 'se', 'se', 'se', 'se', 'se']) w.walk(d as Direction, false);
  // Through a portal back near home, onto a hex whose neighbors are known
  w.teleport(home.q, home.r + 1);
  const held = w.loc.onSurvey(survey(w.at.q, w.at.r, w.tick(1000)));
  check(
    held.kind === 'lost' && w.loc.waitingForRoomInfo,
    `portal: the survey waits (${held.kind})`
  );
  // The player walks on before the message: that survey is dropped
  w.loc.trackCommand('s', w.tick(100));
  w.teleport(w.at.q, w.at.r + 1);
  const second = w.loc.onSurvey(survey(w.at.q, w.at.r, w.tick(800)));
  check(
    second.kind === 'lost' && w.loc.waitingForRoomInfo,
    'portal: the next survey waits instead'
  );
  const placed = w.loc.onRoomInfo(roomInfo(w.at.q, w.at.r), w.tick(1500));
  check(
    placed.kind === 'relocalized' && placed.survey?.kind === 'relocalized',
    `portal: placed by address (${placed.kind})`
  );
  check(isAt(w.map.pos, 0, w.at.q, w.at.r), `portal: at the right hex (${posStr(w.map.pos)})`);
  check(!w.loc.lost && !w.loc.waitingForRoomInfo, 'portal: found');
  const islands = w.map.islandSizes().size;
  // Out a gate and straight back in before a message: no guess, no island
  w.teleport(40, 40);
  w.loc.onSurvey(survey(40, 40, w.tick(1000)));
  w.loc.onTownRoom(w.tick(500));
  check(w.loc.lost && !w.loc.waitingForRoomInfo, 'gate: the survey is dropped, position unknown');
  check(w.map.islandSizes().size === islands, 'gate: no new island');
}

// 5. No message for a long wait, or a login: terrain again
{
  const w = explorer();
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  for (const d of ['n', 'n', 'se', 'se', 's', 's']) w.walk(d as Direction, false);
  w.teleport(-20, 7);
  const a = w.loc.onSurvey(survey(-20, 7, w.tick(1000)));
  check(a.kind === 'lost' && w.loc.waitingForRoomInfo, 'lapse: the first survey waits');
  w.teleport(-20, 8);
  const b = w.loc.onSurvey(survey(-20, 8, w.tick(10_000)));
  check(
    b.kind !== 'lost' && !w.loc.waitingForRoomInfo,
    `lapse: ten quiet seconds: by terrain (${b.kind})`
  );

  const v = explorer();
  v.loc.onRoomInfo(roomInfo(0, 0), v.tick(100));
  v.loc.onLogin();
  v.teleport(30, -9);
  const c = v.loc.onSurvey(survey(30, -9, v.tick(1000)));
  check(
    c.kind !== 'lost' && !v.loc.waitingForRoomInfo,
    `login: no message seen yet: by terrain (${c.kind})`
  );
}

// 6. A terrain search's wrong match: provisional addresses move with it
{
  const map = new HexMapStore();
  const loc = new HexLocalizer(map);
  let t = 1_000_000;
  // Known country with addresses around (0,0) (the first survey sets the
  // map's origin there: map coordinates = world coordinates)
  let at = { q: 0, r: 0 };
  loc.onSurvey(survey(at.q, at.r, (t += 1000)));
  loc.onRoomInfo(roomInfo(at.q, at.r), (t += 100));
  for (const d of ['n', 'sw', 's', 's', 'se', 'ne', 'n']) {
    loc.trackCommand(d, (t += 100));
    at = step(at, d as Direction);
    loc.onSurvey(survey(at.q, at.r, (t += 900)));
    loc.onRoomInfo(roomInfo(at.q, at.r), (t += 100));
  }
  // Older country west of it, painted before Room.Info: no addresses
  for (let q = -10; q <= -2; q++) {
    for (let r = -3; r <= 3; r++) map.paint(0, q, r, terrainAt(q, r), t);
  }
  // A look-alike far away: the view from T painted at W, while the true
  // spot has one wrong cell: the terrain search picks the copy
  const T = { q: -6, r: 0 };
  const W = { q: 60, r: 0 };
  for (const [rel, terr] of survey(T.q, T.r, t).art!.hexes) {
    const [dq, dr] = rel.split(',').map(Number);
    map.paint(0, W.q + dq, W.r + dr, terr, t);
  }
  const wrongCell = terrainAt(T.q + 1, T.r - 1) === 'hills' ? 'woods' : 'hills';
  map.paint(0, T.q + 1, T.r - 1, wrongCell, t);
  // One address of T's neighbors was learned long ago on land the game's
  // terrain contradicts: it puts the player nowhere it fits
  const stray = addressAt(T.q - 1, T.r); // T's northwest neighbor
  const strayCell = { q: 30, r: -20 };
  map.setAddr(0, strayCell.q, strayCell.r, stray, t);
  const strayCenter = { q: strayCell.q + 1, r: strayCell.r }; // its southeast
  map.paint(
    0,
    strayCenter.q,
    strayCenter.r,
    terrainAt(T.q, T.r) === 'swamp' ? 'desert' : 'swamp',
    t
  );
  for (const d of DIRS) {
    const n = step(strayCenter, d);
    const real = terrainAt(step(T, d).q, step(T, d).r);
    if (!map.get(0, n.q, n.r)?.addr)
      map.paint(0, n.q, n.r, real === 'swamp' ? 'desert' : 'swamp', t);
  }
  // The player arrives at T (a portal), and the message finds no address
  at = { ...T };
  const s0 = loc.onSurvey(survey(at.q, at.r, (t += 5000)));
  check(s0.kind === 'lost', 'provisional: the survey waits for its message');
  const r0 = loc.onRoomInfo(roomInfo(at.q, at.r), (t += 1500));
  check(
    r0.kind === 'unplaced' && isAt(map.pos, 0, W.q, W.r),
    `provisional: placed by terrain on the look-alike (${r0.kind} ${posStr(map.pos)})`
  );
  const provisionalAddr = addressAt(T.q, T.r - 1); // learned around the wrong spot
  check(
    isAt(map.cellByAddr(provisionalAddr) as HexPos, 0, W.q, W.r - 1),
    'provisional: learned around the guess'
  );
  check(
    isAt(map.cellByAddr(stray) as HexPos, 0, strayCell.q, strayCell.r),
    'provisional: a guess never moves an address learned before'
  );
  // One step on: its addresses overlap the provisional ones, which are no
  // evidence for the guess
  loc.trackCommand('se', (t += 100));
  at = step(at, 'se');
  loc.onSurvey(survey(at.q, at.r, (t += 900)));
  const r1 = loc.onRoomInfo(roomInfo(at.q, at.r), (t += 100));
  check(r1.kind === 'unconfirmed', `provisional: no self-confirmation (${r1.kind})`);
  // East into the known country: the addresses there correct the position
  let fix = r1;
  for (let i = 0; i < 8 && fix.kind !== 'corrected'; i++) {
    loc.trackCommand('se', (t += 100));
    at = step(at, 'se');
    loc.onSurvey(survey(at.q, at.r, (t += 900)));
    fix = loc.onRoomInfo(roomInfo(at.q, at.r), (t += 100));
  }
  check(fix.kind === 'corrected', `provisional: corrected in known country (${fix.kind})`);
  check(isAt(map.pos, 0, at.q, at.r), `provisional: at the true hex (${posStr(map.pos)})`);
  check(
    isAt(map.cellByAddr(provisionalAddr) as HexPos, 0, T.q, T.r - 1),
    `provisional: the early address moved to its true cell (${posStr(map.cellByAddr(provisionalAddr) as HexPos)})`
  );
  loc.trackCommand('n', (t += 100));
  at = step(at, 'n');
  loc.onSurvey(survey(at.q, at.r, (t += 900)));
  const next = loc.onRoomInfo(roomInfo(at.q, at.r), (t += 100));
  check(next.kind === 'confirmed', `provisional: sound again afterwards (${next.kind})`);
}

// 7. Islands: never take another island's address; join on a majority
{
  const w = explorer();
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  w.walk('n');
  // Island 1 holds one neighbor of (0,-2) (a stray piece of the same land)
  const minority = addressAt(1, -3);
  w.map.setAddr(1, 50, 50, minority, w.t);
  const res = w.walk('n').ri!;
  check(res.kind === 'confirmed', `islands: the island-0 majority confirms (${res.kind})`);
  check(w.map.cellByAddr(minority)?.island === 1, 'islands: the other island keeps its address');

  // Walk on without messages into country island 0 knows no address of.
  // Island 2 holds three of the neighbors there at a consistent spot: the
  // islands are one place
  for (const d of ['n', 'n', 'n'] as Direction[]) w.walk(d, false);
  const center = step(w.at, 'n');
  const offset = { q: 100, r: 100 };
  for (const d of ['n', 'ne', 'nw'] as Direction[]) {
    const n = step(center, d);
    w.map.setAddr(2, n.q + offset.q, n.r + offset.r, addressAt(n.q, n.r), w.t);
  }
  w.map.paint(2, center.q + offset.q, center.r + offset.r, terrainAt(center.q, center.r), w.t);
  const joined = w.walk('n').ri!;
  check(joined.kind === 'merged', `islands: joined (${joined.kind})`);
  check(!w.map.islandSizes().has(2), 'islands: the smaller island is gone');
  const ahead = step(center, 'n');
  check(
    isAt(w.map.cellByAddr(addressAt(ahead.q, ahead.r)) as HexPos, 0, ahead.q, ahead.r),
    'islands: its addresses land on the right cells'
  );
  check(
    isAt(w.map.pos, 0, center.q, center.r),
    `islands: the position holds (${posStr(w.map.pos)})`
  );
}

// 8. Repair: addresses learned in the wrong place
{
  const w = explorer();
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  for (const d of ['n', 'se', 's', 's', 'nw', 'n']) w.walk(d as Direction, false);
  // Four addresses of (0,0)'s neighbors sit far off, on land the game's
  // terrain contradicts
  const far = { q: 30, r: 30 };
  for (const d of ['n', 'ne', 'se', 's'] as Direction[]) {
    const n = step({ q: 0, r: 0 }, d);
    w.map.setAddr(0, far.q + (n.q - 0), far.r + (n.r - 0), addressAt(n.q, n.r), w.t);
  }
  for (let dq = -1; dq <= 1; dq++) {
    for (let dr = -1; dr <= 1; dr++) {
      const real = terrainAt(dq, dr);
      w.map.paint(0, far.q + dq, far.r + dr, real === 'swamp' ? 'desert' : 'swamp', w.t);
    }
  }
  const res = w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  check(res.kind === 'repaired', `repair: forgotten and relearned (${res.kind})`);
  check(
    isAt(w.map.cellByAddr(addressAt(0, -1)) as HexPos, 0, 0, -1),
    'repair: the address is on its true cell'
  );
}

// 9. HexMapStore
{
  const map = new HexMapStore();
  map.paint(0, 0, 0, 'plains', 1);
  map.setAddr(0, 0, 0, 'A', 1);
  map.setAddr(0, 1, 0, 'B', 1);
  map.setAddr(0, 2, 0, 'A', 1); // moves A
  check(
    map.cellByAddr('A')?.q === 2 && map.get(0, 0, 0)?.addr === undefined,
    'store: an address moves'
  );
  const data = JSON.parse(JSON.stringify(map.serialize())) as {
    cells: Record<string, { addr?: string }>;
  };
  const back = HexMapStore.deserialize(JSON.parse(JSON.stringify(data)));
  check(back.cellByAddr('B')?.q === 1 && back.addrCount === 2, 'store: addresses survive a save');
  // Two cells claiming one address in a saved file: the first keeps it
  const keys = Object.keys(data.cells);
  for (const k of keys) data.cells[k].addr = 'DUP';
  const dup = HexMapStore.deserialize(data);
  check(dup.addrCount === 1, 'store: one cell per address on load');
  // Island merge: addresses follow, a collision keeps the target's
  const m = new HexMapStore();
  m.paint(0, 0, 0, 'plains', 1);
  m.setAddr(0, 0, 0, 'X', 1);
  m.paint(0, 5, 5, 'hills', 1);
  m.paint(1, 0, 0, 'plains', 1);
  m.setAddr(1, 0, 0, 'Y', 1);
  m.paint(1, 1, 0, 'woods', 1);
  m.setAddr(1, 1, 0, 'Z', 1);
  m.mergeIslands(1, { q: 0, r: 0 }, 0, { q: 0, r: 0 });
  check(
    m.cellByAddr('X')?.island === 0 && m.cellByAddr('X')?.q === 0,
    'merge: the target keeps its own'
  );
  check(m.cellByAddr('Y') === undefined, "merge: the colliding cell's address does not replace it");
  check(
    m.cellByAddr('Z')?.island === 0 && m.cellByAddr('Z')?.q === 1,
    'merge: other addresses move with their cells'
  );
}

if (failed > 0) {
  console.error(`${failed} hex address assertion(s) failed`);
  process.exit(1);
}
console.log(
  'PASS: hex addresses learn, confirm, correct, place waiting surveys, stay provisional on a guess, join islands'
);
