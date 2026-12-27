/**
 * TownMapCanvas — HTML5 Canvas room-graph renderer for the town mapper.
 *
 * Matches the hex map's "Explorer's Chart" look: dark background, parchment
 * room boxes, gold current-room glow. Shows ONE floor at a time; stair
 * glyphs (▲▼) mark rooms with up/down exits. Cardinal links draw as solid
 * corridors, diagonal shortcuts as thin lines, doors as amber ticks across
 * the link. Right-click a room to auto-walk there (BFS over learned links,
 * one confirmed step at a time — floors included; a room of another town:
 * a trip over the world map). A room that leads out to the hexes has the hex
 * itself beside it, in its terrain's color: a click on either shows it on the
 * world map, a right-click on the hex goes there.
 *
 * Everything is placed on the DISPLAY layout (townDisplayLayout.ts): the
 * store's grid with collision-stretch gaps compacted, for presentation
 * only, or the player's own arrangement once they edited it. Drawing,
 * hit-testing, centering, search focus and the walk overlay all read that
 * one layout, so what you click is what you see.
 *
 * Edit mode (the map editor, `editing`): drag a room, or the selected
 * rooms, onto other squares; drop a copy onto the room it copies to merge
 * them (dragging a selection, the room under the pointer merges alone);
 * drag a box on empty space to select (Ctrl or Shift adds to the
 * selection; the middle or right button pans); right-click to delete; arrow keys nudge, Ctrl+Z undoes a move (per town, this session).
 * Rooms nothing leads into that copy a reachable room are outlined in red.
 * Moves change the drawing only (Town.layout); merges and deletes change
 * the map itself and are final. Editor drags run on pointer capture, so
 * crossing the edit bar or an overlay button doesn't drop them; panning,
 * hover and right-click walking stay on mouse events, as outside the editor.
 */

import { useRef, useEffect, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMapContext } from '../contexts/MapContext';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { PopoverMenu } from './PopoverMenu';
import { MudButton } from './shared';
import {
  dropTarget,
  isMapEditorKey,
  peekUndo,
  planMove,
  pushUndo,
  restoredLayout,
  roomsInBox,
  takeUndo,
  type LayoutUndoStacks,
  type MergeDoubt,
} from '../lib/townMapEdit';
import { focusCommandInput } from '../lib/commandFocus';
import { ROOM_LABEL_MAX, roomTitle, type TownRoom } from '../lib/townMap';
import { TOWN_REVERSE, type TownDir } from '../lib/townParser';
import type { WayOut } from '../lib/townDoorways';
import type { PortalEnd } from '../lib/mapReaders';
import { TERRAIN_NAMES } from '../lib/hexTerrainPatterns';
import {
  createTownDisplayLayoutCache,
  doorTick,
  linkHasDoor,
  linkPolyline,
  linkShape,
  stairJumpTarget,
  type DisplayCell,
  type ManualLayout,
  type Point,
} from '../lib/townDisplayLayout';
import { ROOM_ICON_TYPES, classifyRoomIcon } from '../lib/mapMarkers';
import type { HexPos } from '../lib/hexMap';
import { hexCorners } from '../lib/hexUtils';
import {
  MAP_BG,
  PLAYER_COLOR,
  strokeRoute,
  TERRAIN_FILL,
  tracePath,
  WAY_OUT_COLOR,
} from '../lib/mapDraw';
import { mapViews, wheelZoom } from '../lib/mapViews';
import { roomLabels } from '../lib/townLabels';
import { BOX_COLORS, describeBox } from '../lib/demonBoxes';
import { glyphColor, paintMarkerGlyph } from '../lib/mapGlyphs';
import { MarkerPicker } from './MarkerPicker';
import { NameInput } from './NameInput';
import { useLookAhead } from '../hooks/useLookAhead';

// ---------------------------------------------------------------------------
// Design tokens (shared vocabulary with MapCanvas)
// ---------------------------------------------------------------------------

/** Grid pitch — distance between room centers */
const CELL = 46;
/** Room box half-size */
const ROOM_HALF = 14;
const BG_COLOR = MAP_BG;
const GRID_COLOR = 'rgba(80, 70, 55, 0.12)';
const ROOM_FILL = 'rgba(120, 110, 85, 0.32)';
const ROOM_STROKE = 'rgba(170, 155, 125, 0.55)';
const ROOM_FILL_OUTDOOR = 'rgba(100, 115, 70, 0.30)';
const LINK_COLOR = 'rgba(150, 135, 110, 0.45)';
const LINK_DIAG_COLOR = 'rgba(150, 135, 110, 0.45)';
const DOOR_COLOR = '#e8a849';
const STAIR_COLOR = 'rgba(200, 185, 160, 0.9)';
const titleOf = (room: TownRoom | undefined): string => (room ? roomTitle(room) : '');
const NAMED_COLOR = 'rgba(160, 120, 200, 0.9)';
/** The demon boxes (demonBoxes.ts) */
const BOX_FILL = { blue: '#5b9dff', green: '#4fc96b' } as const;
const LABEL_COLOR = '#c8b9a0';
const LABEL_FONT = '9px "Courier New", monospace';
const LABEL_LINE = 9;
/** Clear space kept between east-west neighbours' labels */
const LABEL_GAP = 6;
/** Widest label for a room with no east/west neighbour */
const LABEL_MAX_W = 2 * CELL - 6;
/** Edit mode: selection, rooms that look like copies, a drop that merges */
const SELECT_COLOR = 'rgb(70, 180, 210)';
const SELECT_FILL = 'rgba(70, 180, 210, 0.08)';
const COPY_COLOR = 'rgba(225, 95, 85, 0.9)';
const MERGE_COLOR = 'rgb(110, 200, 120)';
/** A press that moves less than this (px) is a click, not a drag */
const CLICK_SLOP = 4;
/** Layout moves kept for Ctrl+Z (per town, this session) */
const UNDO_MAX = 50;
/** How long a click waits for a second one, where a double-click means
 *  something else (ms) */
const SECOND_CLICK_MS = 250;
/**
 * Ctrl+Z history by town, for the whole session: browsing another town,
 * full screen and closing the panel all remount or re-key the canvas, and
 * none of them is a reason to forget a move. Keyed by the town object
 * (getTownKey), so another character's town with the same id never
 * shares it.
 */
const undoStacks: LayoutUndoStacks = new WeakMap();
const EDIT_HINT = 'Drag a room to move it, or a box around several. Right-click one for more.';
const EDIT_HELP =
  'Drag a room to move it. Drag across empty space to select several, then drag one to move them all. Drop a copy onto the room it copies to merge them. Right-drag moves the map. Right-click a room for more. Arrow keys nudge, Ctrl+Z undoes a move, Esc ends.';
const CANT_UNDO = "That can't be undone.";
/** Said before a merge the map itself speaks against */
const MERGE_DOUBTS: Record<MergeDoubt, string> = {
  neighbors:
    'The map has them leading into each other, so they may be two real rooms side by side. Merge only if you know they are one.',
  differ:
    'Their exits, description or room number differ on the map. Merge only if you know they are one.',
  mapped:
    'The rooms around them do not line up, so only these two merge. On a street of look-alike rooms, make sure this is the right one.',
};
const NO_ROOMS: ReadonlySet<number> = new Set();
const ARROW_STEP: Partial<Record<string, [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** A room drag or box selection under way (edit mode) */
type EditDrag =
  | {
      kind: 'room';
      /** The rooms that move: the selection, or the room grabbed */
      ids: ReadonlySet<number>;
      /** The room under the pointer at the press */
      grabbed: number;
      ctrl: boolean;
      startX: number;
      startY: number;
      startCell: { x: number; y: number };
      dx: number;
      dy: number;
      moved: boolean;
    }
  | {
      kind: 'box';
      from: Point;
      to: Point;
      /** Added to what is selected already (Ctrl or Shift) */
      add: boolean;
      startX: number;
      startY: number;
      moved: boolean;
    };

const DIR_LABELS: Record<TownDir, string> = {
  n: 'north',
  s: 'south',
  e: 'east',
  w: 'west',
  u: 'up',
  d: 'down',
  ne: 'northeast',
  nw: 'northwest',
  se: 'southeast',
  sw: 'southwest',
};

interface TownMapCanvasProps {
  width: number;
  height: number;
  /** Town being displayed (may differ from the player's town when browsing) */
  townId: number;
  /** Floor (z) being displayed */
  floor: number;
  showLabels: boolean;
  onWalkTo?: (roomId: number) => void;
  /** Search focus: pan to and highlight this room (nonce retriggers), and
   *  mark the others of its name */
  focus?: {
    roomId: number;
    nonce: number;
    others?: readonly number[];
    /** Ring it where it is: it was tapped (the phone) */
    stay?: boolean;
  } | null;
  /** Double-clicking a stair room asks the panel to show the floor its
   *  staircase leads to (the canvas then centers on the arrival room).
   *  Returns whether the panel switched to that floor. */
  onStairJump?: (floor: number) => boolean;
  /** Double-clicking a portal room asks for the room its portal leads to
   *  (one with several: picked from a menu) */
  onPortal?: (end: PortalEnd) => void;
  /** Clicking a room that leads outside, or the hex beside it, asks for the
   *  world map there */
  onShowHex?: (hex: HexPos) => void;
  /** Right-clicking that hex: go there */
  onWalkToHex?: (hex: HexPos) => void;
  /** The map editor is on (see the header) */
  editing?: boolean;
  /** The editor's Done button / Esc with nothing selected */
  onEditDone?: () => void;
}

/** Where the player may be typing (keys are never taken from it) */
function isTextBox(el: Element | null): boolean {
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
}

export function TownMapCanvas({
  width,
  height,
  townId,
  floor,
  showLabels,
  onWalkTo,
  focus = null,
  onStairJump,
  onPortal,
  onShowHex,
  onWalkToHex,
  editing = false,
  onEditDone,
}: TownMapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const {
    town,
    townActive,
    townWalking,
    traveling,
    centerVersion,
    mapOwner,
    getTownRooms,
    setRoomIcon,
    setRoomLabel,
    forgetBoxes,
    getTownLayout,
    getTownKey,
    setTownLayout,
    getWaysOut,
    getPortalsFrom,
    getUnreachableCopies,
    planRoomMerge,
    mergeRooms,
    deleteRooms,
  } = useMapContext();
  /** This town and floor among the remembered views (lib/mapViews.ts) */
  const zoomKey = `${mapOwner}:t${townId}`;
  const viewKey = `${zoomKey}:f${floor}`;
  /** Is the displayed town the one the player is (last) in? */
  const isPlayerTown = town !== null && town.id === townId;
  /** What a right-click does: a walk in town, or a trip there first */
  const goHere = isPlayerTown && townActive ? 'walk here' : 'travel here';

  // Display layout, memoized per town on its layout signature: recomputed
  // only when a room is added or moved or a link changes — not on every
  // sync (two per room block, plus every survey). Callbacks and effects
  // read this render's snapshot through viewRef.
  const [layoutFor] = useState(() => createTownDisplayLayoutCache());
  const rooms = getTownRooms(townId);
  const manual = getTownLayout(townId);
  const layout = layoutFor(townId, rooms, manual);
  const outs = getWaysOut(townId);
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const viewRef = useRef({ rooms, byId, layout, outs });
  viewRef.current = { rooms, byId, layout, outs };
  /** The hexes beside the rooms, as last drawn */
  const tilesRef = useRef<HexTile[]>([]);
  /** Over something a click opens */
  const [overOut, setOverOut] = useState(false);

  // The player as primitives: the `town` summary is a fresh object on every
  // sync, so effects keyed on it fired on every room block and survey.
  const pTown = town?.id ?? null;
  const pRoom = town?.roomId ?? null;
  const pFloor = town?.floor ?? null;
  const pCell = pTown === townId && pRoom !== null ? layout.pos(pRoom) : undefined;
  const pX = pCell?.x ?? null;
  const pY = pCell?.y ?? null;
  const playerRef = useRef({ pTown, pRoom, pFloor });
  playerRef.current = { pTown, pRoom, pFloor };
  /** Where a stair double-click wants the next floor switch centered */
  const pendingCenterRef = useRef<{ townId: number; z: number; cell: DisplayCell } | null>(null);

  // Shift+click room icon picker (portal popover at viewport coords)
  const [picker, setPicker] = useState<{
    x: number;
    y: number;
    /** The room as it was, and its town: another may come on show meanwhile */
    townId: number;
    room: TownRoom;
  } | null>(null);

  // Pan/zoom state
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const dragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(
    null
  );
  /** The right button dragged the map: its release opens no menu */
  const pannedRef = useRef(false);
  /** Where the button went down (a click that moved is a drag) */
  const pressRef = useRef<Point | null>(null);
  /** A click that waits for a second one */
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(clickTimerRef.current), []);
  /** Where the double-clicked room's portals lead, to pick from */
  const [portals, setPortals] = useState<{ x: number; y: number; ends: PortalEnd[] } | null>(null);
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    room: TownRoom;
    /** The hex beside it is meant */
    tile?: HexTile;
  } | null>(null);
  const animFrameRef = useRef<number>(0);
  /** Measured label widths — one fixed font, so reusable across frames */
  const labelWidthsRef = useRef(new Map<string, number>());
  const hoverRef = useRef<{
    key: number | null;
    shownKey: number | null;
    timer: ReturnType<typeof setTimeout> | null;
  }>({ key: null, shownKey: null, timer: null });

  const cancelHover = useCallback((hide: boolean) => {
    const h = hoverRef.current;
    if (h.timer) {
      clearTimeout(h.timer);
      h.timer = null;
    }
    h.key = null;
    if (hide) {
      h.shownKey = null;
      setTooltip(null);
    }
  }, []);

  useEffect(() => () => cancelHover(false), [cancelHover]);

  const [, setRedraw] = useState(0);
  const requestRedraw = useCallback(() => setRedraw((v) => v + 1), []);

  // -------------------------------------------------------------------------
  // Edit mode state
  // -------------------------------------------------------------------------

  const [selected, setSelected] = useState<ReadonlySet<number>>(NO_ROOMS);
  const editDragRef = useRef<EditDrag | null>(null);
  /** The last press ended as a drag that moved rooms (no double-click) */
  const droppedRef = useRef(false);
  /** Re-render when this town's Ctrl+Z history changes (undoStacks) */
  const [, setUndoVersion] = useState(0);
  /** Right-click menu on a room (edit mode) */
  const [menu, setMenu] = useState<{ x: number; y: number; roomId: number } | null>(null);
  /** A copy dropped onto its twin, waiting for the player's yes */
  const [mergeAsk, setMergeAsk] = useState<{
    x: number;
    y: number;
    dupId: number;
    keepId: number;
    count: number;
    /** Other selected rooms were dragged along; they stay where they were */
    alone: boolean;
    /** One of the two is outlined as a likely copy (else the player may
     *  just have dropped a room on a same-named one while arranging) */
    copy: boolean;
    /** Why the map holds them for two rooms (see planHandMerge) */
    doubt: MergeDoubt | null;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = useCallback((text: string) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setNotice(text);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 5000);
  }, []);
  useEffect(
    () => () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    },
    []
  );

  /** Keys back to the editor (arrows, Ctrl+Z, Esc) after a button or menu
   *  took the focus: Esc on the page would close the whole map panel */
  const focusCanvas = useCallback(() => canvasRef.current?.focus({ preventScroll: true }), []);
  /** focusCanvas for changes the player may not have made here (a floor or
   *  town switch can be their character walking): never out of a text box,
   *  where they may be typing commands */
  const claimKeys = useCallback(() => {
    if (!isTextBox(document.activeElement)) focusCanvas();
  }, [focusCanvas]);

  // Another town or floor, or leaving edit mode, starts the selection over
  useEffect(() => {
    setSelected(NO_ROOMS);
    setMenu(null);
    setMergeAsk(null);
    editDragRef.current = null;
  }, [townId, floor, editing]);
  // Editing takes the keys (also after a floor or town switch from the
  // panel's buttons). Done editing (Esc, Done, the toggle): they go back to
  // the command box, not to a canvas or a button that no longer takes them,
  // where typed commands went nowhere. Never out of another text box.
  const wasEditingRef = useRef(false);
  useEffect(() => {
    if (editing) claimKeys();
    else if (wasEditingRef.current) {
      if (document.activeElement === canvasRef.current) canvasRef.current?.blur();
      if (!isTextBox(document.activeElement)) focusCommandInput();
    }
    wasEditingRef.current = editing;
  }, [editing, townId, floor, claimKeys]);

  // A menu or merge question whose room went (the mapper merged or deleted
  // it meanwhile) closes, or it would keep eating every key
  const menuGone = menu !== null && !byId.has(menu.roomId);
  const askGone = mergeAsk !== null && (!byId.has(mergeAsk.dupId) || !byId.has(mergeAsk.keepId));
  useEffect(() => {
    if (!menuGone && !askGone) return;
    if (menuGone) setMenu(null);
    if (askGone) {
      setMergeAsk(null);
      flash('The rooms changed meanwhile: nothing merged.');
    }
    claimKeys();
  }, [menuGone, askGone, flash, claimKeys]);

  /** Rooms that look like copies (outlined while editing) */
  const copies = editing ? getUnreachableCopies(townId) : NO_ROOMS;
  /** The rooms of `ids` that still exist on the displayed floor */
  const selectedHere = useCallback(
    (ids: ReadonlySet<number>) => {
      const index = viewRef.current.byId;
      return new Set([...ids].filter((id) => index.get(id)?.z === floor));
    },
    [floor]
  );

  /** Save a new arrangement, remembering the old one for Ctrl+Z (`what`
   *  and `z` name the change in the notice after an undo) */
  const commitLayout = useCallback(
    (next: ManualLayout | null, what: string, z: number | null) => {
      const key = getTownKey(townId);
      if (key) {
        pushUndo(undoStacks, key, { layout: getTownLayout(townId), what, floor: z }, UNDO_MAX);
      }
      setUndoVersion((v) => v + 1);
      setTownLayout(townId, next);
    },
    [townId, getTownKey, getTownLayout, setTownLayout]
  );

  const undo = useCallback(() => {
    const key = getTownKey(townId);
    const step = key ? takeUndo(undoStacks, key) : null;
    setUndoVersion((v) => v + 1);
    if (!step) {
      flash('Nothing to undo here. Ctrl+Z undoes moves, not merges or deletes.');
      return;
    }
    // (Not the rooms the mapper re-placed since: they stay where it put them)
    setTownLayout(townId, restoredLayout(step.layout, getTownLayout(townId)));
    const elsewhere = step.floor !== null && step.floor !== floor;
    flash(`Undid ${step.what}${elsewhere ? ` on F${step.floor} (another floor)` : ''}.`);
  }, [townId, floor, getTownKey, getTownLayout, setTownLayout, flash]);

  /**
   * What dropping room `grabbed` (dragged with `ids`) by (dx, dy) onto a
   * room of its name would do: null when it lands on no such room;
   * else the rooms the merge folds, and why the map doubts it, if it does
   * (see planHandMerge).
   */
  const dropMerge = useCallback(
    (ids: ReadonlySet<number>, grabbed: number, dx: number, dy: number) => {
      const { byId: index, layout: lay } = viewRef.current;
      const dup = index.get(grabbed);
      const keepId = dup ? dropTarget(lay, dup, ids, dx, dy) : null;
      const keep = keepId === null ? undefined : index.get(keepId);
      if (!dup || !keep || dup.name !== keep.name) return null;
      const merge = planRoomMerge(townId, dup.id, keep.id);
      return merge && { dup, keep, ...merge };
    },
    [townId, planRoomMerge]
  );

  /**
   * Move rooms by whole squares. Onto another room: the room under the
   * pointer (`drop`; never a key nudge) dropped on a room of its name asks
   * to merge it, alone if others were dragged along; anything else is
   * refused, since two rooms never share a square.
   */
  const moveRooms = useCallback(
    (
      ids: ReadonlySet<number>,
      dx: number,
      dy: number,
      drop: { x: number; y: number; grabbed: number } | null
    ) => {
      if (ids.size === 0 || (dx === 0 && dy === 0)) return;
      const { rooms: all, byId: index, layout: lay } = viewRef.current;
      const plan = planMove(all, lay, ids, dx, dy);
      if (plan.blockedBy === null) {
        const only = ids.size === 1 ? index.get([...ids][0]) : undefined;
        commitLayout(plan.layout, only ? `moving ${only.name}` : `moving ${ids.size} rooms`, floor);
        return;
      }
      const offer = drop ? dropMerge(ids, drop.grabbed, dx, dy) : null;
      if (drop && offer) {
        const likely = getUnreachableCopies(townId);
        setMergeAsk({
          x: drop.x,
          y: drop.y,
          dupId: offer.dup.id,
          keepId: offer.keep.id,
          count: offer.count,
          alone: ids.size > 1,
          copy: likely.has(offer.dup.id) || likely.has(offer.keep.id),
          doubt: offer.doubt,
        });
        return;
      }
      const keep = index.get(plan.blockedBy);
      flash(`${keep?.name ?? 'Another room'} is in the way: two rooms can't share a square.`);
    },
    [floor, townId, commitLayout, dropMerge, flash, getUnreachableCopies]
  );

  const closeMergeAsk = useCallback(() => {
    setMergeAsk(null);
    focusCanvas();
  }, [focusCanvas]);

  const confirmMerge = useCallback(() => {
    if (!mergeAsk) return;
    const folded = mergeRooms(townId, mergeAsk.dupId, mergeAsk.keepId);
    closeMergeAsk();
    // The rest of a selection stays selected, ready for the next copy
    setSelected((prev) => {
      const next = new Set(prev);
      next.delete(mergeAsk.dupId);
      return next;
    });
    flash(
      folded > 1
        ? `Merged ${folded} copied rooms into their originals. ${CANT_UNDO}`
        : folded === 1
          ? `Merged the copy into its original. ${CANT_UNDO}`
          : 'The rooms changed meanwhile: nothing merged.'
    );
  }, [mergeAsk, mergeRooms, townId, flash, closeMergeAsk]);

  const centerOn = useCallback(
    (cell: DisplayCell) => {
      panRef.current = { x: -cell.x * CELL, y: -cell.y * CELL };
      requestRedraw();
    },
    [requestRedraw]
  );

  /** Where the player stands on the shown floor, for the remembered views */
  const playerAt = pTown === townId && pFloor === floor && pRoom !== null ? `r${pRoom}` : null;
  const playerAtRef = useRef(playerAt);
  playerAtRef.current = playerAt;

  // Follow the player on REAL changes only: their room, floor or town, the
  // display cell of their room (a layout change can move it), or the center
  // button (same trigger discipline as the hex canvas). Depending on the
  // `town` object snapped the view back — undoing any pan — on every room
  // block, survey, icon pick and rename. Browsing another floor of the
  // player's town doesn't follow. While editing, the player's room moving
  // on the drawing is the editor's own doing (a drag, a nudge, an undo):
  // only the room, floor, town or center button count then, and turning
  // the editor on or off is no reason to jump either.
  const lookingAhead = useLookAhead(!!(townWalking || traveling), centerVersion);
  const followRef = useRef<{ key: string; x: number | null; y: number | null } | null>(null);
  useEffect(() => {
    const key = `${pTown}:${pRoom}:${pFloor}:${townId}:${floor}:${centerVersion}`;
    const last = followRef.current;
    followRef.current = { key, x: pX, y: pY };
    if (pTown !== townId || floor !== pFloor || pX === null || pY === null) return;
    if (last?.key === key && (editing || (last.x === pX && last.y === pY))) return;
    if (last && (dragRef.current || lookingAhead())) return;
    // (Just built, the effect below may bring back where it was left)
    if (last) mapViews.clearPan(viewKey);
    centerOn({ x: pX, y: pY });
  }, [
    pTown,
    pRoom,
    pFloor,
    pX,
    pY,
    townId,
    floor,
    centerVersion,
    centerOn,
    editing,
    viewKey,
    lookingAhead,
  ]);

  useEffect(() => {
    zoomRef.current = mapViews.zoom('town', zoomKey);
    requestRedraw();
  }, [zoomKey, requestRedraw]);

  // Showing another floor or town re-centers once: on the room a
  // double-clicked staircase leads to, else where the player left it (if
  // they haven't moved on that floor since), else on the player when it's their
  // floor of their town, else on the displayed floor's centroid.
  useEffect(() => {
    const { rooms: all, layout: lay } = viewRef.current;
    const player = playerRef.current;
    const pending = pendingCenterRef.current;
    pendingCenterRef.current = null;
    if (pending && pending.townId === townId && pending.z === floor) {
      centerOn(pending.cell);
      return;
    }
    const saved = mapViews.pan(viewKey, playerAtRef.current);
    if (saved) {
      panRef.current = saved;
      requestRedraw();
      return;
    }
    const playerCell =
      player.pTown === townId && player.pFloor === floor && player.pRoom !== null
        ? lay.pos(player.pRoom)
        : undefined;
    if (playerCell) {
      centerOn(playerCell);
      return;
    }
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const r of all) {
      const cell = r.z === floor ? lay.pos(r.id) : undefined;
      if (!cell) continue;
      sx += cell.x;
      sy += cell.y;
      n++;
    }
    if (n > 0) centerOn({ x: sx / n, y: sy / n });
  }, [floor, townId, centerOn, viewKey, requestRedraw]);

  // Search focus: pan straight to the room. Declared after the floor
  // effect on purpose: a match on another floor switches floors in the same
  // render, and the room must win over that floor's centroid.
  useEffect(() => {
    if (!focus || focus.stay) return;
    const cell = viewRef.current.layout.pos(focus.roomId);
    if (cell) centerOn(cell);
  }, [focus, centerOn]);

  /** The selection a box makes if it ends here */
  const boxSelection = useCallback(
    (box: Extract<EditDrag, { kind: 'box' }>): ReadonlySet<number> => {
      const { rooms: all, layout: lay } = viewRef.current;
      const boxed = box.moved
        ? roomsInBox(
            all,
            lay,
            floor,
            { x: box.from.x / CELL, y: box.from.y / CELL },
            { x: box.to.x / CELL, y: box.to.y / CELL }
          )
        : NO_ROOMS;
      return box.add ? new Set([...selected, ...boxed]) : boxed;
    },
    [floor, selected]
  );

  // Draw
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const zoom = zoomRef.current;
    const pan = panRef.current;
    const centerX = width / 2 + pan.x * zoom;
    const centerY = height / 2 + pan.y * zoom;

    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, width, height);
    drawBackgroundGrid(ctx, width, height, centerX, centerY, zoom);

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.scale(zoom, zoom);

    /** Display cell of a room (its store cell only if the layout lacks it) */
    const cellOf = (room: TownRoom): DisplayCell => layout.pos(room.id) ?? room;
    /** Pixel center of a room on the display grid */
    const at = (room: TownRoom): Point => {
      const cell = cellOf(room);
      return { x: cell.x * CELL, y: cell.y * CELL };
    };
    const occupied = (x: number, y: number) => layout.roomAt(x, y, floor) !== undefined;
    const floorRooms = rooms.filter((r) => r.z === floor);

    // Links first (under the room boxes). Draw each once (id order).
    for (const room of floorRooms) {
      for (const [dir, destId] of Object.entries(room.links) as [TownDir, number][]) {
        if (dir === 'u' || dir === 'd') continue; // stairs render as glyphs
        const dest = byId.get(destId);
        if (!dest || dest.z !== floor) continue;
        if (dest.id < room.id && dest.links[TOWN_REVERSE[dir]] === room.id) continue; // drawn already
        const shape = linkShape(cellOf(room), cellOf(dest), dir, occupied);
        drawLink(ctx, at(room), at(dest), dir, shape === 'displaced', linkHasDoor(room, dest, dir));
      }
      for (const destId of Object.values(room.namedLinks)) {
        const dest = byId.get(destId);
        if (!dest || dest.z !== floor) continue;
        drawNamedLink(ctx, at(room), at(dest));
      }
    }

    // Room boxes
    for (const room of floorRooms) {
      drawRoom(ctx, room, at(room), outs.has(room.id));
    }
    /** Rooms whose way out is where their label goes, and how far down that is */
    const arrowBelow = new Map<number, number>();
    tilesRef.current = [];
    for (const room of floorRooms) {
      const way = outs.get(room.id);
      if (!way) continue;
      const cell = cellOf(room);
      const taken = (v: Point) => occupied(cell.x + v.x, cell.y + v.y);
      const side = arrowSide(room, way.cmd, taken);
      if (!side) continue;
      const small = taken(gridStep(side.dir));
      if (side.dir.startsWith('s')) arrowBelow.set(room.id, small ? 17 : 24);
      tilesRef.current.push(drawWayOut(ctx, at(room), side, small, room.id, way.hexes[0]));
    }

    // Labels, trimmed to a measured width wherever an east/west neighbour
    // would otherwise overlap (the full name stays in the tooltip)
    if (showLabels && zoom >= 0.7) {
      ctx.font = LABEL_FONT;
      ctx.fillStyle = LABEL_COLOR;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const widths = labelWidthsRef.current;
      const measure = (text: string) => {
        let w = widths.get(text);
        if (w === undefined) {
          w = ctx.measureText(text).width;
          widths.set(text, w);
        }
        return w;
      };
      // (An arrow out below a room is where its name goes)
      const labels = roomLabels(
        floorRooms,
        layout,
        (id) => titleOf(byId.get(id)),
        measure,
        (id) => arrowBelow.has(id),
        { pitch: CELL, gap: LABEL_GAP, maxWidth: LABEL_MAX_W }
      );
      ctx.strokeStyle = BG_COLOR;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      for (const { roomIds, x, y, lines } of labels) {
        const own = byId.get(roomIds[0])?.label;
        const top =
          y * CELL + ROOM_HALF + Math.max(3, ...roomIds.map((id) => arrowBelow.get(id) ?? 0));
        ctx.fillStyle = own ? PLAYER_COLOR : LABEL_COLOR;
        lines.forEach((line, i) => {
          // (A dark rim: a link to the room below runs through it)
          ctx.strokeText(line, x * CELL, top + i * LABEL_LINE);
          ctx.fillText(line, x * CELL, top + i * LABEL_LINE);
        });
      }
    }

    // Active walk route preview — dashed gold line through the remaining
    // rooms plus a dot on each (segments only where both ends share the
    // displayed floor; stairs break the line, the dots carry on).
    if (townWalking && isPlayerTown && pRoom !== null) {
      const pathRooms = [pRoom, ...townWalking.path]
        .map((id) => byId.get(id))
        .filter((r): r is TownRoom => !!r);
      ctx.beginPath();
      for (let i = 0; i < pathRooms.length - 1; i++) {
        if (pathRooms[i].z !== floor || pathRooms[i + 1].z !== floor) continue;
        const a = at(pathRooms[i]);
        const b = at(pathRooms[i + 1]);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      strokeRoute(ctx, 1 / zoom);
      const goal = pathRooms[pathRooms.length - 1];
      if (goal.z === floor && goal.id !== pRoom) {
        const p = at(goal);
        const half = ROOM_HALF + 3;
        ctx.beginPath();
        ctx.roundRect(p.x - half, p.y - half, half * 2, half * 2, 5);
        strokeRoute(ctx, 1 / zoom);
      }
    }

    // Search-focus rings
    if (focus) {
      const ring = (id: number) => {
        const fr = byId.get(id);
        if (!fr || fr.z !== floor) return;
        const p = at(fr);
        const half = ROOM_HALF + 4;
        ctx.strokeRect(p.x - half, p.y - half, half * 2, half * 2);
      };
      ctx.strokeStyle = 'rgb(70, 180, 210)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 2]);
      ring(focus.roomId);
      ctx.globalAlpha = 0.5;
      focus.others?.forEach(ring);
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
    }

    // The player's room (over the route): a rim, so its icon stays clear
    if (isPlayerTown && pRoom !== null) {
      const cur = byId.get(pRoom);
      if (cur && cur.z === floor) drawPlayerRim(ctx, at(cur), zoom);
    }

    if (editing) {
      const ring = (p: Point, half: number) =>
        ctx.strokeRect(p.x - half, p.y - half, half * 2, half * 2);
      // Rooms that look like copies, then the selection
      ctx.strokeStyle = COPY_COLOR;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 2]);
      for (const room of floorRooms) if (copies.has(room.id)) ring(at(room), ROOM_HALF + 4);
      ctx.setLineDash([]);
      ctx.strokeStyle = SELECT_COLOR;
      ctx.lineWidth = 2;
      const drag = editDragRef.current;
      // (While a box is drawn: what letting go would select)
      const marked = drag?.kind === 'box' ? boxSelection(drag) : selected;
      for (const room of floorRooms) if (marked.has(room.id)) ring(at(room), ROOM_HALF + 1.5);

      if (drag?.kind === 'room' && drag.moved) {
        // Where the rooms would land: blue, red where blocked, green on
        // the room under the pointer where it would merge into its twin
        // (the others of a selection then stay put: red)
        const plan = planMove(rooms, layout, drag.ids, drag.dx, drag.dy);
        let color = SELECT_COLOR;
        let merges = false;
        if (plan.blockedBy !== null) {
          const offer = dropMerge(drag.ids, drag.grabbed, drag.dx, drag.dy);
          merges = !!offer;
          color = COPY_COLOR;
        }
        ctx.globalAlpha = 0.55;
        for (const id of drag.ids) {
          const room = byId.get(id);
          const cell = plan.layout.get(id);
          if (!room || !cell || room.z !== floor) continue;
          const p = { x: cell.x * CELL, y: cell.y * CELL };
          ctx.beginPath();
          ctx.roundRect(p.x - ROOM_HALF, p.y - ROOM_HALF, ROOM_HALF * 2, ROOM_HALF * 2, 4);
          ctx.fillStyle = roomFill(room);
          ctx.fill();
          ctx.strokeStyle = merges && id === drag.grabbed ? MERGE_COLOR : color;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else if (drag?.kind === 'box') {
        ctx.strokeStyle = SELECT_COLOR;
        ctx.lineWidth = 1 / zoom;
        ctx.setLineDash([4 / zoom, 3 / zoom]);
        ctx.fillStyle = SELECT_FILL;
        ctx.fillRect(drag.from.x, drag.from.y, drag.to.x - drag.from.x, drag.to.y - drag.from.y);
        ctx.strokeRect(drag.from.x, drag.from.y, drag.to.x - drag.from.x, drag.to.y - drag.from.y);
        ctx.setLineDash([]);
      }
    }

    ctx.restore();
  });

  // -------------------------------------------------------------------------
  // Interaction (mirrors MapCanvas: drag-pan, wheel-zoom, hover, right-click)
  // -------------------------------------------------------------------------

  /** Canvas-world pixel under the pointer (room centers sit at cell × CELL) */
  const worldAt = useCallback((e: { clientX: number; clientY: number }): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const zoom = zoomRef.current;
    const pan = panRef.current;
    return {
      x: (e.clientX - rect.left - rect.width / 2) / zoom - pan.x,
      y: (e.clientY - rect.top - rect.height / 2) / zoom - pan.y,
    };
  }, []);

  const roomAtMouse = useCallback(
    (e: React.MouseEvent): TownRoom | null => {
      const w = worldAt(e);
      if (!w) return null;
      const gx = Math.round(w.x / CELL);
      const gy = Math.round(w.y / CELL);
      if (Math.abs(w.x - gx * CELL) > ROOM_HALF + 4) return null;
      if (Math.abs(w.y - gy * CELL) > ROOM_HALF + 4) return null;
      const { layout: lay, byId: rooms } = viewRef.current;
      const id = lay.roomAt(gx, gy, floor);
      return id === undefined ? null : (rooms.get(id) ?? null);
    },
    [floor, worldAt]
  );

  /** The hex beside a room under the pointer */
  const tileAtMouse = useCallback(
    (e: React.MouseEvent): HexTile | null => {
      const w = editing ? null : worldAt(e);
      if (!w) return null;
      return tilesRef.current.find((t) => Math.hypot(w.x - t.x, w.y - t.y) <= t.size + 2) ?? null;
    },
    [editing, worldAt]
  );

  const scheduleRedraw = useCallback(() => {
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    animFrameRef.current = requestAnimationFrame(() => requestRedraw());
  }, [requestRedraw]);

  /** Drop an editor drag where it started (Esc, a lost pointer, Alt+Tab) */
  const cancelEditDrag = useCallback(() => {
    if (!editDragRef.current) return;
    editDragRef.current = null;
    requestRedraw();
  }, [requestRedraw]);

  // Editor drags (a room or the selection, a Ctrl+box) run on pointer
  // events with the pointer captured: crossing the edit bar or an overlay
  // button keeps the drag, and the release lands here wherever it happens.
  // Everything else (panning, hover, right-click walking) stays on the
  // mouse handlers below, exactly as outside the editor.
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      droppedRef.current = false;
      if (!editing || e.button !== 0) return;
      cancelHover(true);
      // Keys reach the editor (arrows, Ctrl+Z, Esc) while it has focus
      focusCanvas();
      const room = roomAtMouse(e);
      const w = worldAt(e);
      let drag: EditDrag | null = null;
      // (Shift+click stays the icon picker)
      if (room && w && !e.shiftKey) {
        const here = selectedHere(selected);
        let ids: ReadonlySet<number>;
        if (e.ctrlKey) ids = new Set([...here, room.id]);
        else ids = here.has(room.id) ? here : new Set([room.id]);
        drag = {
          kind: 'room',
          ids,
          grabbed: room.id,
          ctrl: e.ctrlKey,
          startX: e.clientX,
          startY: e.clientY,
          startCell: { x: Math.round(w.x / CELL), y: Math.round(w.y / CELL) },
          dx: 0,
          dy: 0,
          moved: false,
        };
      } else if (!room && w) {
        drag = {
          kind: 'box',
          from: w,
          to: w,
          add: e.ctrlKey || e.shiftKey,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
      }
      if (!drag) return;
      editDragRef.current = drag;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is gone already: the next move without the button ends it
      }
    },
    [editing, cancelHover, focusCanvas, roomAtMouse, worldAt, selected, selectedHere]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = editDragRef.current;
      if (!drag) return;
      // The button came up where no release reached us (Alt+Tab, another
      // window): no drag may follow a mouse that isn't held
      if ((e.buttons & 1) === 0) {
        cancelEditDrag();
        return;
      }
      const w = worldAt(e);
      if (!w) return;
      if (
        !drag.moved &&
        Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < CLICK_SLOP
      ) {
        return;
      }
      drag.moved = true;
      if (drag.kind === 'box') {
        drag.to = w;
      } else {
        drag.dx = Math.round(w.x / CELL) - drag.startCell.x;
        drag.dy = Math.round(w.y / CELL) - drag.startCell.y;
      }
      scheduleRedraw();
    },
    [worldAt, scheduleRedraw, cancelEditDrag]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = editDragRef.current;
      if (!drag || e.button !== 0) return;
      editDragRef.current = null;
      if (drag.kind === 'box') {
        // (A mere click on empty space clears the selection)
        setSelected(boxSelection(drag));
      } else if (!drag.moved || (drag.dx === 0 && drag.dy === 0)) {
        // A click (or a wobble that ends on its own square): select the
        // room (Ctrl: add or take it away)
        if (!drag.ctrl) setSelected(new Set([drag.grabbed]));
        else {
          const next = new Set(selected);
          if (next.has(drag.grabbed)) next.delete(drag.grabbed);
          else next.add(drag.grabbed);
          setSelected(next);
        }
      } else {
        droppedRef.current = true;
        moveRooms(drag.ids, drag.dx, drag.dy, {
          x: e.clientX,
          y: e.clientY,
          grabbed: drag.grabbed,
        });
      }
      requestRedraw();
    },
    [selected, boxSelection, moveRooms, requestRedraw]
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      cancelHover(true);
      pressRef.current = { x: e.clientX, y: e.clientY };
      // The editor took this press (handlePointerDown): no pan under it
      if (editDragRef.current) return;
      pannedRef.current = false;
      // The middle button pans; it is not for the webview's autoscroll
      if (e.button === 1) e.preventDefault();
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        panX: panRef.current.x,
        panY: panRef.current.y,
      };
    },
    [cancelHover]
  );

  /** End a pan, remembering where it left the map */
  const handleMouseUp = useCallback(() => {
    const pan = dragRef.current;
    dragRef.current = null;
    if (pan && (pan.panX !== panRef.current.x || pan.panY !== panRef.current.y)) {
      mapViews.setPan(viewKey, panRef.current, playerAtRef.current);
      lookingAhead(true);
    }
  }, [viewKey, lookingAhead]);

  // (An editor drag holds the pointer: it carries on outside the canvas.)
  const handleMouseLeave = useCallback(() => {
    handleMouseUp();
    cancelHover(true);
  }, [handleMouseUp, cancelHover]);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const was = zoomRef.current;
      const zoom = (zoomRef.current = wheelZoom(e, was, 1.1));
      if (e.ctrlKey) {
        // A pinch: what is between the fingers stays there
        const box = e.currentTarget.getBoundingClientRect();
        const by = 1 / zoom - 1 / was;
        const { x, y } = panRef.current;
        panRef.current = {
          x: x + (e.clientX - box.left - box.width / 2) * by,
          y: y + (e.clientY - box.top - box.height / 2) * by,
        };
      }
      mapViews.setZoom('town', zoomKey, zoomRef.current);
      cancelHover(true);
      requestRedraw();
    },
    [requestRedraw, cancelHover, zoomKey]
  );

  const HOVER_DELAY = 800;

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      // An editor drag is under way (handlePointerMove): no pan, no hover
      if (editDragRef.current) return;
      if (dragRef.current) {
        if (
          (e.buttons & 2) !== 0 &&
          Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY) >=
            CLICK_SLOP
        ) {
          pannedRef.current = true;
        }
        const dx = (e.clientX - dragRef.current.startX) / zoomRef.current;
        const dy = (e.clientY - dragRef.current.startY) / zoomRef.current;
        panRef.current = {
          x: dragRef.current.panX + dx,
          y: dragRef.current.panY + dy,
        };
        scheduleRedraw();
        return;
      }

      const canvas = canvasRef.current;
      const { byId: all, outs: ways } = viewRef.current;
      const tile = tileAtMouse(e);
      const room = tile ? all.get(tile.roomId) : roomAtMouse(e);
      setOverOut(!!onShowHex && !editing && !!room && ways.has(room.id));
      if (!canvas || !room) {
        cancelHover(true);
        return;
      }
      const h = hoverRef.current;
      // (The hex beside a room: a number no room has)
      const key = tile ? -1 - room.id : room.id;
      if (h.shownKey === key) return;
      if (h.key === key && h.timer) return;

      cancelHover(true);
      h.key = key;
      // Viewport coords — the tooltip renders through a portal (like the
      // gear menu) so a small pinned panel can't clip it.
      const tipX = e.clientX;
      const tipY = e.clientY;
      h.timer = setTimeout(() => {
        h.timer = null;
        h.shownKey = key;
        setTooltip({ x: tipX, y: tipY, room, tile: tile ?? undefined });
      }, HOVER_DELAY);
    },
    [roomAtMouse, tileAtMouse, onShowHex, editing, cancelHover, scheduleRedraw]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      // A right-click in the middle of a drag is no menu
      if (editDragRef.current) return;
      // Nor is the end of a right-button pan, or a walk
      if (pannedRef.current) {
        pannedRef.current = false;
        return;
      }
      const tile = tileAtMouse(e);
      if (tile) {
        onWalkToHex?.(tile.hex);
        return;
      }
      const room = roomAtMouse(e);
      if (!room) return;
      if (!editing) {
        onWalkTo?.(room.id);
        return;
      }
      // A room outside the selection becomes the selection, as in a file list
      if (!selected.has(room.id)) setSelected(new Set([room.id]));
      setMenu({ x: e.clientX, y: e.clientY, roomId: room.id });
    },
    [roomAtMouse, tileAtMouse, onWalkTo, onWalkToHex, editing, selected]
  );

  /** The rooms a menu action applies to: the selection, if the menu's room is in it */
  const menuTargets = (roomId: number): number[] => {
    const here = selectedHere(selected);
    return here.has(roomId) ? [...here] : [roomId];
  };

  /** Close the room menu, keys back to the editor */
  const closeMenu = useCallback(() => {
    setMenu(null);
    focusCanvas();
  }, [focusCanvas]);

  /** Close the Shift+click icon picker (keys back to the editor, if on) */
  const closePicker = useCallback(() => {
    setPicker(null);
    if (editing) focusCanvas();
  }, [editing, focusCanvas]);

  /** The menu is up only while its room exists (see menuGone) */
  const menuUp = editing && menu !== null && byId.has(menu.roomId);
  const askUp = mergeAsk !== null && !askGone;
  const pickerUp = picker !== null;

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!editing || !isMapEditorKey(e)) return;
      if (menuUp || askUp || pickerUp) {
        // The open menu, question or icon picker takes Esc, closed here so
        // the key goes no further (full screen, the slide-out) and the
        // editor keeps the focus
        if (e.key !== 'Escape') return;
        if (menuUp) closeMenu();
        else if (askUp) closeMergeAsk();
        else closePicker();
      } else if (e.key === 'Escape') {
        if (editDragRef.current) cancelEditDrag();
        else if (selectedHere(selected).size > 0) setSelected(NO_ROOMS);
        else onEditDone?.();
      } else if (e.key.toLowerCase() === 'z') {
        undo();
      } else {
        const step = ARROW_STEP[e.key];
        const ids = selectedHere(selected);
        if (!step || ids.size === 0) return;
        moveRooms(ids, step[0], step[1], null);
      }
      // Handled here: not the command input's, not a panel shortcut
      e.preventDefault();
      e.stopPropagation();
    },
    [
      editing,
      menuUp,
      askUp,
      pickerUp,
      closeMenu,
      closeMergeAsk,
      closePicker,
      selected,
      selectedHere,
      onEditDone,
      undo,
      moveRooms,
      cancelEditDrag,
    ]
  );

  /** What a double-click on a room shows */
  const doubleClickOf = useCallback(
    (room: TownRoom) => {
      const { rooms: all, byId: index } = viewRef.current;
      return {
        // (Not while editing: another town would end it)
        ends: onPortal && !editing ? getPortalsFrom(townId, room.id) : [],
        stairs: onStairJump
          ? stairJumpTarget(room, (id) => index.get(id), new Set(all.map((r) => r.z)))
          : null,
      };
    },
    [onPortal, onStairJump, editing, getPortalsFrom, townId]
  );

  /** A plain click on a way out: the world map there */
  const showOutside = useCallback(
    (e: React.MouseEvent) => {
      const press = pressRef.current;
      if (!onShowHex || editing || e.ctrlKey || e.altKey) return;
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= CLICK_SLOP) return;
      clearTimeout(clickTimerRef.current);
      const tile = tileAtMouse(e);
      const room = tile ? null : roomAtMouse(e);
      const hex = tile?.hex ?? (room && viewRef.current.outs.get(room.id)?.hexes[0]);
      if (!hex) return;
      cancelHover(true);
      const double = room && doubleClickOf(room);
      if (!double || (double.ends.length === 0 && !double.stairs)) onShowHex(hex);
      else if (e.detail < 2) {
        clickTimerRef.current = setTimeout(() => onShowHex(hex), SECOND_CLICK_MS);
      }
    },
    [onShowHex, editing, tileAtMouse, roomAtMouse, cancelHover, doubleClickOf]
  );

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      // Shift+click opens the room icon picker
      if (!e.shiftKey) {
        showOutside(e);
        return;
      }
      const room = roomAtMouse(e);
      if (!room) return;
      setPicker({
        x: e.clientX,
        y: e.clientY,
        townId,
        room,
      });
      cancelHover(true);
    },
    [roomAtMouse, cancelHover, townId, showOutside]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      // A click then a quick drag is a double-click too: a staircase room
      // just dropped there must not jump floors (and drop the selection)
      if (droppedRef.current) return;
      const room = roomAtMouse(e);
      if (!room) return;
      clearTimeout(clickTimerRef.current);
      const { ends, stairs: target } = doubleClickOf(room);
      if (ends.length > 0) {
        cancelHover(true);
        if (ends.length === 1) onPortal?.(ends[0]);
        else setPortals({ x: e.clientX, y: e.clientY, ends });
        return;
      }
      if (!onStairJump) return;
      if (!target) return;
      const { rooms: all, layout: lay } = viewRef.current;
      // Land on the room the staircase leads to. A staircase never taken
      // has no known arrival room: land on the mapped room of that floor
      // nearest the stairs instead. Floors share one grid, so that is
      // usually right above or below them, while the stairs' own cell on
      // the other floor is often empty space.
      let cell = target.roomId !== null ? lay.pos(target.roomId) : undefined;
      const from = lay.pos(room.id);
      if (!cell && from) {
        let best = Infinity;
        for (const r of all) {
          const c = r.z === target.z ? lay.pos(r.id) : undefined;
          if (!c) continue;
          const d = Math.abs(c.x - from.x) + Math.abs(c.y - from.y);
          if (d < best) {
            best = d;
            cell = c;
          }
        }
      }
      cell ??= from;
      // Set before asking, so it is in place for the floor switch however
      // the panel renders it; a jump the panel declines must not leave it
      // behind for some later switch to that floor.
      pendingCenterRef.current = cell ? { townId, z: target.z, cell } : null;
      if (!onStairJump(target.z)) pendingCenterRef.current = null;
    },
    [roomAtMouse, onStairJump, townId, onPortal, doubleClickOf, cancelHover]
  );

  // Edit mode: what the bar and the menu offer
  const copiesHere = editing ? [...copies].filter((id) => byId.get(id)?.z === floor) : [];
  const menuRoom = menuUp && menu ? byId.get(menu.roomId) : undefined;
  const menuIds = menuRoom ? menuTargets(menuRoom.id) : [];
  /** Never the player's room: the map would have nowhere to put them */
  const deletable = menuIds.filter((id) => !(isPlayerTown && id === pRoom));
  const nextUndo = editing ? peekUndo(undoStacks, getTownKey(townId)) : null;
  const menuItem =
    'text-left px-2 py-1 text-text-label hover:bg-bg-primary cursor-pointer transition-colors';

  return (
    <div
      className="relative"
      style={{
        width,
        height,
        cursor: dragRef.current ? 'grabbing' : editing ? 'default' : overOut ? 'pointer' : 'grab',
      }}
    >
      <canvas
        ref={canvasRef}
        tabIndex={editing ? 0 : undefined}
        // App's macro hotkeys leave the editor's own keys alone (isMapEditorKey)
        data-map-editor={editing ? '' : undefined}
        style={{ width, height, display: 'block', outline: 'none' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={cancelEditDrag}
        onLostPointerCapture={cancelEditDrag}
        onBlur={cancelEditDrag}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onWheel={handleWheel}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
      />
      {editing && (
        <div
          className="absolute top-0 inset-x-0 z-30 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-2 py-1 bg-[#171512]/95 border-b border-[#e8a849]/30 text-[9px] font-mono"
          title={EDIT_HELP}
        >
          <span className="shrink-0 font-semibold tracking-[0.12em] text-[#e8a849]">EDITING</span>
          <span className="flex-1" />
          {copiesHere.length > 0 && (
            <MudButton
              size="sm"
              accent="red"
              onClick={() => {
                setSelected(new Set(copiesHere));
                focusCanvas();
              }}
              title={`${copies.size} room${copies.size === 1 ? '' : 's'} nothing on the map leads into, named like a room it does lead to: most likely copies made when the mapper lost track (outlined in red). Click to select the ${copiesHere.length} on this floor. Drop a copy onto the room it copies to merge them (dragging the selection, the room you hold merges alone), or right-click to delete.`}
            >
              Copies {copiesHere.length}
            </MudButton>
          )}
          <MudButton
            size="sm"
            variant="ghost"
            disabled={!nextUndo}
            onClick={() => {
              undo();
              focusCanvas();
            }}
            title={
              nextUndo
                ? `Undo ${nextUndo.what} (Ctrl+Z)`
                : 'Nothing to undo (Ctrl+Z undoes moves, not merges or deletes)'
            }
          >
            Undo
          </MudButton>
          {manual && (
            <ConfirmDeleteButton
              variant="fixed"
              className="w-auto! px-1.5 whitespace-nowrap"
              icon="Reset layout"
              confirmText="Throw away your arrangement?"
              title="Throw away how you arranged this whole town and go back to the automatic drawing"
              onDelete={() => {
                commitLayout(null, 'Reset layout', null);
                focusCanvas();
              }}
            />
          )}
          <MudButton size="sm" onClick={onEditDone} title="Stop editing (Esc)">
            Done
          </MudButton>
          {/* (A line of its own: beside the buttons there is room for two words) */}
          <span className="basis-full leading-snug text-[10px] text-text-label">
            {notice ?? EDIT_HINT}
          </span>
        </div>
      )}
      {menu && menuRoom && (
        <PopoverMenu
          x={menu.x}
          y={menu.y}
          onClose={closeMenu}
          className="flex flex-col py-1 bg-bg-secondary border border-border rounded-md shadow-lg min-w-[180px] max-w-[260px] text-[10px]"
        >
          <div className="px-2 pb-1 text-[9px] text-text-dim truncate">
            {menuIds.length > 1 ? `${menuIds.length} rooms selected` : roomTitle(menuRoom)}
          </div>
          {onWalkTo && menuIds.length === 1 && !(isPlayerTown && menuRoom.id === pRoom) && (
            <button
              className={menuItem}
              onClick={() => {
                onWalkTo(menuRoom.id);
                closeMenu();
              }}
            >
              {goHere === 'walk here' ? 'Walk here' : 'Travel here'}
            </button>
          )}
          <div className="h-px bg-border-subtle my-1" />
          <div className="flex items-center justify-between gap-3 px-2 py-0.5">
            <span className="text-text-dim">
              {deletable.length === 0
                ? 'You are in this room'
                : `Delete ${deletable.length === 1 ? 'room' : `${deletable.length} rooms`}${deletable.length < menuIds.length ? " (not the one you're in)" : ''}`}
            </span>
            {deletable.length > 0 && (
              <ConfirmDeleteButton
                variant="fixed"
                title="Delete from the map, with every link into it (a real room maps again when you walk in). This can't be undone."
                onDelete={() => {
                  const n = deleteRooms(townId, deletable);
                  setSelected(NO_ROOMS);
                  closeMenu();
                  flash(`Deleted ${n} room${n === 1 ? '' : 's'}. ${CANT_UNDO}`);
                }}
              />
            )}
          </div>
        </PopoverMenu>
      )}
      {mergeAsk && askUp && (
        <PopoverMenu
          x={mergeAsk.x}
          y={mergeAsk.y}
          onClose={closeMergeAsk}
          className="flex flex-col gap-1.5 p-2 bg-bg-secondary border border-border rounded-md shadow-lg max-w-[250px] text-[10px]"
        >
          <div className="text-text-label">
            {mergeAsk.doubt
              ? `Merge these two rooms into one? ${MERGE_DOUBTS[mergeAsk.doubt]}`
              : mergeAsk.copy
                ? 'Merge this copy into the room you dropped it on?'
                : 'Merge these two rooms into one? Neither is outlined as a copy, so make sure they are the same room.'}
          </div>
          <div className="text-[9px] leading-snug text-text-dim">
            {mergeAsk.count > 2
              ? `It and ${mergeAsk.count - 1} copied neighbors fold into the rooms they copy.`
              : mergeAsk.count === 2
                ? 'It and a copied neighbor fold into the rooms they copy.'
                : 'It folds into the room you dropped it on.'}{' '}
            {mergeAsk.alone && 'The other selected rooms stay where they were. '}
            Links, visits and notes carry over. A merge can't be undone.
          </div>
          <div className="flex justify-end gap-1.5">
            <MudButton size="sm" variant="ghost" onClick={closeMergeAsk}>
              Cancel
            </MudButton>
            <MudButton size="sm" accent="green" onClick={confirmMerge}>
              Merge
            </MudButton>
          </div>
        </PopoverMenu>
      )}
      {tooltip?.tile && (
        <HexTooltip
          {...tooltip}
          terrain={TERRAIN_NAMES[tooltip.tile.hex.terrain]}
          canGo={!!onWalkToHex}
        />
      )}
      {tooltip && !tooltip.tile && (
        <RoomTooltip
          room={tooltip.room}
          x={tooltip.x}
          y={tooltip.y}
          isCurrent={isPlayerTown && !!town && tooltip.room.id === town.roomId}
          walkHint={onWalkTo ? goHere : null}
          showsOutside={!!onShowHex}
          editing={editing}
          copy={copies.has(tooltip.room.id)}
          wayOut={outs.get(tooltip.room.id)}
          portals={onPortal ? getPortalsFrom(townId, tooltip.room.id) : []}
        />
      )}
      {portals && (
        <PopoverMenu
          x={portals.x}
          y={portals.y}
          onClose={() => setPortals(null)}
          className="flex flex-col py-1 bg-bg-secondary border border-border rounded-md shadow-lg min-w-[180px] max-w-[260px] text-[10px]"
        >
          <div className="px-2 pb-1 text-[9px] text-text-dim">See where a portal leads</div>
          {portals.ends.map((end) => (
            <button
              key={end.dir ?? ''}
              className={menuItem}
              onClick={() => {
                setPortals(null);
                onPortal?.(end);
              }}
            >
              {end.townName}
              {end.dir && <span className="text-text-dim">{` (${end.dir})`}</span>}
            </button>
          ))}
        </PopoverMenu>
      )}
      {picker && (
        <MarkerPicker
          x={picker.x}
          y={picker.y}
          title="Room icon"
          options={ROOM_ICON_TYPES}
          guess={(text) => classifyRoomIcon(text, '')}
          current={picker.room.icon}
          header={
            <NameInput
              className="w-full"
              value={picker.room.label ?? ''}
              onName={(name) => setRoomLabel(picker.townId, picker.room.id, name)}
              onDone={closePicker}
              mayBeEmpty
              maxLength={ROOM_LABEL_MAX}
              label="Your own name for this room"
              placeholder={`Your own name for ${picker.room.name}`}
              title="Shown on the map instead of the game's name, and found by the search. Empty: the game's name"
            />
          }
          onName={(name) =>
            setRoomLabel(picker.townId, picker.room.id, name.slice(0, ROOM_LABEL_MAX))
          }
          onPick={(value) => setRoomIcon(picker.townId, picker.room.id, value)}
          onClose={closePicker}
          footer={
            picker.room.boxes && (
              <div className="flex items-center gap-2">
                <span className="flex-1">Forget the boxes seen here</span>
                <ConfirmDeleteButton
                  variant="fixed"
                  size={11}
                  confirmText="Forget?"
                  title="Forget the boxes seen here"
                  onDelete={() => {
                    forgetBoxes(picker.townId, picker.room.id);
                    closePicker();
                  }}
                />
              </div>
            )
          }
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------

function isDiagonal(dir: TownDir): boolean {
  return dir.length === 2;
}

function drawBackgroundGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cx: number,
  cy: number,
  zoom: number
) {
  ctx.strokeStyle = GRID_COLOR;
  ctx.lineWidth = 0.5;
  const spacing = 60 * zoom;
  if (spacing < 8) return;
  const startX = cx % spacing;
  const startY = cy % spacing;
  ctx.beginPath();
  for (let x = startX; x < w; x += spacing) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = startY; y < h; y += spacing) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
}

/**
 * A lateral link between two room centers. A `displaced` link (see
 * linkShape: its endpoints don't sit along the exit's own direction — a
 * collision, non-Euclidean geometry, or a diagonal whose ends drifted) is
 * drawn thin and dashed, leaving and arriving through the exit's own sides
 * (linkPolyline), so it never reads as a straight corridor through
 * unrelated rooms; a long straight run across empty cells stays a solid
 * street.
 */
function drawLink(
  ctx: CanvasRenderingContext2D,
  a: Point,
  b: Point,
  dir: TownDir,
  displaced: boolean,
  door: boolean
) {
  const diag = isDiagonal(dir);
  const path = linkPolyline(a, b, dir, displaced, ROOM_HALF);
  ctx.strokeStyle = diag || displaced ? LINK_DIAG_COLOR : LINK_COLOR;
  ctx.lineWidth = diag || displaced ? 1.2 : 3;
  if (displaced) ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(path[0].x, path[0].y);
  for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
  ctx.stroke();
  if (displaced) ctx.setLineDash([]);

  // Door tick across the middle of the link
  if (door) {
    const [t0, t1] = doorTick(path, 5);
    ctx.strokeStyle = DOOR_COLOR;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(t0.x, t0.y);
    ctx.lineTo(t1.x, t1.y);
    ctx.stroke();
  }
}

function drawNamedLink(ctx: CanvasRenderingContext2D, a: Point, b: Point) {
  ctx.strokeStyle = NAMED_COLOR;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Rooms with an "It is bright"-style outdoor description read as streets —
 *  cheap heuristic: outdoor rooms tend to list 4+ exits or diagonal exits. */
function roomFill(room: TownRoom): string {
  return room.exits.length >= 4 || room.exits.some(isDiagonal) ? ROOM_FILL_OUTDOOR : ROOM_FILL;
}

/** The hex outside, as drawn beside the room that leads there */
interface HexTile extends Point {
  /** From its middle to a corner */
  size: number;
  roomId: number;
  hex: WayOut['hexes'][number];
}

/** Sides tried for the hex of a way out that is no direction ("out") */
const FREE_SIDES: readonly TownDir[] = ['e', 'w', 'n', 's', 'ne', 'se', 'sw', 'nw'];

interface ArrowSide {
  dir: TownDir;
  /** The command, when the arrow's own direction does not say it */
  word: string | null;
}

/** The next square that way */
function gridStep(dir: TownDir): Point {
  const v = stubVector(dir);
  return { x: Math.sign(v.x), y: Math.sign(v.y) };
}

/** Where a room's way out to the hexes goes: along its exit, or for one
 *  that is no direction on a side with nothing on it, with the word */
function arrowSide(
  room: TownRoom,
  cmd: string | null,
  taken: (side: Point) => boolean
): ArrowSide | null {
  const dir = room.exits.find((d) => d === cmd);
  if (dir && dir !== 'u' && dir !== 'd' && room.links[dir] === undefined)
    return { dir, word: null };
  const free = FREE_SIDES.find((d) => {
    return !room.exits.includes(d) && !taken(gridStep(d));
  });
  return free ? { dir: free, word: dir ? DIR_LABELS[dir] : cmd } : null;
}

/** `small`: another room is on that side, and it has to fit in between */
function drawWayOut(
  ctx: CanvasRenderingContext2D,
  { x, y }: Point,
  { dir, word }: ArrowSide,
  small: boolean,
  roomId: number,
  hex: HexTile['hex']
): HexTile {
  const v = stubVector(dir);
  // (A diagonal's side is the box's corner)
  const from = ROOM_HALF * (isDiagonal(dir) ? 1.43 : 1);
  const len = Math.hypot(v.x, v.y);
  const u = { x: v.x / len, y: v.y / len };
  const on = (along: number): [number, number] => [
    x + u.x * (from + along),
    y + u.y * (from + along),
  ];
  const size = small ? 6 : 10;
  const middle = small ? 8 : 13;
  const [hx, hy] = on(middle);
  ctx.strokeStyle = WAY_OUT_COLOR;
  ctx.fillStyle = WAY_OUT_COLOR;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(...on(0));
  ctx.lineTo(hx, hy);
  ctx.stroke();
  tracePath(ctx, hexCorners(hx, hy, size));
  ctx.closePath();
  ctx.fillStyle = TERRAIN_FILL[hex.terrain];
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.stroke();
  const tile = { x: hx, y: hy, size, roomId, hex };
  if (!word) return tile;
  ctx.fillStyle = WAY_OUT_COLOR;
  ctx.font = LABEL_FONT;
  ctx.textAlign = u.x > 0.1 ? 'left' : u.x < -0.1 ? 'right' : 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(word, ...on(middle + size + (u.x === 0 ? 5 : 3)));
  return tile;
}

function drawRoom(ctx: CanvasRenderingContext2D, room: TownRoom, at: Point, leadsOut: boolean) {
  const { x, y } = at;
  const r = 4; // corner radius

  ctx.beginPath();
  ctx.roundRect(x - ROOM_HALF, y - ROOM_HALF, ROOM_HALF * 2, ROOM_HALF * 2, r);
  ctx.fillStyle = roomFill(room);
  ctx.fill();
  ctx.strokeStyle = leadsOut ? WAY_OUT_COLOR : ROOM_STROKE;
  ctx.lineWidth = leadsOut ? 1.6 : 1;
  ctx.stroke();

  // Stair glyphs
  const hasUp = room.exits.includes('u');
  const hasDown = room.exits.includes('d');
  if (hasUp || hasDown) {
    ctx.fillStyle = STAIR_COLOR;
    ctx.font = '8px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const glyph = hasUp && hasDown ? '▲▼' : hasUp ? '▲' : '▼';
    ctx.fillText(glyph, x, y - ROOM_HALF + 5);
  }

  // Point-of-interest icon (bank, shop, inn, ...) in the middle of the room,
  // clear of the stairs above it. A portal room without one shows the portal.
  const icon = room.icon ?? (room.portal ? 'portal' : null);
  if (icon && icon !== 'none') {
    const stairs = hasUp || hasDown;
    paintMarkerGlyph(ctx, icon, x, stairs ? y + 3 : y, stairs ? 8 : 9.5, BG_COLOR);
  }

  // Named-exit badge (boats, "back" rooms)
  if (room.namedExits.length > 0) {
    ctx.fillStyle = NAMED_COLOR;
    ctx.beginPath();
    ctx.arc(x + ROOM_HALF - 4, y + ROOM_HALF - 4, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Demon boxes, top right: solid for one nobody has opened yet, an outline
  // where one was found before
  let bx = x + ROOM_HALF - 5;
  for (const color of BOX_COLORS) {
    const box = room.boxes?.[color];
    if (!box) continue;
    const by = y - ROOM_HALF + 5;
    ctx.fillStyle = box.here && box.sealed ? BOX_FILL[color] : BG_COLOR;
    ctx.fillRect(bx - 3, by - 3, 6, 6);
    ctx.strokeStyle = BOX_FILL[color];
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bx - 3, by - 3, 6, 6);
    bx -= 8;
  }

  // Portal landmark beside another icon: a small purple arch
  if (room.portal && icon !== 'portal') {
    ctx.strokeStyle = NAMED_COLOR;
    ctx.lineWidth = 1.6;
    const ax = x - ROOM_HALF + 6;
    const ay = y + ROOM_HALF - 4;
    const r2 = 4;
    ctx.beginPath();
    ctx.moveTo(ax - r2, ay);
    ctx.lineTo(ax - r2, ay - 2);
    ctx.arc(ax, ay - 2, r2, Math.PI, 0);
    ctx.lineTo(ax + r2, ay);
    ctx.stroke();
  }

  // Unexplored exits: faint stubs for directions with no learned link yet
  ctx.strokeStyle = 'rgba(150, 135, 110, 0.25)';
  ctx.lineWidth = 1.5;
  for (const dir of room.exits) {
    if (dir === 'u' || dir === 'd') continue;
    if (room.links[dir] !== undefined) continue;
    const v = stubVector(dir);
    ctx.beginPath();
    ctx.moveTo(x + v.x * ROOM_HALF, y + v.y * ROOM_HALF);
    ctx.lineTo(x + v.x * (ROOM_HALF + 7), y + v.y * (ROOM_HALF + 7));
    ctx.stroke();
  }
}

function stubVector(dir: TownDir): { x: number; y: number } {
  const v: Record<TownDir, [number, number]> = {
    n: [0, -1],
    s: [0, 1],
    e: [1, 0],
    w: [-1, 0],
    ne: [0.7, -0.7],
    nw: [-0.7, -0.7],
    se: [0.7, 0.7],
    sw: [-0.7, 0.7],
    u: [0, 0],
    d: [0, 0],
  };
  const [x, y] = v[dir];
  return { x, y };
}

/** "Leads out to the plains: west" */
function wayOutText({ cmd, hexes }: WayOut): string {
  const terrains = new Set(hexes.map((h) => h.terrain).filter((t) => t !== 'unknown'));
  const where = [...terrains].map((t) => TERRAIN_NAMES[t].toLowerCase()).join(' or ') || 'hexes';
  const how = cmd && (DIR_LABELS[cmd as TownDir] ?? cmd);
  return `Leads out to the ${where}${how ? `: ${how}` : ''}`;
}

function drawPlayerRim(ctx: CanvasRenderingContext2D, { x, y }: Point, zoom: number) {
  const width = Math.max(2.5, 2.5 / zoom);
  ctx.beginPath();
  ctx.roundRect(x - ROOM_HALF, y - ROOM_HALF, ROOM_HALF * 2, ROOM_HALF * 2, 4);
  ctx.strokeStyle = BG_COLOR;
  ctx.lineWidth = width + 2 / zoom;
  ctx.stroke();
  ctx.strokeStyle = PLAYER_COLOR;
  ctx.lineWidth = width;
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Tooltip
// ---------------------------------------------------------------------------

/** About the hex beside a room that leads outside */
function HexTooltip({
  x,
  y,
  room,
  terrain,
  canGo,
}: {
  x: number;
  y: number;
  room: TownRoom;
  terrain: string;
  canGo: boolean;
}) {
  return createPortal(
    <div
      className="fixed pointer-events-none z-[10000] bg-bg-secondary border border-border rounded-md shadow-lg text-text-label px-3 py-2 max-w-[230px] text-[9px]"
      style={{
        left: x + 246 > window.innerWidth ? x - 238 : x + 8,
        top: Math.min(y + 8, window.innerHeight - 70),
      }}
    >
      <div className="text-[11px] font-semibold mb-1" style={{ color: WAY_OUT_COLOR }}>
        {terrain}
      </div>
      <div>Outside {roomTitle(room)}</div>
      <div className="mt-0.5 italic text-[#8f8f8f]">
        Click to see it on the world map{canGo && ' · Right-click to travel there'}
      </div>
    </div>,
    document.body
  );
}

function RoomTooltip({
  room,
  x,
  y,
  isCurrent,
  walkHint,
  editing,
  copy,
  wayOut,
  showsOutside,
  portals,
}: {
  room: TownRoom;
  /** Viewport (client) coords — rendered via portal with fixed positioning */
  x: number;
  y: number;
  isCurrent: boolean;
  /** What a right-click does here, if anything */
  walkHint: string | null;
  editing: boolean;
  /** Edit mode flags it as a likely copy */
  copy: boolean;
  /** It leads out to the hexes */
  wayOut?: WayOut;
  /** A click shows that on the world map */
  showsOutside: boolean;
  /** Where its portals lead, when a double-click shows it */
  portals: readonly PortalEnd[];
}) {
  const tipW = 230;
  const tipH = 100;
  const tx = x + tipW + 16 > window.innerWidth ? x - tipW - 8 : x + 8;
  const ty = y + tipH + 16 > window.innerHeight ? window.innerHeight - tipH - 8 : y + 8;

  const exits = room.exits.map((d) => DIR_LABELS[d]).join(', ');

  return createPortal(
    <div
      className="fixed pointer-events-none z-[10000] bg-bg-secondary border border-border rounded-md shadow-lg text-text-label px-3 py-2 max-w-[230px]"
      style={{
        left: tx,
        top: ty,
      }}
    >
      <div
        className="text-[11px] font-semibold mb-1"
        style={{ color: isCurrent ? PLAYER_COLOR : '#d4d4d4' }}
      >
        {roomTitle(room)}
        {room.icon && room.icon !== 'none' && (
          <span style={{ color: glyphColor(room.icon) }}>
            {' '}
            · {ROOM_ICON_TYPES.find((i) => i.type === room.icon)?.label ?? room.icon}
          </span>
        )}
        {room.portal && <span style={{ color: NAMED_COLOR }}> · portal</span>}
        <span className="font-normal ml-1.5">F{room.z}</span>
      </div>
      {room.label && <div className="text-[9px] mb-1">{room.name}</div>}
      {room.desc && <div className="text-[9px] mb-1 line-clamp-3">{room.desc}</div>}
      {exits && <div className="text-[9px]">Exits: {exits}</div>}
      {room.namedExits.length > 0 && (
        <div className="text-[9px]" style={{ color: NAMED_COLOR }}>
          Also: {room.namedExits.join(', ')}
        </div>
      )}
      {wayOut && (
        <div className="text-[9px]" style={{ color: WAY_OUT_COLOR }}>
          {wayOutText(wayOut)}
          {showsOutside && !editing && ' (click to see)'}
        </div>
      )}
      {portals.length > 0 && (
        <div className="text-[9px]" style={{ color: NAMED_COLOR }}>
          {portals.length > 1 ? 'Portals' : 'Portal'} to {portals.map((p) => p.townName).join(', ')}
          {!editing && ' (double-click to see)'}
        </div>
      )}
      {BOX_COLORS.map((color) => {
        const box = room.boxes?.[color];
        return (
          box && (
            <div key={color} className="text-[9px] mt-0.5" style={{ color: BOX_FILL[color] }}>
              {describeBox(color, box)}
            </div>
          )
        );
      })}
      <div className="text-[9px] mt-0.5">Visited {room.visits}x</div>
      {copy && (
        <div className="text-[9px] mt-0.5" style={{ color: COPY_COLOR }}>
          Nothing on the map leads here: likely a copy
        </div>
      )}
      <div className="text-[9px] mt-0.5 italic text-[#8f8f8f]">
        {editing
          ? 'Drag to move · right-click for more'
          : `${!isCurrent && walkHint ? `Right-click to ${walkHint} · ` : ''}Shift+click to name it or set its icon`}
      </div>
    </div>,
    document.body
  );
}
