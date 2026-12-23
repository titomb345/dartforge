/**
 * Regression test: the world map when moves and views fall out of step
 * (HexLocalizer, HexMapStore; review of Dec 16 2026).
 *  1. a Room.Info correction spends the queued move: a dark step's (the
 *     position before it was right: `stepped`), or one left over when the
 *     surveys fell a move behind (a failure whose message is not known),
 *     which the next survey would otherwise take again
 *  2. none of the six addresses known and moves still queued: nothing is
 *     learned until the surveys catch up
 *  3. addresses learned a hex off, against a view the terrain singled out:
 *     forgotten, and the right ones learned (no correction onto them), with
 *     moves queued too, unless those lead over the addresses' spot
 *  4. islands are not joined by terrain where their addresses disagree
 *  5. a town exit in country of one terrain is unconfirmed
 *  6. a terrain search's placement that enough surveys fit is kept: a
 *     teleport after it no longer throws its addresses away
 *  7. a login drops the moves still queued
 *  8. a wide view after one-hex views in country of one terrain keeps the
 *     move when nothing there contradicts it
 *  9. a terrain search takes only a match that tells places apart
 * 10. a join by terrain needs agreeing hexes that say more than chance
 * 11. a one-hex view with no move queued that the hex underfoot
 *     contradicts is not walked on
 * 12. a terrain search must match more than chance would
 * 13. a one-hex view no known address can place starts a fresh island,
 *     joined to the rest by its addresses
 * 14. "back" right after Room.Info placed a survey retraces its move
 * 15. Room.Info moving the player to another island spends the queued move
 */
import { HexLocalizer, type SurveyInput } from '../../src/lib/hexLocalizer';
import { HexMapStore, type HexPos } from '../../src/lib/hexMap';
import { applyDirection, type Direction } from '../../src/lib/hexUtils';
import type { HexTerrainType } from '../../src/lib/hexTerrainPatterns';
import type { ParsedHexArt } from '../../src/lib/hexArtParser';
import { parseRoomInfo, type GmcpRoomInfo } from '../../src/lib/gmcpRoom';
import { TownMapStore } from '../../src/lib/townMap';
import { TownLocalizer } from '../../src/lib/townLocalizer';
import { parseTownExits } from '../../src/lib/townParser';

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

/** A Room.Info with world (q, r)'s terrain and its own `addr(dir)` addresses */
function customInfo(q: number, r: number, addr: (d: Direction) => string): GmcpRoomInfo {
  const exits: Record<string, string> = {};
  const adjacent: Record<string, string> = {};
  for (const d of DIRS) {
    const n = applyDirection({ q, r }, d);
    exits[WORD[d]] = addr(d);
    adjacent[WORD[d]] = CODE[terrainAt(n.q, n.r)];
  }
  return parseRoomInfo(
    JSON.stringify({ adjacent_terrain: adjacent, exits, area: '', name: NAME[terrainAt(q, r)] })
  )!;
}

/**
 * A localizer that has mapped world hexes along `route` from (0,0), with
 * surveys only (no addresses): map coordinates = world. `rings` is the view.
 */
function mapped(route: Direction[], rings = 2) {
  const map = new HexMapStore();
  const loc = new HexLocalizer(map);
  let t = 1_000_000;
  let at = { q: 0, r: 0 };
  loc.onSurvey(survey(0, 0, (t += 1000), rings));
  const self = {
    map,
    loc,
    get at() {
      return at;
    },
    tick(ms = 1000) {
      return (t += ms);
    },
    move(d: Direction, view = rings) {
      loc.trackCommand(d, (t += 100));
      at = step(at, d);
      return loc.onSurvey(survey(at.q, at.r, (t += 900), view));
    },
    /** Stand somewhere else without the map knowing how */
    teleport(q: number, r: number) {
      at = { q, r };
    },
    look(input?: Partial<SurveyInput>, view = rings) {
      return loc.onSurvey({ ...survey(at.q, at.r, (t += 1000), view), ...input });
    },
  };
  for (const d of route) self.move(d);
  return self;
}
/** A walk that paints the country within a few hexes of (0,0) and ends there */
const AROUND: Direction[] = [
  ...['n', 'n', 'n', 'se', 'se', 'se', 's', 's', 's', 'sw', 'sw', 'sw'],
  ...['nw', 'nw', 'nw', 'n', 'n', 'n', 'ne', 'ne', 'ne', 's', 's', 's'],
] as Direction[];

// 1. Corrections spend the queued move
{
  // A dark step: the move is spent, the position before it was right
  const w = mapped(AROUND);
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  w.loc.trackCommand('n', w.tick(100));
  w.teleport(0, -1);
  const dark = w.loc.onRoomInfo(roomInfo(0, -1), w.tick(1500));
  check(
    dark.kind === 'corrected' && dark.stepped === true && w.loc.pendingMoves.length === 0,
    `correction: a dark step is spent (${show(dark)})`
  );

  // A move that failed unseen, then a one-hex view after the next one: the
  // survey took the dead move, the queue is a move behind
  const o = mapped(AROUND, 0);
  o.loc.onRoomInfo(roomInfo(0, 0), o.tick(100));
  o.loc.trackCommand('ne', o.tick(100)); // fails, message not known
  o.loc.trackCommand('se', o.tick(100));
  o.teleport(1, 0);
  o.loc.onSurvey(survey(1, 0, o.tick(900), 0));
  check(o.loc.pendingMoves.length === 1, 'correction: the survey took the dead move');
  const fix = o.loc.onRoomInfo(roomInfo(1, 0), o.tick(1500));
  check(
    fix.kind === 'corrected' && !fix.stepped && isAt(o.map.pos, 0, 1, 0),
    `correction: the position is put right (${show(fix)})`
  );
  check(o.loc.pendingMoves.length === 0, 'correction: the move left over is spent');
  o.loc.onSurvey(survey(1, 0, o.tick(1000), 0));
  check(isAt(o.map.pos, 0, 1, 0), `correction: a look stays put (${posStr(o.map.pos)})`);
}

// 2. No learning while moves are queued
{
  const w = mapped(AROUND);
  w.loc.trackCommand('n', w.tick(100));
  const ri = w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  check(ri.kind === 'deferred' && ri.learned === 0, `deferred: nothing learned (${show(ri)})`);
  check(w.map.addrCount === 0, 'deferred: no address on the map');
  w.teleport(0, -1);
  w.look();
  const next = w.loc.onRoomInfo(roomInfo(0, -1), w.tick(100));
  check(
    next.kind === 'learned' && next.learned === 6,
    `deferred: learned once caught up (${next.kind})`
  );
}

// 3. Addresses a hex off, against a view the terrain singled out
{
  const w = mapped(AROUND);
  w.look(); // in place: the view fits here and at no neighbour
  const t = w.tick();
  for (const d of DIRS) {
    const n = step({ q: 0, r: 0 }, d);
    w.map.setAddr(0, n.q + 1, n.r, addressAt(n.q, n.r), t); // learned one hex east
  }
  // The message's own terrain says nothing either way (the six neighbours
  // look alike at both spots): only the wider view can tell them apart
  const exits: Record<string, string> = {};
  for (const d of DIRS)
    exits[WORD[d]] = addressAt(step({ q: 0, r: 0 }, d).q, step({ q: 0, r: 0 }, d).r);
  const blind = parseRoomInfo(
    JSON.stringify({ adjacent_terrain: {}, exits, area: '', name: 'somewhere' })
  )!;
  const ri = w.loc.onRoomInfo(blind, w.tick(100));
  check(ri.kind === 'repaired' && isAt(w.map.pos, 0, 0, 0), `repair: stays put (${show(ri)})`);
  check(
    isAt(w.map.cellByAddr(addressAt(0, -1)) as HexPos, 0, 0, -1),
    'repair: the address is on its right cell'
  );
}
// The same while walking fast (the next move already sent), as in the Dec 17
// and 20 logs: the player was pulled a hex off, and lost on the next view
for (const [queued, kind] of [
  ['n', 'repaired'],
  ['se', 'corrected'], // leads onto the addresses' spot: a dark step
] as [Direction, string][]) {
  const w = mapped(AROUND);
  w.look();
  const t = w.tick();
  const spot = step({ q: 0, r: 0 }, 'se');
  for (const d of DIRS) {
    const n = step({ q: 0, r: 0 }, d);
    w.map.setAddr(0, n.q + spot.q, n.r + spot.r, addressAt(n.q, n.r), t);
  }
  const exits: Record<string, string> = {};
  for (const d of DIRS) {
    const n = step({ q: 0, r: 0 }, d);
    exits[WORD[d]] = addressAt(n.q, n.r);
  }
  const blind = parseRoomInfo(
    JSON.stringify({ adjacent_terrain: {}, exits, area: '', name: 'farmland' })
  )!;
  // (The message's terrain must not contradict the hex underfoot)
  blind.terrain = terrainAt(0, 0);
  w.loc.trackCommand(queued, w.tick(100));
  const ri = w.loc.onRoomInfo(blind, w.tick(100));
  check(ri.kind === kind, `repair: with ${queued} queued: ${kind} (${show(ri)})`);
  if (kind === 'repaired') {
    check(isAt(w.map.pos, 0, 0, 0), 'repair: stays put with a move queued');
    check(w.move(queued).kind === 'expected', 'repair: the queued move is still taken');
  }
}

// 4. Joins by terrain respect addresses
{
  const m2 = new HexMapStore();
  m2.paint(0, 0, 0, 'plains', 1);
  m2.setAddr(0, 1, 0, 'x', 1);
  m2.paint(2, 0, 0, 'plains', 1);
  m2.setAddr(2, 1, 0, 'y', 1);
  check(
    !m2.addressesAgree(2, { q: 0, r: 0 }, 0, { q: 0, r: 0 }),
    'join: two addresses on one cell disagree'
  );
  check(
    m2.addressesAgree(2, { q: 0, r: 0 }, 0, { q: 5, r: 5 }),
    'join: addresses on different cells agree'
  );
  const m3 = new HexMapStore();
  m3.paint(0, 0, 0, 'plains', 1);
  m3.setAddr(0, 4, 4, 's', 1);
  m3.paint(2, 0, 0, 'plains', 1);
  m3.setAddr(2, 1, 1, 't', 1);
  check(m3.addressesAgree(2, { q: 0, r: 0 }, 0, { q: 0, r: 0 }), 'join: nothing in common agrees');
}

// 4b. Joins by terrain, through a survey
{
  // Island 0 is the world around (0,0); island 1 is the world around (3,0)
  // in a frame 10 hexes off; the player stands on island 1 at world (3,0).
  // A look there fits island 0 at (3,0) and nowhere else: the two join.
  const setup = (terrain: (q: number, r: number) => HexTerrainType, near: number) => {
    const map = new HexMapStore();
    const loc = new HexLocalizer(map);
    for (let q = -6; q <= 6; q++) {
      for (let r = -6; r <= 6; r++) {
        if (Math.abs(q + r) > 6) continue;
        const far = Math.max(Math.abs(q - 3), Math.abs(r), Math.abs(q - 3 + r));
        if (far <= near) map.paint(0, q, r, terrain(q, r), 1);
      }
    }
    for (let q = 0; q <= 6; q++) {
      for (let r = -3; r <= 3; r++) {
        if (Math.max(Math.abs(q - 3), Math.abs(r), Math.abs(q - 3 + r)) > 3) continue;
        map.paint(1, q - 10, r - 10, terrain(q, r), 1);
      }
    }
    map.pos = { island: 1, q: -7, r: -10 };
    const look = (input: SurveyInput) => loc.onSurvey(input);
    return { map, loc, look };
  };
  const view = (terrain: (q: number, r: number) => HexTerrainType): SurveyInput => {
    const hexes = new Map<string, HexTerrainType>();
    for (let dq = -2; dq <= 2; dq++) {
      for (let dr = -2; dr <= 2; dr++) {
        if (Math.abs(dq + dr) <= 2) hexes.set(`${dq},${dr}`, terrain(3 + dq, dr));
      }
    }
    const art: ParsedHexArt = {
      hexes,
      rivers: [],
      riverEdges: [],
      cliffEdges: [],
      bridgeEdges: [],
      rings: 2,
      landmarks: [],
      rawLines: [],
      source: 'template',
    };
    return { art, description: 'here', now: 5000 };
  };

  const ok = setup(terrainAt, 6);
  const joined = ok.look(view(terrainAt));
  check(
    !!joined.merged && ok.map.islandSizes().size === 1,
    `probe: a full match joins (${joined.kind})`
  );

  // The same, with island 1 holding an address where island 0 holds another
  const clash = setup(terrainAt, 6);
  clash.map.setAddr(0, 3, -1, 'addr_north', 1);
  clash.map.setAddr(1, -7, -11, 'addr_elsewhere', 1);
  const refused = clash.look(view(terrainAt));
  check(
    !refused.merged && clash.map.islandSizes().size === 2,
    'probe: addresses that disagree refuse it'
  );

  // The view matches exactly, but the rest of island 1 says otherwise
  const skewed = setup(terrainAt, 6);
  for (let q = 0; q <= 6; q++) {
    for (let r = -3; r <= 3; r++) {
      if (Math.max(Math.abs(q - 3), Math.abs(r), Math.abs(q - 3 + r)) !== 3) continue;
      skewed.map.paint(1, q - 10, r - 10, terrainAt(q, r) === 'desert' ? 'plains' : 'desert', 1);
    }
  }
  const skewRes = skewed.look(view(terrainAt));
  check(
    !skewRes.merged && skewed.map.islandSizes().size === 2,
    'probe: pieces that disagree beyond the view stay apart'
  );

  // Two terrains, and island 0 knows only a few hexes of the view
  const two = (q: number, r: number): HexTerrainType =>
    ['hills', 'woods', 'swamp'].includes(terrainAt(q, r)) ? 'hills' : 'plains';
  const full = setup(two, 6);
  check(!!full.look(view(two)).merged, 'probe: (control) two terrains, many hexes: joins');
  const thin = setup(two, 1);
  const thinRes = thin.look(view(two));
  check(
    !thinRes.merged && thin.map.islandSizes().size === 2,
    'probe: two terrains, few hexes: no join'
  );
}

// 5. A town exit in country of one terrain is unconfirmed
{
  const map = new HexMapStore();
  const loc = new HexLocalizer(map);
  const plains = (): ParsedHexArt => {
    const hexes = new Map<string, HexTerrainType>();
    for (let dq = -2; dq <= 2; dq++) {
      for (let dr = -2; dr <= 2; dr++)
        if (Math.abs(dq + dr) <= 2) hexes.set(`${dq},${dr}`, 'plains');
    }
    return {
      hexes,
      rivers: [],
      riverEdges: [],
      cliffEdges: [],
      bridgeEdges: [],
      rings: 2,
      landmarks: [],
      rawLines: [],
      source: 'template',
    };
  };
  loc.onSurvey({ art: plains(), description: '', now: 1000 });
  loc.onTownRoom(2000);
  loc.onSurvey({
    art: plains(),
    description: '',
    now: 3000,
    exitHexes: [{ island: 0, q: 1, r: 0 }],
  });
  const adj: Record<string, string> = {};
  const exits: Record<string, string> = {};
  for (const d of DIRS) {
    adj[WORD[d]] = 'Pln';
    exits[WORD[d]] = `p_${d}`;
  }
  const ri = loc.onRoomInfo(
    parseRoomInfo(JSON.stringify({ adjacent_terrain: adj, exits, area: '', name: 'vast plains' }))!,
    3100
  );
  check(ri.kind === 'unconfirmed', `exit: one terrain is a guess (${ri.kind})`);
}

// 6. A guess enough surveys fit is kept
{
  const w = mapped([...AROUND, 'n', 'n', 'n', 'n', 'n', 'n', 'n', 'n']);
  w.loc.reset();
  w.teleport(0, -2);
  check(w.look().kind === 'relocalized', 'guess: placed by a terrain search');
  w.loc.onRoomInfo(roomInfo(0, -2), w.tick(100));
  for (let i = 0; i < 4; i++) w.move('n');
  w.teleport(9, 9);
  w.look();
  check(
    isAt(w.map.cellByAddr(addressAt(0, -3)) as HexPos, 0, 0, -3),
    'guess: four fitting surveys keep what it learned past a teleport'
  );
}

// 7. A login drops queued moves
{
  const w = mapped(AROUND);
  w.loc.trackCommand('n', w.tick(100));
  w.loc.onLogin(true);
  check(w.loc.pendingMoves.length === 0, 'login: the queue is empty');
}

// 8. Plains after one-hex views: the chain's hex wins when nothing there
//    contradicts the view, however little is painted there
{
  const plainsView = (rings: number, now: number): SurveyInput => {
    const hexes = new Map<string, HexTerrainType>();
    for (let dq = -rings; dq <= rings; dq++) {
      for (let dr = -rings; dr <= rings; dr++)
        if (Math.abs(dq + dr) <= rings) hexes.set(`${dq},${dr}`, 'plains');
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
    return { art, description: '', now };
  };
  /** Four steps north in one-hex views, then a fifth with a wide view */
  const walk = (prepare?: (map: HexMapStore) => void) => {
    const map = new HexMapStore();
    const loc = new HexLocalizer(map);
    let t = 1000;
    loc.onSurvey(plainsView(2, t));
    for (let i = 0; i < 4; i++) {
      loc.trackCommand('n', (t += 100));
      loc.onSurvey(plainsView(0, (t += 900)));
    }
    prepare?.(map);
    loc.trackCommand('n', (t += 100));
    return { map, loc, res: loc.onSurvey(plainsView(2, (t += 900))) };
  };
  const w = walk();
  check(
    w.res.kind === 'ambiguous' && isAt(w.map.pos, 0, 0, -5) && w.loc.pendingMoves.length === 0,
    `chain: the wide view takes the move (${w.res.kind} ${posStr(w.map.pos)})`
  );
  // Control: a hex painted two ahead (only the chain's view reaches it)
  // that the view contradicts
  const c = walk((map) => map.paint(0, 0, -7, 'hills', 1));
  check(
    isAt(c.map.pos, 0, 0, -4),
    `chain: (control) contradicted ahead, it stays (${posStr(c.map.pos)})`
  );
}

// 9. A terrain search takes only a match that tells places apart: the
//    view's west half lies on painted ground at (0,0), its east half (hills)
//    on ground never painted, and woods around make (0,0) the one fit
{
  const inView = (dq: number, dr: number) =>
    Math.abs(dq) <= 2 && Math.abs(dr) <= 2 && Math.abs(dq + dr) <= 2;
  const search = (west: (dq: number, dr: number) => HexTerrainType, unpainted: string[] = []) => {
    const map = new HexMapStore();
    for (let dq = -4; dq <= 0; dq++) {
      for (let dr = -4; dr <= 4; dr++) {
        if (Math.abs(dq + dr) > 4 || unpainted.includes(`${dq},${dr}`)) continue;
        map.paint(0, dq, dr, inView(dq, dr) ? west(dq, dr) : 'woods', 1);
      }
    }
    const hexes = new Map<string, HexTerrainType>();
    for (let dq = -2; dq <= 2; dq++) {
      for (let dr = -2; dr <= 2; dr++)
        if (inView(dq, dr)) hexes.set(`${dq},${dr}`, dq <= 0 ? west(dq, dr) : 'hills');
    }
    const art: ParsedHexArt = {
      hexes,
      rivers: [],
      riverEdges: [],
      cliffEdges: [],
      bridgeEdges: [],
      rings: 2,
      landmarks: [],
      rawLines: [],
      source: 'template',
    };
    const res = new HexLocalizer(map).onSurvey({ art, description: '', now: 5000 });
    return `${res.kind} ${posStr(map.pos)}`;
  };
  const three = (dq: number, dr: number): HexTerrainType =>
    dr < 0 ? 'desert' : dq === 0 ? 'swamp' : 'plains';
  const two = (_dq: number, dr: number): HexTerrainType => (dr < 0 ? 'desert' : 'plains');
  check(
    search(three) === 'relocalized 0:0,0',
    `search: (control) three terrains under the view place it (${search(three)})`
  );
  check(
    search(() => 'plains').startsWith('new-island'),
    `search: twelve hexes of one terrain place nothing (${search(() => 'plains')})`
  );
  check(
    search(two) === 'relocalized 0:0,0',
    `search: (control) twelve hexes of two terrains place it (${search(two)})`
  );
  const few = search(two, ['-2,1', '-2,2']);
  check(few.startsWith('new-island'), `search: ten hexes of two terrains place nothing (${few})`);
}

// 10. A join by terrain needs agreeing hexes that say more than chance:
//     plains with a few hills, island 1 a piece around world (0,0) in a
//     frame 10 hexes off, the player on it at (0,0) with a view that fits
//     island 0 at (0,0) alone (two hills in view, one under the player)
{
  const HILLS = ['0,0', '1,0', '3,-2', '-4,2', '5,1', '-2,-4'];
  const sparse = (q: number, r: number): HexTerrainType =>
    HILLS.includes(`${q},${r}`) ? 'hills' : 'plains';
  const near = (q: number, r: number, n: number) =>
    Math.abs(q) <= n && Math.abs(r) <= n && Math.abs(q + r) <= n;
  const probe = (pieceRadius: number) => {
    const map = new HexMapStore();
    for (let q = -7; q <= 7; q++) {
      for (let r = -7; r <= 7; r++) {
        if (near(q, r, 7)) map.paint(0, q, r, sparse(q, r), 1);
        if (near(q, r, pieceRadius)) map.paint(1, q - 10, r - 10, sparse(q, r), 1);
      }
    }
    map.pos = { island: 1, q: -10, r: -10 };
    const hexes = new Map<string, HexTerrainType>();
    for (let dq = -2; dq <= 2; dq++) {
      for (let dr = -2; dr <= 2; dr++)
        if (near(dq, dr, 2)) hexes.set(`${dq},${dr}`, sparse(dq, dr));
    }
    const art: ParsedHexArt = {
      hexes,
      rivers: [],
      riverEdges: [],
      cliffEdges: [],
      bridgeEdges: [],
      rings: 2,
      landmarks: [],
      rawLines: [],
      source: 'template',
    };
    const res = new HexLocalizer(map).onSurvey({ art, description: '', now: 5000 });
    return `${res.merged ? 'joined' : 'apart'} ${posStr(map.pos)}`;
  };
  check(
    probe(4) === 'joined 0:0,0',
    `join bits: (control) a piece wider than the view joins (${probe(4)})`
  );
  check(
    probe(2).startsWith('apart'),
    `join bits: a piece no wider than the view, mostly plains, stays apart (${probe(2)})`
  );
}

// 11. A one-hex view, no move queued, that the hex underfoot contradicts:
//     moved without a command (a portal), and one hex cannot say where to
{
  const route: Direction[] = ['n', 'n', 'ne', 'ne'];
  const landing = (from: { q: number; r: number }, same: boolean) => {
    for (let q = 20; ; q++) if ((terrainAt(q, 5) === terrainAt(from.q, from.r)) === same) return q;
  };
  const w = mapped(route, 0);
  const here = { ...w.at };
  w.teleport(landing(here, false), 5);
  const res = w.look(undefined, 0);
  check(
    res.kind === 'lost' && w.loc.lost,
    `unasked: a portal seen in one hex is not walked on (${res.kind} ${posStr(w.map.pos)})`
  );
  check(
    w.map.get(0, here.q, here.r)?.terrain === terrainAt(here.q, here.r),
    'unasked: the hex left behind keeps its terrain'
  );
  // Controls: landing on the same terrain says nothing; a queued move is
  // still taken, onto a hex not painted or one painted otherwise (a move
  // that died unseen is not this rule's to judge)
  const c = mapped(route, 0);
  c.teleport(landing(c.at, true), 5);
  const same = c.look(undefined, 0);
  check(same.kind === 'frontier', `unasked: (control) same terrain, kept (${same.kind})`);
  const m = mapped(route, 0);
  const step1 = m.move('ne', 0);
  check(
    step1.kind === 'frontier' && isAt(m.map.pos, 0, m.at.q, m.at.r),
    `unasked: (control) a queued move is taken (${step1.kind})`
  );
  const p = mapped(route, 0);
  const ahead = step(p.at, 'ne');
  p.map.paint(0, ahead.q, ahead.r, terrainAt(ahead.q, ahead.r) === 'hills' ? 'woods' : 'hills', 1);
  const step2 = p.move('ne', 0);
  check(
    step2.kind === 'frontier' && isAt(p.map.pos, 0, p.at.q, p.at.r),
    `unasked: (control) a queued move onto a hex painted otherwise is taken (${step2.kind})`
  );
}

// 12. A terrain search must match more than chance would: two terrains in
//     even shares over 331 hexes, a view that fits one spot alone
{
  const even = (q: number, r: number): HexTerrainType =>
    (Math.imul((q * 73856093) ^ (r * 19349663), 2654435761) >>> 16) & 1 ? 'plains' : 'desert';
  const near = (q: number, r: number, n: number) =>
    Math.abs(q) <= n && Math.abs(r) <= n && Math.abs(q + r) <= n;
  const search = (shown: number) => {
    const map = new HexMapStore();
    for (let q = -10; q <= 10; q++) {
      for (let r = -10; r <= 10; r++) if (near(q, r, 10)) map.paint(0, q, r, even(q, r), 1);
    }
    const hexes = new Map<string, HexTerrainType>();
    for (let dq = -2; dq <= 2; dq++) {
      for (let dr = -2; dr <= 2; dr++) {
        if (near(dq, dr, 2) && hexes.size < shown) hexes.set(`${dq},${dr}`, even(3 + dq, -2 + dr));
      }
    }
    const art: ParsedHexArt = {
      hexes,
      rivers: [],
      riverEdges: [],
      cliffEdges: [],
      bridgeEdges: [],
      rings: 2,
      landmarks: [],
      rawLines: [],
      source: 'template',
    };
    const res = new HexLocalizer(map).onSurvey({ art, description: '', now: 5000 });
    return `${res.kind} ${posStr(map.pos)}`;
  };
  const all = search(19);
  check(all === 'relocalized 0:3,-2', `search bits: (control) nineteen hexes place it (${all})`);
  const twelve = search(12);
  check(
    twelve.startsWith('new-island'),
    `search bits: twelve hexes of two even terrains place nothing (${twelve})`
  );
  // 16 bits: log2(331) + 6 would take it, a coin toss in the fuzz
  const sixteen = search(16);
  check(
    sixteen.startsWith('new-island'),
    `search bits: sixteen hexes, under 8 bits to spare, place nothing (${sixteen})`
  );
}

// 13. A one-hex view no known address can place (a portal into country the
//     map has no addresses for): a fresh island, joined to the rest by the
//     addresses learned on it once the player walks back to known ground
{
  const dist = (a: { q: number; r: number }, b: { q: number; r: number }) =>
    (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
  const w = mapped([], 0);
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  for (const d of ['n', 'n', 'n'] as Direction[]) {
    w.move(d, 0);
    w.loc.onRoomInfo(roomInfo(w.at.q, w.at.r), w.tick(100));
  }
  // Five hexes east of the start, on a terrain the hex underfoot contradicts
  let q = 5;
  while (terrainAt(q, -2) === terrainAt(w.at.q, w.at.r)) q++;
  w.teleport(q, -2);
  w.look(undefined, 0);
  const placed = w.loc.onRoomInfo(roomInfo(w.at.q, w.at.r), w.tick(100));
  const island = w.map.pos?.island ?? 0;
  check(
    !w.loc.lost && island !== 0 && placed.survey?.kind === 'new-island',
    `fresh island: a one-hex view no address places starts one (${placed.kind} ${placed.survey?.kind} ${posStr(w.map.pos)})`
  );
  // Walk back west towards the mapped column, a Room.Info at every hex
  const home = { q: 0, r: -2 };
  const seen: { q: number; r: number }[] = [];
  let back = false;
  for (let i = 0; i < 10 && !back; i++) {
    const d = DIRS.reduce((best, x) =>
      dist(step(w.at, x), home) < dist(step(w.at, best), home) ? x : best
    );
    w.move(d, 0);
    seen.push({ ...w.at });
    w.loc.onRoomInfo(roomInfo(w.at.q, w.at.r), w.tick(100));
    back = isAt(w.map.pos, 0, w.at.q, w.at.r);
  }
  check(back, `fresh island: back on the main map where the player stands (${posStr(w.map.pos)})`);
  check(
    seen.every((h) => w.map.get(0, h.q, h.r)?.terrain === terrainAt(h.q, h.r)),
    'fresh island: the hexes walked on it now lie on the main map, where they are'
  );

  // Control: a message naming an address the map holds, though it does not
  // fit there, waits: a fresh island would take the address off the map
  const c = mapped([], 0);
  c.loc.onRoomInfo(roomInfo(0, 0), c.tick(100));
  c.teleport(q, -2);
  c.look(undefined, 0);
  const odd = roomInfo(c.at.q, c.at.r);
  odd.neighbors.n = addressAt(0, -1);
  const held = c.loc.onRoomInfo(odd, c.tick(100));
  check(
    held.survey?.kind === 'lost' && c.loc.lost && c.map.cellByAddr(addressAt(0, -1))?.island === 0,
    `fresh island: (control) a known address that does not fit waits (${held.kind} ${held.survey?.kind})`
  );

  // A fresh island from a survey that answered a move: "back" retraces it
  const m = mapped([], 0);
  m.loc.onRoomInfo(roomInfo(0, 0), m.tick(100));
  m.teleport(q, -2);
  m.look(undefined, 0);
  m.move('n', 0);
  const fresh = m.loc.onRoomInfo(roomInfo(m.at.q, m.at.r), m.tick(100));
  check(
    fresh.survey?.kind === 'new-island' && m.loc.trackCommand('back', m.tick(100)),
    `fresh island: "back" from its first hex is tracked (${fresh.survey?.kind})`
  );
}

// 14. A survey Room.Info placed: "back" right after retraces the move the
//     survey answered (the map knows it; untracked, a one-hex view fell a
//     hex behind for good)
{
  const w = mapped([], 0);
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  for (const d of ['n', 'n', 'ne', 'se', 's', 's', 'sw'] as Direction[]) {
    w.move(d, 0);
    w.loc.onRoomInfo(roomInfo(w.at.q, w.at.r), w.tick(100));
  }
  // Moved unseen to a hex the map knows otherwise: the position is dropped
  let to = { q: 0, r: -1 };
  for (const d of DIRS) {
    const c = step({ q: 0, r: -1 }, d);
    if (terrainAt(c.q, c.r) !== terrainAt(w.at.q, w.at.r) && w.map.get(0, c.q, c.r)) to = c;
  }
  w.teleport(to.q, to.r);
  w.look(undefined, 0);
  const dropped = w.loc.lost;
  const d: Direction = 'n';
  w.move(d, 0); // held: lost, it waits for the message
  const placed = w.loc.onRoomInfo(roomInfo(w.at.q, w.at.r), w.tick(100));
  check(
    dropped && placed.kind === 'relocalized' && isAt(w.map.pos, 0, w.at.q, w.at.r),
    `back after: (setup) dropped, then placed by address (${placed.kind} ${posStr(w.map.pos)})`
  );
  check(w.loc.trackCommand('back', w.tick(100)), 'back after: "back" is tracked');
  w.teleport(step(w.at, 's').q, step(w.at, 's').r);
  w.look(undefined, 0);
  check(
    isAt(w.map.pos, 0, w.at.q, w.at.r),
    `back after: it retraces the move the survey answered (${posStr(w.map.pos)}, player ${w.at.q},${w.at.r})`
  );
}

// 15. Room.Info moving the player to another island, joining nothing,
//     spends the queued move as a move on one island does (kept, the next
//     survey took it again, a hex off)
{
  const w = mapped([], 0);
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  // A second island somewhere else, its own addresses learned there
  const far = { q: 30, r: 0 };
  w.teleport(far.q, far.r);
  w.look(undefined, 0);
  w.loc.onRoomInfo(roomInfo(far.q, far.r), w.tick(100));
  const second = w.map.pos?.island ?? 0;
  check(second !== 0, `other island: (setup) a second island (${posStr(w.map.pos)})`);
  // Back on island 0 by address: a message from home's hex
  w.teleport(0, 0);
  w.loc.trackCommand('n', w.tick(100)); // sent, its survey not shown yet
  const moved = w.loc.onRoomInfo(roomInfo(0, 0), w.tick(1500));
  check(
    moved.kind === 'corrected' && isAt(w.map.pos, 0, 0, 0) && w.loc.pendingMoves.length === 0,
    `other island: the queued move is spent (${moved.kind} ${posStr(w.map.pos)} queue ${w.loc.pendingMoves.length})`
  );
}

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log(
  'PASS: corrections spend the queued move, learning waits for the surveys, views repair stray addresses, joins respect addresses, guesses end'
);
