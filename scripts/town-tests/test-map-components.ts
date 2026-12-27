/**
 * Regression test: the town map COMPONENTS — the real TownMapCanvas and
 * MapPanel, rendered by React into a linkedom DOM with a recording canvas
 * context. test-display-layout.ts covers the display geometry as pure
 * functions; this covers what only the components decide: which cells they
 * draw, hit-test and center on, WHEN the view re-centers, and which map the
 * panel shows.
 *
 * The town comes from the real engine, and its display differs from the
 * store: a collision stretch leaves the West Gate→Well spur two cells long,
 * and the display pulls the Well a cell north, together with the floor its
 * stairs lead to (Loft, Gallery, Tower, Spire).
 *
 *  A. TownMapCanvas
 *   1. Room boxes, labels, the walk route, the current-room glow, search
 *      focus and right-click hit-testing all use the display cells, on both
 *      floors (a pulled room's empty store cell walks nowhere).
 *   2. The view re-centers only on a real change: the player's room, floor
 *      or town (or their display cell), the center button, a floor or town
 *      switch. A sync that changes nothing about the player (a fresh town
 *      summary object, a room added elsewhere, a walk or LOST update, the
 *      player moving on another floor than the one shown) keeps the user's
 *      pan. Before, every room block and survey snapped the view back.
 *   3. A stair double-click shows the floor the stairs lead to, centered on
 *      the room they arrive in (it used to be the floor's centroid), also
 *      when that is the player's floor, and through the real panel too; a
 *      jump the panel declines leaves no target behind for a later switch
 *      to that floor.
 *  B. MapPanel
 *   4. Auto shows the town map only while the town localizer is tracking
 *      (townActive), not merely because the hex side says indoors: right
 *      after a login or a re-enable, `town` is still the last saved position.
 *   5. The center button brings the view back to the player's own town and
 *      floor; with no town position at all it keeps the browsed town (it
 *      used to jump to whichever town the picker lists first).
 *   6. A search result opens its town's map on its floor, centered on the
 *      room, from the town view (another town, and back) and from the hex
 *      map; Go travels there and leaves the view alone; Enter and the arrow
 *      keys work the list. What was typed is still there the next time.
 *
 *  C. MapCanvas
 *   7. A landmark without an icon draws the diamond, "No icon" draws nothing;
 *      "Clear this hex" lists what it removes, asks first, and clears.
 *   8. A right-click on a gap sets the hex by hand, Shift+drag sets more.
 *
 * Everything runs twice: plain, and under StrictMode (mount effects twice).
 */
import { parseHTML } from 'linkedom';
import type { ReactElement } from 'react';
import type { AppSettingsState } from '../../src/contexts/AppSettingsContext';
import type {
  MapTrackerActions,
  MapTrackerState,
  TownSummary,
} from '../../src/hooks/useMapTracker';
import { computeTownDisplayLayout, type DisplayCell } from '../../src/lib/townDisplayLayout';
import { nearestPlace } from '../../src/lib/mapWhere';
import type { WayOut } from '../../src/lib/townDoorways';
import type { RoomHit } from '../../src/lib/roomSearch';
import { TownMapStore, type TownRoom } from '../../src/lib/townMap';
import { TownLocalizer } from '../../src/lib/townLocalizer';
import { parseTownExits, type TownRoomBlock } from '../../src/lib/townParser';

// ---------------------------------------------------------------------------
// DOM: linkedom, plus the few browser APIs the components use that it lacks
// ---------------------------------------------------------------------------

/** Canvas size (MapPanel's default before its ResizeObserver reports) */
const W = 400;
const H = 300;
/** TownMapCanvas's grid pitch and room box half-size */
const CELL = 46;
const ROOM_HALF = 14;

const { window } = parseHTML('<!doctype html><html><body></body></html>');
const frame = (cb: () => void) => setTimeout(cb, 0) as unknown as number;
const cancelFrame = (id: number) => clearTimeout(id);
Object.assign(window, {
  requestAnimationFrame: frame,
  cancelAnimationFrame: cancelFrame,
  innerWidth: 1200,
  innerHeight: 800,
});
const g = globalThis as unknown as Record<string, unknown>;
Object.assign(g, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  requestAnimationFrame: frame,
  cancelAnimationFrame: cancelFrame,
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  Path2D: class {},
  IS_REACT_ACT_ENVIRONMENT: true,
});

/** One recorded draw call: [method, ...args] */
type Op = [string, ...unknown[]];
interface Recording {
  ops: Op[];
}

/** A 2D context recording the calls the checks read; everything else is a no-op */
function recordingContext(): Recording {
  const ops: Op[] = [];
  const target: Record<PropertyKey, unknown> = {
    ops,
    // 9px Courier New advances 0.6em per character
    measureText: (text: string) => ({ width: text.length * 5.4 }),
  };
  for (const name of [
    'translate',
    'roundRect',
    'arc',
    'fillText',
    'moveTo',
    'lineTo',
    'drawImage',
  ]) {
    target[name] = (...args: unknown[]) => ops.push([name, ...args]);
  }
  return new Proxy(target, {
    get: (t, p) => (p in t ? t[p] : () => {}),
    set: (t, p, v) => {
      t[p] = v;
      return true;
    },
  }) as unknown as Recording;
}
type RecordedCanvas = HTMLCanvasElement & { recording?: Recording };
const canvasProto = Object.getPrototypeOf(window.document.createElement('canvas')) as {
  getContext: (this: RecordedCanvas) => Recording;
  getBoundingClientRect: () => Partial<DOMRect>;
};
canvasProto.getContext = function () {
  return (this.recording ??= recordingContext());
};
canvasProto.getBoundingClientRect = () => ({
  left: 0,
  top: 0,
  right: W,
  bottom: H,
  width: W,
  height: H,
  x: 0,
  y: 0,
});

// (linkedom has neither: there is no page to scroll, nothing to select)
Object.assign(window.HTMLElement.prototype, { select() {}, scrollIntoView() {} });

/** A mouse event as React reads it (linkedom's events carry no coordinates) */
function mouseEvent(type: string, x: number, y: number, extra: Record<string, unknown> = {}) {
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  const fields = { clientX: x, clientY: y, button: 0, buttons: 0, shiftKey: false, ...extra };
  for (const [key, value] of Object.entries(fields)) Object.defineProperty(event, key, { value });
  return event;
}

// React and the components load only now: react-dom checks for a DOM once,
// when it is first imported.
(window.document as unknown as Record<string, unknown>).oninput = null; // it tells of typing
const React = await import('react');
// tsx compiles the components' JSX with the automatic runtime when it reads
// the repo's tsconfig (run from the repo root, as test-town.ts is); run from
// anywhere else it emits React.createElement, which then finds this.
g.React = React;
const { act, createElement, StrictMode, useState } = React;
const { createRoot } = await import('react-dom/client');
const { MapProvider } = await import('../../src/contexts/MapContext');
const { AppSettingsProvider } = await import('../../src/contexts/AppSettingsContext');
const { PanelProvider } = await import('../../src/contexts/PanelLayoutContext');
const { TownMapCanvas } = await import('../../src/components/TownMapCanvas');
const { MapCanvas } = await import('../../src/components/MapCanvas');
const { HexMapStore } = await import('../../src/lib/hexMap');
const { mapViews, WORLD_MIN_ZOOM } = await import('../../src/lib/mapViews');
const { hexToPixel } = await import('../../src/lib/hexUtils');
const { MapPanel } = await import('../../src/components/MapPanel');

type MapValue = MapTrackerState & MapTrackerActions;
type Focus = { roomId: number; nonce: number } | null;

/** A room's way out by a word, onto one hex */
const OUTSIDE: WayOut = {
  cmd: 'leave',
  hexes: [{ island: 0, q: 3, r: 1, terrain: 'mountains' }],
};
const OUTSIDE_CELL = (() => {
  const hexes = new HexMapStore();
  hexes.paint(0, 3, 1, 'mountains', 0);
  return hexes.get(0, 3, 1)!;
})();

let checks = 0;
let failures = 0;

async function run(strict: boolean) {
  const mode = strict ? 'StrictMode' : 'plain';
  const check = (cond: boolean, msg: string) => {
    checks++;
    if (!cond) {
      console.error(`FAIL (${mode}): ${msg}`);
      failures++;
    }
  };
  const wrap = (el: ReactElement) => (strict ? createElement(StrictMode, null, el) : el);

  // -------------------------------------------------------------------------
  // The town, built by the real engine
  // -------------------------------------------------------------------------

  const map = new TownMapStore();
  const loc = new TownLocalizer(map);
  let t = 1000;
  const block = (name: string, exits: string, desc: string): TownRoomBlock => ({
    name,
    descFirst: desc,
    desc,
    exits: parseTownExits(`There are exits: ${exits}.`),
  });
  const step = (cmd: string | null, b: TownRoomBlock) => {
    if (cmd) loc.trackCommand(cmd, (t += 1000));
    loc.onRoomBlock(b, '0:0,0', (t += 1000));
    return map.pos!.roomId;
  };
  const CENTER = block('Center Square', 'north, east, south, and west', 'The center of town.');
  const ROAD = block('Road', 'east and west', 'A cobblestone road running east to west.');
  // A staircase up that is never taken (stair double-click on an untaken stair)
  const FERRY = block('Ferry Landing', 'west and up', 'A landing at the river ferry.');
  const WEST_GATE = block('West Gate', 'east and south', 'The old west gate of the town.');
  const WELL = block('Well', 'north and up', 'A deep stone well under a little roof.');
  const LOFT = block('Loft', 'down and east', 'A loft above the well.');
  const GALLERY = block('Gallery', 'west and east', 'A gallery over the square.');
  const TOWER = block('Tower', 'west and east', 'A tower room.');
  const SPIRE = block('Spire', 'west', 'The top of the spire.');
  const SOUTH_ROAD = block('South Road', 'north and east', 'The south road bends east.');
  const LANE = block('Lane', 'north, east, and west', 'A narrow lane between houses.');
  const center = step(null, CENTER);
  step('e', ROAD);
  const ferry = step('e', FERRY);
  step('w', ROAD);
  step('w', CENTER);
  const westGate = step('w', WEST_GATE);
  const well = step('s', WELL);
  const loft = step('u', LOFT);
  const gallery = step('e', GALLERY);
  const tower = step('e', TOWER);
  const spire = step('e', SPIRE);
  step('w', TOWER);
  step('w', GALLERY);
  step('w', LOFT);
  step('d', WELL);
  step('n', WEST_GATE);
  step('e', CENTER);
  step('s', SOUTH_ROAD);
  const lane = step('e', LANE);
  // n from the Lane lands where the first Road sits, but that Road has no
  // south exit: a different room, so the store stretches the first Road's
  // structure north, which leaves the West Gate→Well spur two cells long
  const roadB = step('n', ROAD);

  const town = map.get(map.pos!.townId)!;
  const rooms = () => [...town.rooms.values()];
  const room = (id: number) => town.rooms.get(id)!;
  /** Where the canvas should draw a room: the display layout of the town as it is now */
  const cellOf = (id: number) => computeTownDisplayLayout(rooms()).pos(id)!;
  const centroid = (z: number): DisplayCell => {
    const cells = rooms()
      .filter((r) => r.z === z)
      .map((r) => cellOf(r.id));
    return {
      x: cells.reduce((s, c) => s + c.x, 0) / cells.length,
      y: cells.reduce((s, c) => s + c.y, 0) / cells.length,
    };
  };
  /** The display cell of floor z's room nearest `from` (Manhattan) */
  const nearestOnFloor = (z: number, from: DisplayCell): DisplayCell => {
    let best: DisplayCell = from;
    let bestD = Infinity;
    for (const r of rooms()) {
      if (r.z !== z) continue;
      const c = cellOf(r.id);
      const d = Math.abs(c.x - from.x) + Math.abs(c.y - from.y);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  };
  check(map.stretches === 1, `setup: expected one collision stretch, got ${map.stretches}`);
  check(
    cellOf(well).y === room(well).y - 1,
    'setup: the display should pull the Well a cell north of its store cell'
  );
  check(
    room(loft).z === 1 && cellOf(loft).y === room(loft).y - 1,
    'setup: ... and the Loft upstairs with it'
  );

  // -------------------------------------------------------------------------
  // The map context, as useMapTracker's syncState hands it out (a fresh
  // value per sync), with a second town for the panel's picker
  // -------------------------------------------------------------------------

  const OTHER_TOWN = 99;
  const otherSquare: TownRoom = {
    ...room(center),
    id: 0,
    name: 'Other Square',
    x: 5,
    y: 5,
    z: 0,
    links: {},
    namedLinks: {},
  };
  const summary = (roomId: number): TownSummary => ({
    id: town.id,
    name: town.name,
    roomId,
    roomName: room(roomId).name,
    floor: room(roomId).z,
    roomCount: town.rooms.size,
  });
  let version = 0;
  const mapValue = (fields: Partial<MapValue>): MapValue => {
    const value: Partial<MapValue> = {
      version: ++version,
      currentPos: null,
      cellCount: 0,
      visitedCount: 0,
      islandCount: 0,
      lost: false,
      indoors: true,
      walking: null,
      town: summary(roadB),
      townCount: 2,
      townLost: false,
      townActive: true,
      townWalking: null,
      centerVersion: 0,
      mapOwner: 'tester',
      getRegions: () => [],
      getCells: () => [],
      getCellAt: () => undefined,
      findPathTo: () => null,
      getWaysOut: () => new Map(),
      getPortalsFrom: () => [],
      getHexTowns: () => new Map(),
      traveling: null,
      getTowns: () => [
        { id: town.id, name: town.name, roomCount: town.rooms.size },
        { id: OTHER_TOWN, name: 'Other Town', roomCount: 1 },
      ],
      getTownRooms: (id) => (id === undefined || id === town.id ? rooms() : [{ ...otherSquare }]),
      getTownFloors: (id) => (id === undefined || id === town.id ? map.floorsOf(town) : [0]),
      ...fields,
    };
    // A fresh summary object every time, like syncState's
    if (value.town) value.town = { ...value.town };
    // Every other action is a no-op
    return new Proxy(value, {
      get: (o, p) => (p in o ? o[p as keyof MapValue] : () => {}),
    }) as MapValue;
  };

  // -------------------------------------------------------------------------
  // A. TownMapCanvas
  // -------------------------------------------------------------------------

  const walks: number[] = [];
  const stairJumps: number[] = [];
  /** Make the host refuse stair jumps (MapPanel does for an unmapped floor) */
  let declineStairs = false;
  let fields: Partial<MapValue> = {};
  type Host = { value: MapValue; floor: number; focus: Focus };
  let host: Host = { value: mapValue(fields), floor: 0, focus: null };
  let setHost: (next: Host) => void = () => {};
  function CanvasHost() {
    const [state, setState] = useState(host);
    setHost = (next) => {
      host = next;
      setState(next);
    };
    return createElement(MapProvider, {
      value: state.value,
      children: createElement(TownMapCanvas, {
        width: W,
        height: H,
        townId: town.id,
        floor: state.floor,
        showLabels: true,
        onWalkTo: (id: number) => walks.push(id),
        focus: state.focus,
        // Like MapPanel: switch to the floor the stairs lead to
        onStairJump: (z: number) => {
          stairJumps.push(z);
          if (declineStairs) return false;
          setHost({ ...host, floor: z });
          return true;
        },
      }),
    });
  }
  /** A sync: a fresh context value carrying these changes (and all earlier ones) */
  const sync = (changes: Partial<MapValue> = {}) =>
    act(async () => {
      fields = { ...fields, ...changes };
      setHost({ ...host, value: mapValue(fields) });
    });
  /** The panel showing another floor, optionally focused on a search hit */
  const showFloor = (floor: number, focus: Focus = null) =>
    act(async () => setHost({ ...host, floor, focus }));

  const container = window.document.createElement('div');
  window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(wrap(createElement(CanvasHost))));

  /** Where the helpers below find the canvas (the panel's, in part B) */
  let box: HTMLElement = container;
  const canvas = () => box.querySelector('canvas') as RecordedCanvas;
  /** The last draw: its ops, from the translate that starts it, and its pan (world px) */
  const lastDraw = () => {
    const ops = canvas().recording!.ops;
    let i = ops.length - 1;
    while (i > 0 && ops[i][0] !== 'translate') i--;
    const [, cx, cy] = ops[i] as [string, number, number];
    // (The world map draws itself on a sheet, and that on the canvas)
    const sheet = ops
      .slice(0, i)
      .reverse()
      .find((o) => o[0] === 'drawImage');
    const drawn = (sheet?.[1] as RecordedCanvas | undefined)?.recording!.ops ?? [];
    const from = drawn.map((o) => o[0]).lastIndexOf('translate');
    return {
      ops: [...drawn.slice(Math.max(0, from)), ...ops.slice(i)],
      pan: { x: cx - W / 2, y: cy - H / 2 },
    };
  };
  const pan = () => lastDraw().pan;
  const samePan = (a: DisplayCell, b: DisplayCell) => a.x === b.x && a.y === b.y;
  const centeredOn = (c: DisplayCell) => {
    const p = pan();
    return Math.abs(p.x + c.x * CELL) < 1e-9 && Math.abs(p.y + c.y * CELL) < 1e-9;
  };
  /** Viewport point of a grid cell under the current pan (zoom 1) */
  const screenOf = (c: DisplayCell) => {
    const p = pan();
    return { x: W / 2 + p.x + c.x * CELL, y: H / 2 + p.y + c.y * CELL };
  };
  /** A grid cell's center in world px, as "x,y" */
  const px = (c: DisplayCell) => `${c.x * CELL},${c.y * CELL}`;
  /** Where the last draw put the rim of the player's room ("x,y" in world px) */
  const glowAt = () => {
    // (The box traced last, over its own room's)
    const { ops } = lastDraw();
    const boxes = ops
      .filter((o) => o[0] === 'roundRect' && o[3] === 2 * ROOM_HALF)
      .map((o) => `${(o[1] as number) + ROOM_HALF},${(o[2] as number) + ROOM_HALF}`);
    const last = boxes.pop();
    return last && boxes.includes(last) ? last : 'none';
  };
  const fire = (type: string, at: DisplayCell, extra?: Record<string, unknown>) =>
    act(async () => {
      canvas().dispatchEvent(mouseEvent(type, at.x, at.y, extra));
      await new Promise((resolve) => setTimeout(resolve, 5)); // a drag's animation frame
    });
  const drag = async (dx: number, dy: number) => {
    await fire('mousedown', { x: 200, y: 150 });
    await fire('mousemove', { x: 200 + dx, y: 150 + dy }, { buttons: 1 });
    await fire('mouseup', { x: 200 + dx, y: 150 + dy });
  };
  const rightClick = async (at: DisplayCell) => {
    walks.length = 0;
    await fire('contextmenu', screenOf(at), { button: 2 });
    return walks.join();
  };
  const stairClick = async (id: number) => {
    stairJumps.length = 0;
    await fire('dblclick', screenOf(cellOf(id)));
    return stairJumps.join();
  };

  // 1. Drawn on the display cells
  {
    const ops = lastDraw().ops;
    const boxes = ops
      .filter((o) => o[0] === 'roundRect')
      .map((o) => `${(o[1] as number) + ROOM_HALF},${(o[2] as number) + ROOM_HALF}`);
    const want = rooms()
      .filter((r) => r.z === 0)
      .map((r) => px(cellOf(r.id)));
    check(
      new Set(boxes).size === want.length && want.every((w) => boxes.includes(w)),
      `floor 0's room boxes should be drawn on their display cells (drawn ${boxes.join(' ')}; want ${want.join(' ')})`
    );
    const label = ops.find((o) => o[0] === 'fillText' && o[1] === 'Well');
    check(
      !!label && `${label[2]},${(label[3] as number) - ROOM_HALF - 3}` === px(cellOf(well)),
      "the Well's label should sit under its drawn box"
    );
  }
  check(centeredOn(cellOf(roadB)), 'the first draw should center on the player (the second Road)');

  // 2. Syncs that change nothing about the player keep the user's pan
  await drag(100, 50);
  const panned = pan();
  check(
    samePan(panned, { x: -cellOf(roadB).x * CELL + 100, y: -cellOf(roadB).y * CELL + 50 }),
    `a drag should pan the view (pan ${panned.x},${panned.y})`
  );
  await sync({ town: summary(roadB) });
  check(samePan(pan(), panned), 'a sync with a fresh town summary (same room) must keep the pan');
  map.addRoom(town, block('Shed', 'west', 'A garden shed.'), 9, 9, 0, (t += 1000));
  await sync({ town: summary(roadB) });
  check(samePan(pan(), panned), 'a room added elsewhere (a new display layout) must keep the pan');

  // 1. Hit-testing on the display cells
  let walked = await rightClick(cellOf(well));
  check(
    walked === `${well}`,
    `right-click on the Well's drawn box should walk there (got [${walked}])`
  );
  walked = await rightClick(room(well));
  check(
    walked === '',
    `right-click on the Well's empty store cell must walk nowhere (got [${walked}])`
  );

  // 2. The player moving re-centers; 1. the walk route and the glow on display cells
  await sync({ town: summary(lane) });
  check(centeredOn(cellOf(lane)), 'the player moving should re-center on the new room');
  await sync({ townWalking: { remaining: 3, path: [westGate, well, loft] } });
  const dots = lastDraw()
    .ops.filter((o) => o[0] === 'lineTo')
    .map((o) => `${o[1]},${o[2]}`);
  check(
    dots.includes(px(cellOf(well))),
    `the walk route should lead over the Well's drawn cell (points ${dots.join(' ')})`
  );
  check(glowAt() === px(cellOf(lane)), `the player's rim should be on the Lane (${glowAt()})`);
  await sync({ townWalking: null });

  // 3. Stair double-click: the floor above, centered where the stairs arrive
  let asked = await stairClick(well);
  check(asked === '1', `double-clicking the Well should ask for floor 1 (asked [${asked}])`);
  const mid1 = centroid(1);
  check(
    host.floor === 1 && centeredOn(cellOf(loft)),
    `the stair jump should center on the Loft, where the stairs arrive (not floor 1's centroid ${mid1.x},${mid1.y})`
  );

  // 1. Search focus on the display cells
  await showFloor(1, { roomId: spire, nonce: 1 });
  check(centeredOn(cellOf(spire)), 'search focus should center on the Spire');

  // 2. Browsing another floor: syncs don't snap the view back
  await drag(-60, -30);
  const browsed = pan();
  await sync({ town: summary(lane) });
  check(samePan(pan(), browsed), 'a sync while browsing floor 1 must keep the pan');
  await showFloor(0);
  check(centeredOn(cellOf(lane)), "returning to the player's floor should center on the player");
  await drag(60, 0);
  await sync({ centerVersion: 1 });
  check(centeredOn(cellOf(lane)), 'the center button should re-center on the player');

  // 3. A stair jump onto the player's own floor still lands on the arrival room
  await sync({ town: summary(gallery) }); // the player is up in the Gallery
  asked = await stairClick(well);
  check(asked === '1', `double-clicking the Well should ask for floor 1 (asked [${asked}])`);
  check(
    centeredOn(cellOf(loft)),
    "onto the player's floor, the stair jump should center on the Loft, not on the player (the Gallery)"
  );
  // Switching to the player's floor centers on their drawn cell (the Gallery
  // was pulled north with the Loft), and a search hit there wins over that
  await showFloor(0);
  await showFloor(1);
  check(centeredOn(cellOf(gallery)), "switching to the player's floor should center on the player");
  await showFloor(0);
  await showFloor(1, { roomId: spire, nonce: 2 });
  check(centeredOn(cellOf(spire)), "a search hit on the player's floor should win over the player");

  // 2. The player moving on another floor than the one shown keeps the pan;
  // taking the stairs onto the shown floor re-centers
  await showFloor(1);
  await drag(-80, -50);
  const browsing = pan();
  await sync({ town: summary(lane) });
  check(samePan(pan(), browsing), 'the player moving on floor 0 must not re-center floor 1');
  await sync({ town: summary(loft) });
  check(centeredOn(cellOf(loft)), 'taking the stairs onto the floor shown should re-center');
  check(glowAt() === px(cellOf(loft)), `the glow should be on the Loft's drawn cell (${glowAt()})`);
  await drag(30, 20);
  const kept = pan();
  await sync({ townWalking: { remaining: 2, path: [gallery, tower] }, townLost: true });
  check(samePan(pan(), kept), 'a walk or LOST update must keep the pan');
  await sync({ townWalking: null, townLost: false });

  // 1. Hit-testing upstairs: the Loft was pulled along with the Well
  walked = await rightClick(cellOf(loft));
  check(
    walked === `${loft}`,
    `right-click on the Loft's drawn box should walk there (got [${walked}])`
  );
  walked = await rightClick(room(loft));
  check(
    walked === '',
    `right-click on the Loft's empty store cell must walk nowhere (got [${walked}])`
  );

  // 2. A floor the player isn't on comes back where it was dragged to
  await sync({ town: summary(lane) });
  await showFloor(0);
  await showFloor(1);
  check(samePan(pan(), kept), 'floor 1 should come back where it was left');

  // 3. A stair jump the panel declines leaves no target behind
  await showFloor(0);
  mapViews.clearPan(`tester:t${town.id}:f1`);
  declineStairs = true;
  asked = await stairClick(well);
  declineStairs = false;
  check(asked === '1' && host.floor === 0, 'setup: the declined stair jump stays on floor 0');
  await showFloor(1); // the floor stepper, later
  check(
    centeredOn(centroid(1)),
    "a later switch to floor 1 should center on its centroid, not on a declined jump's arrival room"
  );

  // 3. A staircase never taken has no known arrival room: the jump lands on
  // the mapped room of that floor nearest the stairs (the Spire, right above
  // the Ferry Landing), not on the stairs' own cell up there, which is empty
  await showFloor(0);
  asked = await stairClick(ferry);
  check(
    asked === '1',
    `double-clicking the Ferry Landing should ask for floor 1 (asked [${asked}])`
  );
  check(
    host.floor === 1 && centeredOn(nearestOnFloor(1, cellOf(ferry))) && !centeredOn(cellOf(ferry)),
    'an untaken staircase should center on the nearest mapped room of the floor it leads to'
  );

  await act(async () => root.unmount());
  container.remove();

  // -------------------------------------------------------------------------
  // B. MapPanel
  // -------------------------------------------------------------------------

  const settings = new Proxy(
    { mapShowFog: false, mapShowLabels: true, mapShowTerrainArt: true, townMapperEnabled: true },
    { get: (o: Record<PropertyKey, unknown>, p) => (p in o ? o[p] : () => {}) }
  ) as unknown as AppSettingsState;
  let setPanelValue: (value: MapValue) => void = () => {};
  function PanelHost() {
    const [value, setValue] = useState(() => mapValue({ townActive: false }));
    setPanelValue = setValue;
    return createElement(PanelProvider, {
      layout: { left: [], right: [] },
      activePanel: null,
      togglePanel: () => {},
      closePanel: () => {},
      pinPanel: () => {},
      children: createElement(AppSettingsProvider, {
        value: settings,
        children: createElement(MapProvider, {
          value,
          children: createElement(MapPanel, { mode: 'slideout' }),
        }),
      }),
    });
  }
  const panelBox = window.document.createElement('div');
  window.document.body.appendChild(panelBox);
  const panelRoot = createRoot(panelBox);
  await act(async () => panelRoot.render(wrap(createElement(PanelHost))));
  const text = () => panelBox.textContent ?? '';
  const where = () => text().slice(0, 120);
  /** The two lines on the map: the player's town and room, or the town looked at */
  const atHome = () => text().includes(`${town.name}Road`);
  const atOther = () => !!titled('Show another town')?.textContent?.startsWith('Other Town');
  const onFloor1 = () => text().includes(`${town.name}floor 1`);
  const buttonWhere = (pred: (b: HTMLButtonElement) => boolean) =>
    [...panelBox.querySelectorAll('button')].find(pred);
  const titled = (title: string) => buttonWhere((b) => b.getAttribute('title') === title);
  const click = (b: HTMLButtonElement | undefined) =>
    act(async () => {
      b?.dispatchEvent(mouseEvent('click', 0, 0));
    });
  const setPanel = (changes: Partial<MapValue>) =>
    act(async () => setPanelValue(mapValue(changes)));
  const pickTown = async (id: number) => {
    const name = titled('Show another town');
    if (!name) return false;
    await click(name);
    const town = [...window.document.querySelectorAll('[data-popover-menu] button')].find((b) =>
      b.textContent?.startsWith(id === OTHER_TOWN ? 'Other Town' : '?')
    );
    await click(town as HTMLButtonElement | undefined);
    return !!town;
  };
  /** The target button: back to the player, or (there already) center */
  const goBack = () =>
    click(titled('Show where you are, and follow you') ?? titled('Center on you'));

  // 4. Auto follows townActive, not just "indoors"
  check(
    text().includes('Indoors') && !atHome(),
    'Auto, indoors while the town localizer tracks no room: the hex map that says so, not the last saved room'
  );
  await setPanel({ townActive: true });
  check(
    !text().includes('Indoors') && atHome(),
    `Auto: the town map once the localizer tracks the room (${where()})`
  );
  await setPanel({ townActive: true, townLost: true });
  check(
    atHome() && text().includes('LOST'),
    'Auto: still the town map (with its LOST badge) while the localizer tracks but is lost'
  );
  await setPanel({ townActive: false, indoors: false });
  check(!atHome() && !titled('Show another town'), 'Auto outdoors: the hex map');

  // 5. The target button: back to the player's own town and floor...
  await click(titled('Town map'));
  check(text().includes('you are outside'), `outside, the last town says so (${where()})`);
  await goBack();
  check(!titled('Show another town'), 'outside, "Back to you" shows the world');
  await setPanel({});
  check(atHome(), 'and follows from there: indoors again, the town map');
  check(await pickTown(OTHER_TOWN), 'setup: the town picker should show in the town view');
  check(atOther(), `setup: browsing the other town (${where()})`);
  await goBack();
  check(
    atHome(),
    `the center button should bring the view back to the player's own town (${where()})`
  );
  const up = buttonWhere((b) => b.textContent === '▲');
  check(!!up, 'setup: the floor stepper should show');
  await click(up);
  check(onFloor1(), `setup: browsing floor 1 (${where()})`);
  await goBack();
  check(!onFloor1(), "the center button should return to the player's floor");
  // 3. Through the panel: the Well's stairs show floor 1, centered on the Loft
  box = panelBox;
  await fire('dblclick', screenOf(cellOf(well)));
  check(
    onFloor1() && centeredOn(cellOf(loft)),
    `double-clicking the Well should show floor 1 centered on the Loft (${where()})`
  );
  // 5. ... and with no town position at all, to the world
  await setPanel({ townActive: false, indoors: false, town: null });
  await click(titled('Town map'));
  await pickTown(OTHER_TOWN);
  check(atOther(), `setup: browsing the other town (${where()})`);
  await goBack();
  check(!titled('Show another town'), `no town position: back to the world (${where()})`);

  // 5b. Where a hex is, by the nearest place worth naming
  const places = new Map([
    ['0,0', [{ id: 1, name: 'Eris', rooms: 117 }]],
    ['3,0', [{ id: 2, name: 'Shack', rooms: 2 }]],
  ]);
  const near = (q: number, r: number) => nearestPlace({ q, r }, places);
  check(near(0, 0) === null, 'on the place itself: nothing to add');
  check(near(0, -1) === '1 hex north of Eris', `north (${near(0, -1)})`);
  check(near(0, 4) === '4 hexes south of Eris', `south, small places skipped (${near(0, 4)})`);
  check(near(2, -1) === '2 hexes east of Eris', `east (${near(2, -1)})`);
  check(near(-3, 3) === '3 hexes southwest of Eris', `southwest (${near(-3, 3)})`);
  check(nearestPlace({ q: 1, r: 1 }, new Map()) === null, 'no place known');

  // 6. The search over all towns
  const hit = (townId: number, name: string, id: number, floor: number, away = 1): RoomHit => ({
    kind: 'room',
    townId,
    townName: townId === town.id ? town.name : 'Other Town',
    name,
    icon: null,
    roomIds: [id],
    floor,
    boxes: [],
    gameName: null,
    distance: { rooms: away, hexes: 0, rough: 0, portals: 0 },
  });
  const found = [
    hit(town.id, 'Loft', loft, 1),
    hit(OTHER_TOWN, 'Other Square', 0, 0),
    hit(town.id, 'Spire', spire, room(spire).z, 0),
  ];
  const trips: string[] = [];
  const searching: Partial<MapValue> = {
    townActive: true,
    searchRooms: (q) => ({ hits: q.length < 2 ? [] : found, more: 0, located: true }),
    walkToRoom: (t, r) => trips.push(`${t}:${r}`),
  };
  const SEARCH = 'Find a room or place in any town, and travel there';
  const menu = () => window.document.querySelector('[data-popover-menu]') as HTMLElement | null;
  const inMenu = (title: string) =>
    [...(menu()?.querySelectorAll('button') ?? [])].find(
      (b) => b.getAttribute('title') === title
    ) as HTMLButtonElement | undefined;
  /** (React reads no typing off linkedom's inputs: its handler is called) */
  const type = (value: string) =>
    act(async () => {
      const input = menu()!.querySelector('input')! as unknown as Record<string, unknown>;
      const props = Object.keys(input).find((k) => k.startsWith('__reactProps$'))!;
      const { onChange } = input[props] as { onChange: (e: unknown) => void };
      onChange({ target: { value } });
    });
  const key = (name: string) =>
    act(async () => {
      const e = new window.Event('keydown', { bubbles: true, cancelable: true });
      Object.assign(e, { key: name });
      menu()!.querySelector('input')!.dispatchEvent(e);
    });
  await setPanel(searching);
  await click(titled('Town map'));
  await goBack();
  await click(titled(SEARCH));
  check(!!menu(), 'the search button should open the search');
  await type('oth');
  check(!!inMenu('Show Loft on the map'), `the results should show (${menu()?.textContent})`);
  check(!inMenu('Travel to Spire (Shift+Enter)'), 'no Go button for the room you are in');
  await click(inMenu('Show Other Square on the map'));
  check(!menu(), 'showing a result should close the search');
  check(atOther(), `a result in another town opens it (${where()})`);
  const square = computeTownDisplayLayout([otherSquare]).pos(otherSquare.id)!;
  check(centeredOn(square), 'centered on the room');
  await click(titled(SEARCH));
  check(!!inMenu('Show Loft on the map'), 'what was typed should still be there');
  await click(inMenu('Show Loft on the map'));
  check(
    onFloor1() && centeredOn(cellOf(loft)),
    `a result back in the first town: its floor, centered on the room (${where()})`
  );
  await click(titled('World map'));
  await click(titled(SEARCH));
  await key('ArrowDown');
  await key('Enter');
  check(
    atOther() && !!titled('Show where you are, and follow you'),
    `from the hex map, by keyboard: the second result, with the way back (${where()})`
  );
  await click(titled('World map'));
  await click(titled(SEARCH));
  await click(inMenu('Travel to Loft (Shift+Enter)'));
  check(trips.join() === `${town.id}:${loft}`, `Go should travel there (${trips})`);
  check(!menu() && !titled('Show another town'), 'and leave the view alone');

  // 6a. The way out to the hexes, by a word: written beside the hex
  await click(titled('Town map'));
  await goBack();
  const says = (text: string) => lastDraw().ops.some((o) => o[0] === 'fillText' && o[1] === text);
  check(!says('leave'), 'no way out known: none drawn');
  await setPanel({
    getWaysOut: () => new Map([[roadB, OUTSIDE]]),
  });
  check(says('leave'), 'the way out is drawn');

  // 6a''. The hex beside it: a right-click travels there, a click (also on the
  // room) shows it on the world map, where it is in the middle
  const tile = (): DisplayCell | null => {
    const { ops } = lastDraw();
    for (let i = 0; i < ops.length - 5; i++) {
      const path = ops.slice(i, i + 6);
      if (path[0][0] !== 'moveTo' || path.slice(1).some((o) => o[0] !== 'lineTo')) continue;
      const points = path.map((o) => ({ x: o[1] as number, y: o[2] as number }));
      const x = points.reduce((n, p) => n + p.x, 0) / 6;
      const y = points.reduce((n, p) => n + p.y, 0) / 6;
      if (points.every((p) => Math.abs(Math.hypot(p.x - x, p.y - y) - 10) < 0.01)) {
        return { x: x / CELL, y: y / CELL };
      }
    }
    return null;
  };
  const hexTrips: unknown[][] = [];
  const hexTowns = new Map([['3,1', [{ id: OTHER_TOWN, name: 'Other Town', rooms: 9 }]]]);
  await setPanel({
    getWaysOut: () => new Map([[roadB, OUTSIDE]]),
    getRegions: () => [
      { island: 0, name: '', offset: { q: 0, r: 0 }, middle: { x: 0, y: 0 }, half: { x: 9, y: 9 } },
    ],
    getCellAt: (q, r) => (q === 3 && r === 1 ? OUTSIDE_CELL : undefined),
    getCellsByHand: () => [],
    getHexTowns: () => hexTowns,
    walkTo: (...to) => hexTrips.push(to),
  });
  const shownHex = async () => {
    hexTrips.length = 0;
    await fire('contextmenu', { x: W / 2, y: H / 2 }, { button: 2 });
    return hexTrips.map((h) => h.join()).join(' ');
  };
  const pause = () => act(async () => void (await new Promise((r) => setTimeout(r, 460))));
  check(!!tile(), 'a hex is drawn beside the room');
  await fire('contextmenu', screenOf(tile()!), { button: 2 });
  check(
    hexTrips.join() === `3,1,0,just outside ${town.name}` && atHome(),
    `right-click: off to it, the town stays on show (${hexTrips})`
  );
  const from = screenOf(tile()!);
  await fire('mousedown', from);
  await fire('click', { x: from.x + 20, y: from.y });
  check(atHome(), 'a drag that ends there is no click');
  await fire('mousedown', from);
  await fire('click', from);
  check(!titled('Show another town') && !!titled('World map'), `a click: the world (${where()})`);
  check((await shownHex()) === '3,1,0', `with that hex in the middle (${await shownHex()})`);
  const middle = { x: W / 2, y: H / 2 };
  await fire('mousedown', middle);
  await fire('click', middle);
  check(!atOther(), 'the second click of a double-click does not lead back into a town');
  await pause();
  await fire('click', middle);
  check(atOther(), `a click after that does (${where()})`);
  await pause();
  await goBack();
  await fire('mousedown', screenOf(cellOf(roadB)));
  await fire('click', screenOf(cellOf(roadB)));
  check((await shownHex()) === '3,1,0', 'a click on the room itself shows it too');
  await pause();
  await click(titled('Town map'));
  check(atHome(), 'and the tab leads back');
  // A room where a double-click means something else waits for the second one
  const elsewhere = {
    ...{ dir: null, townId: OTHER_TOWN, townName: 'Other Town' },
    ...{ roomId: otherSquare.id, floor: 0 },
  };
  await setPanel({
    getWaysOut: () => new Map([[roadB, OUTSIDE]]),
    getPortalsFrom: (_t, r) => (r === roadB ? [elsewhere] : []),
  });
  const portal = screenOf(cellOf(roadB));
  await fire('mousedown', portal);
  await fire('click', portal, { detail: 1 });
  check(atHome(), 'a portal room waits');
  await fire('click', portal, { detail: 2 });
  await fire('dblclick', portal);
  await pause();
  check(atOther(), `a double-click is for the portal (${where()})`);
  await goBack();
  await fire('mousedown', portal);
  await fire('click', portal, { detail: 1 });
  await pause();
  check(!titled('Show another town'), 'a single one shows the world after all');
  await click(titled('Town map'));

  // 6a'. A portal room: a double-click shows where it leads, and with several
  // portals asks which; in the editor it does nothing
  const other = {
    dir: 'north',
    townId: OTHER_TOWN,
    townName: 'Other Town',
    roomId: otherSquare.id,
    floor: 0,
  };
  const upThere = { dir: 'west', townId: town.id, townName: town.name, roomId: loft, floor: 1 };
  let ends = [{ ...other, dir: null as string | null }];
  await setPanel({ getPortalsFrom: (t, r) => (t === town.id && r === roadB ? ends : []) });
  await fire('dblclick', screenOf(cellOf(roadB)));
  check(atOther() && !menu(), `one portal: straight to where it leads (${where()})`);
  await goBack();
  ends = [other, upThere];
  await fire('dblclick', screenOf(cellOf(roadB)));
  const offers = [...(menu()?.querySelectorAll('button') ?? [])] as HTMLButtonElement[];
  check(
    atHome() &&
      offers.map((b) => b.textContent).join() === `Other Town (north),${town.name} (west)`,
    `several: asks which (${offers.map((b) => b.textContent)})`
  );
  await click(offers[1]);
  check(!menu() && onFloor1(), `the one picked, on its floor (${where()})`);
  await goBack();

  // 6b. A name of one's own for a room
  const named: string[] = [];
  await setPanel({ setRoomLabel: (t, r, label) => named.push(`${t}:${r}:${label}`) });
  await click(titled('Town map'));
  await goBack();
  await fire('click', screenOf(cellOf(roadB)), { shiftKey: true });
  await type('My room');
  await key('Enter');
  check(!menu() && named.join() === `${town.id}:${roadB}:My room`, `Enter names it (${named})`);
  await fire('click', screenOf(cellOf(roadB)), { shiftKey: true });
  await key('Enter');
  check(!menu() && named.length === 1, 'nothing typed, nothing named');

  // 6c. Icons by typing; the first field is the name, the second finds icons
  const icons: string[] = [];
  await setPanel({ setRoomIcon: (t, r, icon) => icons.push(`${t}:${r}:${icon}`) });
  await fire('click', screenOf(cellOf(roadB)), { shiftKey: true });
  const finder = () => menu()!.querySelectorAll('input')[1] as unknown as HTMLInputElement;
  const offered = () =>
    [...menu()!.querySelectorAll('button')]
      .map((b) => b.textContent)
      .filter((t) => t !== 'Forget?');
  const find = (value: string) =>
    act(async () => {
      const props = Object.entries(finder()).find(([k]) => k.startsWith('__reactProps'))![1];
      props.onChange({ target: { value } });
    });
  const all = offered().length;
  await find('st');
  check(
    offered().slice(0, 2).join() === 'Library/Study,Stable' && offered().length < all,
    `${offered()}`
  );
  await find('nothing like it');
  check(menu()!.textContent!.includes('No icon like that'), 'says when there is none');
  await find('blacksmith');
  check(offered()[0] === '◈Auto-detect' || offered()[0] === 'Smithy', `${offered()}`);
  await act(async () => {
    const e = new window.Event('keydown', { bubbles: true, cancelable: true });
    Object.assign(e, { key: 'Enter' });
    finder().dispatchEvent(e);
  });
  check(!menu() && icons.join() === `${town.id}:${roadB}:smithy`, `Enter picks it (${icons})`);

  // 6b. What is typed or armed in a menu stays with the town it was for
  const deleted: unknown[] = [];
  const renamed: string[] = [];
  const acting: Partial<MapValue> = {
    townActive: true,
    cellCount: 2039,
    deleteTown: (id) => deleted.push(id),
    clearMap: () => deleted.push('all hexes'),
    renameTown: (name, id) => renamed.push(`${id}:${name}`),
  };
  const press = (name: string) =>
    act(async () => {
      const input = menu()!.querySelector('input')! as unknown as Record<string, unknown>;
      const props = Object.keys(input).find((k) => k.startsWith('__reactProps$'))!;
      const { onKeyDown } = input[props] as { onKeyDown: (e: unknown) => void };
      onKeyDown({ key: name, stopPropagation() {}, currentTarget: { blur() {} } });
    });
  const armed = () =>
    [...(menu()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.endsWith('?')) as
      | HTMLButtonElement
      | undefined;
  const otherTown: TownSummary = {
    id: OTHER_TOWN,
    name: 'Other Town',
    roomId: 0,
    roomName: 'Other Square',
    floor: 0,
    roomCount: 1,
  };
  await setPanel(acting);
  await goBack();
  await click(titled('Map options'));
  await click(inMenu(`Delete "${town.name}" (it re-maps as you walk)`));
  check(armed()?.textContent === `Delete ${town.rooms.size} rooms?`, 'asks with the count');
  await setPanel({ ...acting, town: otherTown });
  check(!armed(), 'armed for one town: not for the next');
  await click(inMenu('Delete "Other Town" (it re-maps as you walk)'));
  check(armed()?.textContent === 'Delete 1 room?', 'setup: armed again');
  await setPanel({ ...acting, townActive: false, indoors: false });
  check(!armed(), 'nor for the hex map of all characters, once outside');
  check(!!inMenu('Clear the hex map for all your characters (towns are kept)'), 'setup: outside');
  check(deleted.length === 0, `nothing deleted (${deleted})`);
  await setPanel(acting);
  await type('Dropped');
  await press('Escape');
  await setPanel({ ...acting, town: otherTown });
  check(renamed.length === 0, `Escape drops a name (${renamed})`);
  await setPanel(acting);
  await type('Old Eris');
  await setPanel({ ...acting, town: otherTown });
  check(renamed.join() === `${town.id}:Old Eris`, `a name goes to its own town (${renamed})`);
  await act(async () => {
    window.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
  });
  check(!menu(), 'setup: the menu closed');

  // 6c. The way under way: where to, all that is left, and stopping only on the ×
  let stops = 0;
  await setPanel({
    townActive: true,
    traveling: {
      label: 'Loft in the inn',
      target: { kind: 'room', townId: town.id, roomId: loft },
      left: 27,
    },
    townWalking: { remaining: 4, path: [loft] },
    cancelTravel: () => stops++,
  });
  check(text().includes('To Loft in the inn27 left'), `all of the trip is counted (${text()})`);
  await click(titled('Show Loft in the inn on the map'));
  check(stops === 0 && onFloor1(), `its name shows the goal and stops nothing (${where()})`);
  await click(titled('Stop the trip'));
  check(stops === 1, 'the × stops it');
  await setPanel({ townActive: true, townWalking: { remaining: 4, path: [loft] } });
  check(text().includes('To Loft4 left'), `a walk in town says where to as well (${text()})`);

  await act(async () => panelRoot.unmount());
  panelBox.remove();

  // -------------------------------------------------------------------------
  // C. MapCanvas (the hex map)
  // -------------------------------------------------------------------------

  const hexes = new HexMapStore();
  hexes.paint(0, 0, 0, 'farmland', 1);
  hexes.addLandmark(0, 0, 0, 'wisps of smoke', 1);
  const entrances = ['entrance to Graveyard'];
  const hexValue = () =>
    mapValue({
      town: null,
      currentPos: { island: 0, q: 0, r: 0 },
      getRegions: () => [
        {
          island: 0,
          name: '',
          offset: { q: 0, r: 0 },
          middle: { x: 0, y: 0 },
          half: { x: 1, y: 1 },
        },
      ],
      getCells: () => hexes.cellsOfIsland(0),
      getCellAt: (q, r) => hexes.get(0, q, r),
      getHexTowns: () => new Map(),
      traveling: null,
      getPlacesAt: (q, r) => [...hexes.get(0, q, r)!.landmarks, ...entrances],
      clearPlacesAt: (q, r) => {
        hexes.clearPlaces(0, q, r);
        entrances.length = 0;
      },
      getCellsByHand: () => hexes.cellsByHand(0),
      getTerrainByHand: (q, r) => hexes.terrainByHand(0, q, r),
      getGapAt: (q, r) => hexes.gapAt(0, q, r),
      setByHand: (list, terrain) => hexes.setByHand(0, list, terrain),
    });
  const hexWalks: string[] = [];
  const hexBox = window.document.createElement('div');
  window.document.body.appendChild(hexBox);
  const hexRoot = createRoot(hexBox);
  const drawHexes = () =>
    act(async () =>
      hexRoot.render(
        wrap(
          createElement(MapProvider, {
            value: hexValue(),
            children: createElement(MapCanvas, {
              width: W,
              height: H,
              showArt: true,
              showFog: false,
              onWalkTo: (q: number, r: number) => hexWalks.push(`${q},${r}`),
            }),
          })
        )
      )
    );
  box = hexBox;
  /** The diamond's top corner, above the middle of hex 0,0 */
  const diamond = () =>
    lastDraw().ops.some(
      (o) => o[0] === 'moveTo' && o[1] === 0 && Math.abs((o[2] as number) + 32 * 0.55 + 4) < 1e-9
    );
  await drawHexes();
  check(!diamond(), 'scenery shows no diamond');
  hexes.addLandmark(0, 0, 0, 'a hidden path', 1);
  await drawHexes();
  check(diamond(), 'a landmark without an icon shows the diamond');
  hexes.setMarker(0, 0, 0, 'none');
  await drawHexes();
  check(!diamond(), '"No icon" shows nothing');
  hexes.setMarker(0, 0, 0, 'grave');
  await drawHexes();
  const shiftClick = () => fire('click', { x: W / 2, y: H / 2 }, { shiftKey: true });
  await shiftClick();
  check(
    !!menu()?.textContent?.includes(
      'Removes its icon, wisps of smoke, a hidden path, entrance to Graveyard. The hex stays.'
    ),
    `the menu says what clearing removes (${menu()?.textContent?.slice(-120)})`
  );
  const menuButton = (match: (b: HTMLElement) => boolean) =>
    ([...menu()!.querySelectorAll('button')] as unknown as HTMLElement[]).find(match)!;
  await click(menuButton((b) => b.getAttribute('title') === 'Clear this hex'));
  check(hexes.get(0, 0, 0)!.landmarks.length === 2, 'one click clears nothing yet');
  await act(() => new Promise<void>((r) => setTimeout(r, 550)));
  await click(menuButton((b) => b.textContent === 'Clear?'));
  const cleared = hexes.get(0, 0, 0)!;
  check(
    !menu() && cleared.landmarks.length === 0 && cleared.marker === null,
    'the second one clears the hex and closes the menu'
  );
  check(cleared.terrain === 'farmland', 'the hex itself stays');
  await drawHexes();
  check(!diamond(), 'and nothing is drawn on it');
  await shiftClick();
  check(!menu()!.textContent!.includes('Clear this hex'), 'an empty hex offers no clearing');
  await click(window.document.querySelector('[data-panel-dropdown]') as unknown as HTMLElement);

  // Gaps: right-click sets one, Shift+drag more of the same
  const start = { x: 20, y: 20 };
  const end = { x: 20 + 32 * 1.5 * 3 * mapViews.zoom('hex', 'tester:hex'), y: 20 };
  const own = () =>
    hexes
      .cellsByHand(0)
      .map((c) => `${c.q},${c.r} ${c.terrain}`)
      .sort()
      .join('; ');
  const shiftDrag = async () => {
    await fire('mousedown', start, { shiftKey: true });
    await fire('mousemove', end, { shiftKey: true, buttons: 1 });
    await fire('mouseup', end, { shiftKey: true });
    await fire('click', end, { shiftKey: true });
  };
  await fire('contextmenu', start, { button: 2 });
  check(!menu()!.textContent!.includes('Whole gap'), 'an open gap cannot be filled whole');
  await click(menuButton((b) => b.textContent === 'Water'));
  check(!menu() && /^-?\d+,-?\d+ water$/.test(own()), `one hex is set (${own()})`);
  await drawHexes();
  await shiftDrag();
  const set = hexes.cellsByHand(0).length;
  check(set >= 4 && !menu(), `a quick drag leaves no hex out and opens no menu (${own()})`);
  await fire('contextmenu', start, { button: 2 });
  await click(menuButton((b) => b.textContent === 'Back to a gap'));
  check(hexes.cellsByHand(0).length === set - 1, 'one is taken back');
  check(hexes.size === 1, 'none became a cell of the map');

  // The wheel: what is under the mouse stays there, far out and back in
  const wheel = (deltaY: number, times: number) =>
    act(async () => {
      for (let i = 0; i < times; i++) {
        const e = mouseEvent('wheel', far.x, far.y);
        Object.defineProperty(e, 'deltaY', { value: deltaY });
        canvas().dispatchEvent(e);
      }
    });
  const far = { x: W - 30, y: H - 30 };
  const pointedAt = async () => {
    hexes.setByHand(0, hexes.cellsByHand(0), null);
    await fire('contextmenu', far, { button: 2 });
    await click(menuButton((b) => b.textContent === 'Water'));
    return own();
  };
  const was = await pointedAt();
  // A drag slides the sheet; a long one gets a new sheet
  const sheetDraws = () => {
    const at = canvas()
      .recording!.ops.filter((o) => o[0] === 'drawImage')
      .pop()!;
    const ops = (at[1] as RecordedCanvas).recording!.ops;
    return { n: ops.filter((o) => o[0] === 'translate').length, x: at[2] as number };
  };
  const still = sheetDraws();
  await drag(40, 0);
  const moved = sheetDraws();
  check(
    moved.n === still.n && moved.x === still.x + 40,
    `slid (${JSON.stringify([still, moved])})`
  );
  await drag(-40, 0);
  for (let i = 0; i < 4; i++) await drag(0, 100);
  check(sheetDraws().n === still.n + 2, `drawn anew when the view left it (${sheetDraws().n})`);
  for (let i = 0; i < 4; i++) await drag(0, -100);
  await wheel(-100, 5);
  const now = await pointedAt();
  check(was === now && was !== '', `zoomed in on the hex under the mouse (${was}, ${now})`);
  await wheel(100, 40);
  check(mapViews.zoom('hex', 'tester:hex') === WORLD_MIN_ZOOM, 'far out, and no further');
  await fire('contextmenu', { x: W / 2, y: H / 2 }, { button: 2 });
  check(Math.abs(mapViews.pan('tester:hex', '0,0')!.x) < W / 2 / WORLD_MIN_ZOOM, 'map in view');
  mapViews.setZoom('hex', 'tester:hex', 1); // (the next run starts there)

  // A right-button drag moves the map and goes nowhere
  hexWalks.length = 0;
  await click(window.document.querySelector('[data-panel-dropdown]') as unknown as HTMLElement);
  const mid = { x: W / 2, y: H / 2 };
  await fire('mousedown', mid, { button: 2 });
  await fire('mousemove', { x: mid.x + 6, y: mid.y }, { buttons: 2 });
  await fire('mouseup', { x: mid.x + 6, y: mid.y }, { button: 2 });
  await fire('contextmenu', { x: mid.x + 6, y: mid.y }, { button: 2 });
  check(hexWalks.length === 0 && !menu(), `a right-drag starts no walk (${hexWalks})`);
  await act(async () => hexRoot.unmount());
  hexBox.remove();
}

await run(false);
await run(true);
if (failures > 0) {
  console.error(`${failures} of ${checks} checks failed`);
  process.exit(1);
}
console.log(
  `PASS — ${checks} checks: the town map draws, hit-tests and centers on the display layout, re-centers only on real changes, and Auto follows townActive`
);
