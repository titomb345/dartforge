/**
 * Regression test: the world map's steps and placements added in Dec 2026
 * (HexLocalizer), and the town anchors they read and keep (TownLocalizer,
 * TownMapStore).
 *  1. "back" retraces the last move: queued, made, re-aimed when a move
 *     before it fails, untracked when no move is known (a town, a fresh
 *     login), kept over a reconnect to the character still in the game
 *     and saved with the position (an app restart before the reconnect)
 *  2. leaving a town: the first survey goes to the hex the room's anchors
 *     name when the view fits there (a few wrong hexes allowed in a wide
 *     view), not to the hex the town was entered from; a misfit, a tie or
 *     an island merged away falls back to the old behaviour
 *  3. a terrain search's guess a survey contradicts: the addresses it
 *     learned are forgotten (a reconnect keeps them)
 *  4. none of the game's six addresses known, yet the cells around the
 *     position known by others: nothing is learned, and with two the
 *     position is dropped
 *  5. islands join only where the game's terrain fits the position (an
 *     unseen step joins one hex on, an unsure one not at all)
 *  6. a stay in town is no lapse in Room.Info
 *  7. a held survey placed by address is painted only where its view fits
 *  8. town anchors: the exit's hexes, moved by a correction, and moved
 *     with an island that joins another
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

// 1. "back"
{
  const w = mapped(AROUND);
  w.move('n');
  check(w.loc.trackCommand('back', w.tick(100)), 'back: tracked after a move');
  check(
    w.loc.pendingMoves[0]?.dir === 's',
    `back: queued as the opposite (${show(w.loc.pendingMoves)})`
  );
  w.teleport(w.at.q, w.at.r + 1);
  const res = w.look();
  check(
    res.kind === 'expected' && res.moved === 's',
    `back: the survey takes it (${res.kind} ${res.moved})`
  );
  check(isAt(w.map.pos, 0, 0, 0), `back: back where it started (${posStr(w.map.pos)})`);

  // Queued behind a move that fails: re-aimed from the move before
  w.move('se');
  w.loc.trackCommand('n', w.tick(100));
  w.loc.trackCommand('back', w.tick(100));
  check(w.loc.pendingMoves[1]?.dir === 's', 'back: aimed behind the queued move');
  w.loc.onMoveFailed(true);
  check(
    w.loc.pendingMoves.length === 1 && w.loc.pendingMoves[0].dir === 'nw',
    `back: re-aimed when the move before it failed (${show(w.loc.pendingMoves)})`
  );
  w.teleport(w.at.q - 1, w.at.r);
  const back2 = w.look();
  check(back2.moved === 'nw' && isAt(w.map.pos, 0, 0, 0), `back: lands (${posStr(w.map.pos)})`);

  // One-hex view: the step is taken, not left behind
  const o = mapped(AROUND, 0);
  o.move('n', 0);
  o.loc.trackCommand('back', o.tick(100));
  o.teleport(0, 0);
  o.look({}, 0);
  check(isAt(o.map.pos, 0, 0, 0), `back: one-hex view follows it (${posStr(o.map.pos)})`);

  // No move known: a town (back walks into it), a login, a fresh map
  const b = mapped(AROUND);
  b.move('n');
  b.loc.onTownRoom(b.tick());
  b.loc.onSurvey(survey(0, -1, b.tick()));
  check(!b.loc.trackCommand('back', b.tick(100)), 'back: untracked right out of a town');
  b.move('n');
  b.loc.onLogin();
  check(!b.loc.trackCommand('back', b.tick(100)), 'back: untracked after a login');
  b.move('s');
  check(b.loc.trackCommand('lead back', b.tick(100)), 'back: "lead back" is tracked too');

  // A reconnect to the character still in the game: back still knows
  const r = mapped(AROUND);
  r.move('s');
  r.loc.onLogin(true);
  check(r.loc.trackCommand('back', r.tick(100)), 'back: tracked after a reconnect');
  check(r.loc.pendingMoves[0]?.dir === 'n', 'back: the step before the reconnect, retraced');

  // An app restart in between: the step is saved with the position
  const a = mapped(AROUND);
  a.move('se');
  const saved = HexMapStore.deserialize(JSON.parse(JSON.stringify(a.map.serialize())));
  const fresh = new HexLocalizer(saved);
  fresh.reset();
  fresh.onLogin(true);
  check(
    fresh.trackCommand('back', a.tick(100)),
    'back: tracked after an app restart and a reconnect'
  );
  check(fresh.pendingMoves[0]?.dir === 'nw', 'back: the saved step, retraced');
  const again = new HexLocalizer(
    HexMapStore.deserialize(JSON.parse(JSON.stringify(a.map.serialize())))
  );
  again.onLogin(false);
  check(!again.trackCommand('back', a.tick(100)), 'back: a fresh login after a restart forgets it');
  const bad = a.map.serialize() as unknown as Record<string, unknown>;
  check(
    HexMapStore.deserialize({ ...bad, lastStep: 'up' }).lastStep === null &&
      HexMapStore.deserialize({ ...bad, pos: null }).lastStep === null,
    'back: a saved step that is no hex direction, or has no position, is dropped'
  );
}

// 2. Leaving a town by another gate
{
  const w = mapped(AROUND);
  // In at (0,0), out by a gate whose room the map knows leads to (2,-1)
  w.loc.onTownRoom(w.tick());
  w.teleport(2, -1);
  const res = w.look({ exitHexes: [{ island: 0, q: 2, r: -1 }] });
  check(res.kind === 'exited' && isAt(res.pos, 0, 2, -1), `exit: at the gate's hex (${show(res)})`);

  // Without the anchors, the old position is kept or searched from
  const plain = mapped(AROUND);
  plain.loc.onTownRoom(plain.tick());
  plain.teleport(2, -1);
  check(plain.look().kind !== 'exited', 'exit: no anchors, no exit placement');

  // Only the first survey out of a town reads them
  const out = mapped(AROUND);
  out.teleport(2, -1);
  const notIndoors = out.look({ exitHexes: [{ island: 0, q: 2, r: -1 }] });
  check(notIndoors.kind !== 'exited', `exit: ignored outdoors (${notIndoors.kind})`);

  // A few hexes painted wrong around the gate: still placed
  const wrong = mapped(AROUND);
  const t0 = wrong.tick();
  for (const [q, r] of [
    [2, -2],
    [3, -1],
    [1, 0],
  ]) {
    wrong.map.paint(0, q, r, terrainAt(q, r) === 'swamp' ? 'woods' : 'swamp', t0);
  }
  wrong.loc.onTownRoom(wrong.tick());
  wrong.teleport(2, -1);
  const lenient = wrong.look({ exitHexes: [{ island: 0, q: 2, r: -1 }] });
  check(lenient.kind === 'exited', `exit: three wrong hexes of 19 still fit (${lenient.kind})`);
  wrong.loc.onRoomInfo(roomInfo(2, -1), wrong.tick(100));
  check(
    wrong.loc.onRoomInfo(roomInfo(2, -1), wrong.tick(100)).kind === 'unconfirmed',
    'exit: a lenient fit is unconfirmed (what it learns is provisional)'
  );

  // A perfect wide fit is as good as a survey's
  const sure = mapped(AROUND);
  sure.loc.onTownRoom(sure.tick());
  sure.teleport(2, -1);
  sure.look({ exitHexes: [{ island: 0, q: 2, r: -1 }] });
  check(
    sure.loc.onRoomInfo(roomInfo(2, -1), sure.tick(100)).kind === 'learned',
    'exit: a full fit is not a guess'
  );

  // A view that does not fit there: not placed there
  const far = mapped(AROUND);
  far.loc.onTownRoom(far.tick());
  far.teleport(2, -1);
  const misfit = far.look({ exitHexes: [{ island: 0, q: -2, r: 2 }] });
  check(misfit.kind !== 'exited', `exit: a misfit anchor is not taken (${misfit.kind})`);

  // An anchor on an island merged away knows nothing; a good one beside it wins
  const stale = mapped(AROUND);
  stale.loc.onTownRoom(stale.tick());
  stale.teleport(2, -1);
  const pick = stale.look({
    exitHexes: [
      { island: 7, q: 0, r: 0 },
      { island: 0, q: 2, r: -1 },
    ],
  });
  check(isAt(pick.pos, 0, 2, -1), `exit: a stale island's key is skipped (${posStr(pick.pos)})`);
  const only = mapped(AROUND);
  only.loc.onTownRoom(only.tick());
  only.teleport(2, -1);
  const lone = only.look({ exitHexes: [{ island: 7, q: 0, r: 0 }] });
  check(lone.kind !== 'exited', `exit: a stale key alone places nothing (${lone.kind})`);

  // A one-hex view on two anchors of the same terrain: a tie decides nothing
  const tie = mapped(AROUND, 0);
  const a = { q: 1, r: -1 };
  const b = { q: -3, r: 1 };
  tie.map.paint(0, a.q, a.r, terrainAt(a.q, a.r), tie.tick());
  tie.map.paint(0, b.q, b.r, terrainAt(a.q, a.r), tie.tick());
  tie.loc.onTownRoom(tie.tick());
  tie.teleport(a.q, a.r);
  const pair = [
    { island: 0, ...a },
    { island: 0, ...b },
  ];
  const res2 = tie.look({ exitHexes: pair }, 0);
  check(res2.kind !== 'exited', `exit: two equal fits decide nothing (${res2.kind})`);
  const single = mapped(AROUND, 0);
  single.map.paint(0, a.q, a.r, terrainAt(a.q, a.r), single.tick());
  single.loc.onTownRoom(single.tick());
  single.teleport(a.q, a.r);
  const res3 = single.look({ exitHexes: [pair[0]] }, 0);
  check(res3.kind === 'exited', `exit: one fit in a one-hex view is taken (${res3.kind})`);

  // Into one town, through a portal, out of another: the hex the first was
  // entered from is not where the player is (a night walk was drawn from it)
  const portal = mapped(AROUND, 0);
  portal.loc.onTownRoom(portal.tick());
  portal.loc.onTransit();
  portal.loc.onTownRoom(portal.tick());
  portal.teleport(a.q, a.r);
  const cells = () => portal.map.serialize().cells;
  const before = show(cells());
  const res4 = portal.look({}, 0);
  check(res4.kind === 'lost' && show(cells()) === before, `portal: nothing drawn (${res4.kind})`);
  portal.map.paint(0, a.q, a.r, terrainAt(a.q, a.r), portal.tick());
  portal.loc.onTownRoom(portal.tick());
  portal.loc.onTransit();
  const res5 = portal.look({ exitHexes: [pair[0]] }, 0);
  check(isAt(res5.pos, 0, a.q, a.r), `portal: the exit's own hex is taken (${show(res5)})`);
  // The same town's next exit, no portal since: the position is trusted again
  portal.loc.onTownRoom(portal.tick());
  const res6 = portal.look({}, 0);
  check(res6.kind !== 'lost', `portal: forgotten after a placement (${res6.kind})`);
}

// 3. A guess shown wrong forgets what it learned; a reconnect keeps it
{
  const w = mapped([...AROUND, 'n', 'n', 'n', 'n', 'n', 'n', 'n', 'n']);
  // Lost after a login, placed back at (0,-2) by a terrain search
  w.loc.onLogin();
  w.teleport(0, -2);
  w.loc.reset();
  const found = w.look();
  check(found.kind === 'relocalized', `guess: a terrain search places it (${found.kind})`);
  const ri = w.loc.onRoomInfo(roomInfo(0, -2), w.tick(100));
  check(ri.kind === 'unconfirmed' && ri.learned === 6, `guess: learns provisionally (${show(ri)})`);
  // A survey far from there (the guess was wrong, or a portal): contradicted
  w.teleport(9, 9);
  w.look();
  check(
    w.map.cellByAddr(addressAt(0, -3)) === undefined,
    'guess: a contradicted guess forgets its addresses'
  );

  const k = mapped([...AROUND, 'n', 'n', 'n', 'n', 'n', 'n', 'n', 'n']);
  k.loc.reset();
  k.teleport(0, -2);
  k.look();
  k.loc.onRoomInfo(roomInfo(0, -2), k.tick(100));
  k.loc.reset(); // a reconnect: nothing showed the guess wrong
  check(
    isAt(k.map.cellByAddr(addressAt(0, -3)) as HexPos, 0, 0, -3),
    'guess: a reconnect keeps what it learned'
  );
}

// 4. The cells around the position known by other addresses
{
  const w = mapped(AROUND);
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100)); // learns (0,0)'s six
  const before = w.map.addrCount;
  // Same terrain, six addresses the map has never seen: the player is elsewhere
  const res = w.loc.onRoomInfo(
    customInfo(0, 0, (d) => `far_${d}`),
    w.tick(100)
  );
  check(res.kind === 'conflict' && res.learned === 0, `clash: nothing learned (${show(res)})`);
  check(
    w.map.addrCount === before && isAt(w.map.cellByAddr(addressAt(0, -1)) as HexPos, 0, 0, -1),
    'clash: the good addresses stay'
  );
  check(w.loc.lost, 'clash: two or more drop the position');

  const one = mapped(AROUND);
  one.map.setAddr(0, 0, -1, addressAt(0, -1), one.tick());
  const res1 = one.loc.onRoomInfo(
    customInfo(0, 0, (d) => (d === 'n' ? 'other_n' : `new_${d}`)),
    one.tick(100)
  );
  check(
    res1.kind === 'conflict' && !one.loc.lost,
    `clash: one alone is only a conflict (${res1.kind})`
  );
}

// 5. Islands join only where the position is sound
{
  const build = () => {
    const w = mapped(['n', 'n', 'ne', 'n', 'ne', 'ne', 'n', 'n']);
    const x = step(w.at, 'n');
    const OFF = 100;
    const t = w.tick();
    for (let dq = -4; dq <= 4; dq++) {
      for (let dr = -4; dr <= 4; dr++) {
        const q = x.q + dq;
        const r = x.r + dr;
        w.map.paint(2, q + OFF, r + OFF, terrainAt(q, r), t - 50_000);
        w.map.setAddr(2, q + OFF, r + OFF, addressAt(q, r), t - 50_000);
      }
    }
    return { w, x };
  };
  /** Cells of the joined island that carry another hex's terrain (0 when
   *  the join lined the islands up), in the frame X's address sets */
  const misjoined = (w: ReturnType<typeof mapped>, x: { q: number; r: number }) => {
    const cell = w.map.cellByAddr(addressAt(x.q, x.r));
    if (!cell) return -1;
    const dq = cell.q - x.q;
    const dr = cell.r - x.r;
    let bad = 0;
    for (const c of w.map.allCells()) {
      if (c.island !== cell.island || c.terrain === 'unknown') continue;
      if (terrainAt(c.q - dq, c.r - dr) !== c.terrain) bad++;
    }
    return bad;
  };
  const onX = (w: ReturnType<typeof mapped>, x: { q: number; r: number }) => {
    const cell = w.map.cellByAddr(addressAt(x.q, x.r));
    return (
      !!cell &&
      !!w.map.pos &&
      w.map.pos.island === cell.island &&
      w.map.pos.q === cell.q &&
      w.map.pos.r === cell.r
    );
  };
  // A step north the surveys never showed, then the message for it
  const { w, x } = build();
  w.loc.trackCommand('n', w.tick(100));
  w.teleport(x.q, x.r);
  const res = w.loc.onRoomInfo(roomInfo(x.q, x.r), w.tick(1500));
  check(res.kind === 'merged', `join: joined (${res.kind})`);
  check(misjoined(w, x) === 0, `join: lined up on the stepped hex (${misjoined(w, x)} cells off)`);
  check(onX(w, x) && w.loc.pendingMoves.length === 0, 'join: the player on it, the step spent');

  // Standing still: joined where the player is
  const s = build();
  const here = s.w.at;
  const res2 = s.w.loc.onRoomInfo(roomInfo(here.q, here.r), s.w.tick(1500));
  check(
    res2.kind === 'merged' && misjoined(s.w, here) === 0 && onX(s.w, here),
    `join: in place when no step is queued (${res2.kind}, ${misjoined(s.w, here)} cells off)`
  );
}

// 6. A stay in town is no lapse in Room.Info
{
  const w = mapped(AROUND);
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  // A portal: the survey waits for its message
  w.teleport(2, 2);
  w.look();
  check(w.loc.waitingForRoomInfo, 'lapse: the survey waits');
  w.loc.onTownRoom(w.tick(500)); // straight into a building
  w.tick(60_000); // a minute indoors
  w.teleport(-2, 2);
  w.look();
  check(w.loc.waitingForRoomInfo, 'lapse: out again, the survey still waits for its message');
}

// 7. A held survey is painted only where its view fits
{
  const w = mapped(AROUND);
  w.loc.onRoomInfo(roomInfo(0, 0), w.tick(100));
  for (const d of ['n', 'ne', 's', 's', 'sw', 'nw', 'n'] as Direction[]) {
    w.move(d);
    w.loc.onRoomInfo(roomInfo(w.at.q, w.at.r), w.tick(100));
  }
  // A portal to (0,1)'s north neighbour's view... then a step the surveys never show
  w.teleport(1, -1);
  w.look();
  check(w.loc.waitingForRoomInfo, 'held view: waits');
  const before = new Map(
    [...w.map.allCells()].filter((c) => c.island === 0).map((c) => [`${c.q},${c.r}`, c.terrain])
  );
  w.teleport(1, 0); // stepped on, unseen
  const res = w.loc.onRoomInfo(roomInfo(1, 0), w.tick(1500));
  check(isAt(w.map.pos, 0, 1, 0), `held view: placed by address (${posStr(w.map.pos)})`);
  const changed = [...w.map.allCells()].filter(
    (c) =>
      c.island === 0 && before.has(`${c.q},${c.r}`) && before.get(`${c.q},${c.r}`) !== c.terrain
  );
  check(
    changed.length === 0 && (res.survey?.conflicts ?? 0) === 0,
    `held view: the other hex's view is not painted here (${changed.length} repainted)`
  );
}

// 8. Town anchors: the exit's hexes, a correction, an island join
{
  const store = new TownMapStore();
  const loc = new TownLocalizer(store);
  const text = 'This is the western gate, a place with plenty of distinctive prose for comparison.';
  const gate = {
    name: 'Western Gate',
    descFirst: text.slice(0, 80),
    desc: text,
    exits: parseTownExits('There are exits: east, west.'),
  };
  loc.onRoomBlock(gate, '0:5,5', 1000);
  const town = [...store.towns.values()][0];
  const room = store.room(store.pos)!;
  check(town.anchors['0:5,5'] === room.id, 'anchors: entering learns the hex');
  store.setAnchor(town, '0:9,9', room.id);
  loc.onWilderness();
  const hexes = loc.exitHexes();
  check(
    hexes.length === 2 && hexes.some((h) => h.q === 9 && h.r === 9),
    `anchors: the exit's hexes are the room's anchors (${show(hexes)})`
  );
  loc.noteOutdoorPosition('0:8,9');
  check(town.anchors['0:8,9'] === room.id, 'anchors: the exit learns its hex');
  loc.onOutdoorCorrected('0:7,9');
  check(
    town.anchors['0:7,9'] === room.id && town.anchors['0:8,9'] === undefined,
    `anchors: a correction moves it (${show(town.anchors)})`
  );
  loc.onOutdoorCorrected('0:6,9');
  check(town.anchors['0:6,9'] === undefined, 'anchors: only the first correction after the exit');

  // An island joins another: its anchors follow, an anchor already there stays
  const hex = new HexMapStore();
  hex.onIslandsMerged = (from, into, dq, dr) => store.rekeyAnchors(from, into, dq, dr);
  hex.paint(0, 0, 0, 'plains', 1);
  hex.paint(5, 1, 1, 'plains', 1);
  hex.paint(5, 2, 2, 'plains', 1);
  store.setAnchor(town, '5:1,1', room.id);
  store.setAnchor(town, '5:2,2', room.id);
  const other = store.createTown('Other');
  store.setAnchor(other, '0:11,11', 999);
  hex.mergeIslands(5, { q: 0, r: 0 }, 0, { q: 10, r: 10 });
  check(
    town.anchors['5:1,1'] === undefined && town.anchors['0:12,12'] === room.id,
    `anchors: follow the island (${show(town.anchors)})`
  );
  check(other.anchors['0:11,11'] === 999, 'anchors: the one already on the hex stays');
}

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log(
  'PASS: back is a step; a town exit lands on its known hex; wrong guesses forget their addresses; clashes, joins, lapses and held views are safe; anchors follow'
);
