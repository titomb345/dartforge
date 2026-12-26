/**
 * MapCanvas — HTML5 Canvas hex grid renderer for the auto-mapper.
 *
 * Design: "Explorer's Chart" — dark background, muted earthy terrain colors,
 * hand-drawn map feel, current position glow, fog of war.
 *
 * Renders the player's current island as a terrain mosaic: visited hexes at
 * full strength, seen-but-unvisited hexes dimmed (fog), landmark markers
 * (edges learned to be blocked only show in the hover card). A hex with a town map (or any place mapped
 * room by room) carries its name and a gold rim: a click opens that map.
 */

import { useRef, useEffect, useCallback, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMapContext } from '../contexts/MapContext';
import {
  hexToPixel,
  hexCorners,
  pixelToHex,
  applyDirection,
  oppositeDirection,
  directionLabel,
  type Direction,
} from '../lib/hexUtils';
import { crossable, type HexCell, type HexPos } from '../lib/hexMap';
import { TERRAIN_LABELS, type HexTerrainType } from '../lib/hexTerrainPatterns';
import {
  HEX_MARKER_TYPES,
  MARKER_COLOR,
  classifyLandmark,
  isSceneryLandmark,
  type HexMarkerType,
} from '../lib/mapMarkers';
import { placeLabels, type PlaceLabel, type PlacedLabel } from '../lib/mapLabels';
import { MAP_BG, PLAYER_COLOR, strokeRoute, tracePath } from '../lib/mapDraw';
import { NAMED_FROM_ROOMS } from '../lib/mapWhere';
import { sketchTerrain } from '../lib/terrainArt';
import { WORLD_MIN_ZOOM, keepInView, mapViews, wheelZoom } from '../lib/mapViews';
import { glyphColor, paintMarkerGlyph } from '../lib/mapGlyphs';
import type { HexCoord } from '../lib/hexUtils';
import type { HexTown, MapRegion } from '../lib/townDoorways';
import { useLookAhead } from '../hooks/useLookAhead';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { HexTerrainMenu } from './HexTerrainMenu';
import { MarkerPicker } from './MarkerPicker';
import { PopoverMenu } from './PopoverMenu';

// ---------------------------------------------------------------------------
// Design tokens
// ---------------------------------------------------------------------------

const HEX_SIZE = 32;
const BG_COLOR = MAP_BG;
const GRID_COLOR = 'rgba(80, 70, 55, 0.12)';

/** Terrain fill colors */
const TERRAIN_FILL: Record<HexTerrainType, string> = {
  plains: '#4c5c26',
  mountains: '#51545e',
  water: '#27497a',
  river: '#2f6690',
  ocean: '#14264f',
  farmland: '#7a621c',
  woods: '#17451f',
  hills: '#6a4029',
  swamp: '#234a45',
  desert: '#938560',
  wasteland: '#3a2230',
  unknown: '#1f1e1d',
};

/** The drawings in the hexes (terrainArt.ts) */
const TERRAIN_INK: Record<HexTerrainType, string> = {
  plains: '#8a9c4c',
  mountains: '#a9adb8',
  water: '#5686c4',
  river: '#6cb0e0',
  ocean: '#3a5aa8',
  farmland: '#dcb84a',
  woods: '#4c9a57',
  hills: '#c98a62',
  swamp: '#62a295',
  desert: '#554a2c',
  wasteland: '#8f6074',
  unknown: '#555555',
};

const LANDMARK_COLOR = MARKER_COLOR;
const RIVER_COLOR = 'rgba(96, 158, 214, 0.85)';
/** Light with a dark rim, to be seen on sand as well as in the woods */
const CLIFF_COLOR = '#ecd9b4';
const CLIFF_RIM = '#1c120c';
const CLIFF_SHADOW = 'rgba(12, 7, 4, 0.7)';
/** The lower side of a cliff, by the terrains it lies between (a guess: the
 *  game does not say): the lower number */
const CLIFF_HEIGHT: Partial<Record<HexTerrainType, number>> = {
  mountains: 3,
  hills: 2,
  swamp: 0,
  water: -1,
  ocean: -1,
  river: -1,
};
const BRIDGE_COLOR = '#e8a849';
/** Places with a room map: rim and name */
const TOWN_RIM_COLOR = 'rgba(232, 201, 122, 0.75)';
const MARKED_COLOR = '#ffffff';
const TOWN_NAME_COLOR = '#f0dcae';
/** Below the first zoom each hex gets one large sign instead of a few small
 *  ones; below the second even that would be a speck */
const SKETCHES_FROM_ZOOM = 0.7;
const SIGNS_FROM_ZOOM = 0.28;
/** Closer than this the icons can be made out */
const ICONS_FROM_ZOOM = 0.2;
/** From this on the player's hex has a rim; before that a dot is easier to
 *  find (45 px across) */
const RIM_FROM_ZOOM = 0.7;
/** The world is wide: a notch of the wheel goes further than on a town */
const ZOOM_STEP = 1.2;
/** A press that moves less than this (px) is a click, not a drag */
const CLICK_SLOP = 4;

interface MapCanvasProps {
  width: number;
  height: number;
  /** Draw the terrain on its hexes: trees, peaks, waves */
  showArt: boolean;
  showFog: boolean;
  /** A piece of the map to look at (a new object: go there) */
  lookAt?: { island: number } | null;
  onWalkTo?: (q: number, r: number, island?: number) => void;
  /** A hex with a town map was clicked (absent: town maps are off) */
  onOpenTown?: (townId: number) => void;
  /** The hex that was tapped, ringed (the phone) */
  marked?: HexPos | null;
  /** Nothing can be changed here: the phone's copy */
  readOnly?: boolean;
}

const NO_TOWNS: ReadonlyMap<string, HexTown[]> = new Map();

/** Terrains the sea's edge is made of */

/**
 * The map as last drawn, on a sheet larger than the canvas: while the player
 * drags the map the sheet only slides. Drawing thousands of hexes for every
 * step of the mouse stuttered (20 ms and more, zoomed far out).
 */
interface Sheet {
  canvas: HTMLCanvasElement;
  /** What it was drawn from: anything else, and it is drawn anew */
  from: readonly unknown[];
  /** The view's middle when it was drawn (screen pixels) */
  centerX: number;
  centerY: number;
  /** How far it reaches past the canvas on each side (screen pixels) */
  marginX: number;
  marginY: number;
}
/** That reach, as a part of the canvas, and at most (screen pixels) */
const SHEET_MARGIN = 0.6;
const SHEET_MARGIN_MAX = 700;

export function MapCanvas({
  width,
  height,
  showArt,
  showFog,
  lookAt = null,
  onWalkTo,
  onOpenTown,
  marked = null,
  readOnly = false,
}: MapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const {
    version,
    currentPos: playerPos,
    walking,
    traveling,
    centerVersion,
    mapOwner,
    getCells,
    getCellAt,
    getHexTowns,
    getRegions,
    clearBlockedAt,
    setMarkerAt,
    getPlacesAt,
    clearPlacesAt,
    getCellsByHand,
    getTerrainByHand,
    getGapAt,
    setByHand,
  } = useMapContext();
  // Every piece of the map is drawn, those not joined to the biggest beside
  // it. From here on a hex is where it is drawn; `hexAt` finds the real one.
  const allRegions = useMemo(() => {
    void version; // the map changed
    return getRegions();
  }, [version, getRegions]);
  /** A Shift+drag under way: the piece it sets hexes on, the point it got
   *  to, and whether it set any */
  const paintRef = useRef<{ island: number; x: number; y: number; painted: boolean } | null>(null);
  // (The pieces lie still during such a drag: a piece that grows moves its
  // neighbours, and the next hex would not be the one under the mouse)
  const regionsRef = useRef(allRegions);
  if (!paintRef.current) regionsRef.current = allRegions;
  const regions = regionsRef.current;
  const home = regions.find((r) => r.island === playerPos?.island)?.offset;
  const [homeQ, homeR] = [home?.q ?? 0, home?.r ?? 0];
  const currentPos = useMemo(
    () => playerPos && { q: playerPos.q + homeQ, r: playerPos.r + homeR },
    [playerPos, homeQ, homeR]
  );
  const hexAt = useCallback(
    (hex: HexCoord) => {
      for (const { island, offset } of regions) {
        const at = { island, q: hex.q - offset.q, r: hex.r - offset.r };
        const cell = getCellAt(at.q, at.r, island);
        if (cell) return { ...at, cell: { ...cell, ...hex } };
      }
      return null;
    },
    [regions, getCellAt]
  );
  /** Where a hex the map does not have is: on the piece whose box it is in
   *  or nearest to (or on `island`, for a drag that began there) */
  const gapPos = useCallback(
    (hex: HexCoord, on?: number): HexPos | null => {
      if (regions.length === 0 || hexAt(hex)) return null;
      const region =
        on === undefined
          ? nearestRegion(regions, hexToPixel(hex.q, hex.r, 1))
          : regions.find((r) => r.island === on);
      if (!region) return null;
      const { island, offset } = region;
      return { island, q: hex.q - offset.q, r: hex.r - offset.r };
    },
    [regions, hexAt]
  );
  // The places with a room map, by hex
  const canOpen = onOpenTown !== undefined;
  const hexTowns = useMemo(() => {
    void version; // the map changed
    if (!canOpen) return NO_TOWNS;
    if (regions.length < 2) return getHexTowns(regions[0]?.island);
    const drawn = new Map<string, HexTown[]>();
    for (const { island, offset } of regions) {
      for (const [key, towns] of getHexTowns(island)) {
        const [q, r] = key.split(',').map(Number);
        drawn.set(`${q + offset.q},${r + offset.r}`, towns);
      }
    }
    return drawn;
  }, [version, getHexTowns, canOpen, regions]);
  /** The hex under the cursor that opens a map ("q,r") */
  const [overTown, setOverTown] = useState<string | null>(null);
  /** Several places on the clicked hex: which one? */
  const [townMenu, setTownMenu] = useState<{ x: number; y: number; towns: HexTown[] } | null>(null);
  /** The right button dragged the map: its release goes nowhere */
  const pannedRef = useRef(false);
  /** Where the button went down (a click that moved is a drag) */
  const pressRef = useRef<{ x: number; y: number } | null>(null);
  // Shift+click marker picker (portal popover at viewport coords)
  const [picker, setPicker] = useState<{
    x: number;
    y: number;
    hex: HexPos;
    current: HexMarkerType | 'none' | null;
    /** What is on the hex, for "Clear this hex" */
    places: string[];
  } | null>(null);

  // "Set hex as", for a hex the game has not shown
  const [gapMenu, setGapMenu] = useState<{
    x: number;
    y: number;
    hex: HexPos;
    current: HexTerrainType | null;
    gap: HexCoord[] | null;
  } | null>(null);
  /** What Shift+drag sets hexes to (null: a gap): the last choice in that menu */
  const brushRef = useRef<{ terrain: HexTerrainType | null } | null>(null);
  /** The click that ends such a drag is none */
  const paintedRef = useRef(false);

  // Pan/zoom state
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const dragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(
    null
  );
  const [tooltip, setTooltip] = useState<{ x: number; y: number; cell: HexCell } | null>(null);
  const animFrameRef = useRef<number>(0);
  // Hover-to-inspect: the tooltip only appears after the cursor rests on a
  // hex for a moment (clicking is for drag/walk/marking, not inspecting)
  const hoverRef = useRef<{
    key: string | null;
    shownKey: string | null;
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

  // Force redraw trigger
  const [, setRedraw] = useState(0);
  const requestRedraw = useCallback(() => setRedraw((v) => v + 1), []);

  // The zoom and position this map was left at (lib/mapViews.ts)
  const viewKey = `${mapOwner}:hex`;
  const playerAt = currentPos ? `${currentPos.q},${currentPos.r}` : null;
  const playerAtRef = useRef(playerAt);
  playerAtRef.current = playerAt;
  /** The map this canvas last showed (null: just built) */
  const shownRef = useRef<string | null>(null);
  const rememberPan = useCallback(() => {
    mapViews.setPan(viewKey, panRef.current, playerAtRef.current);
  }, [viewKey]);
  useEffect(() => {
    zoomRef.current = mapViews.zoom('hex', viewKey);
    requestRedraw();
  }, [viewKey, requestRedraw]);

  // A piece of the map that grew pushes the others away: what is in the
  // middle of the view stays there
  const drawnRegionsRef = useRef(regions);
  useEffect(() => {
    const before = drawnRegionsRef.current;
    drawnRegionsRef.current = regions;
    if (before === regions || before.length < 2) return;
    const { x, y } = panRef.current;
    const seen = nearestRegion(before, { x: -x / HEX_SIZE, y: -y / HEX_SIZE });
    const now = regions.find((r) => r.island === seen.island);
    if (!now) return;
    const moved = hexToPixel(now.offset.q - seen.offset.q, now.offset.r - seen.offset.r, HEX_SIZE);
    panRef.current = { x: x - moved.x, y: y - moved.y };
  }, [regions]);

  // Center on the player when they move (not when only their piece of the
  // map did, above)
  const drawnPosRef = useRef(currentPos);
  drawnPosRef.current = currentPos;
  const lookingAhead = useLookAhead(!!(walking || traveling), centerVersion);
  useEffect(() => {
    const currentPos = drawnPosRef.current;
    if (!playerPos || !currentPos) return;
    // Just opened: where the player left it, if they haven't moved since.
    // After that the map follows them.
    if (shownRef.current !== viewKey) {
      shownRef.current = viewKey;
      const saved = mapViews.pan(viewKey, `${currentPos.q},${currentPos.r}`);
      if (saved) {
        panRef.current = saved;
        requestRedraw();
        return;
      }
    } else {
      if (dragRef.current || lookingAhead()) return;
      mapViews.clearPan(viewKey);
    }
    const px = hexToPixel(currentPos.q, currentPos.r, HEX_SIZE);
    panRef.current = { x: -px.x, y: -px.y };
    requestRedraw();
  }, [playerPos, centerVersion, viewKey, requestRedraw, lookingAhead]);

  // Off to a piece of the map picked by name (its box may move: once only)
  const lookedAtRef = useRef<typeof lookAt>(null);
  useEffect(() => {
    if (lookedAtRef.current === lookAt) return;
    lookedAtRef.current = lookAt;
    const region = regions.find((r) => r.island === lookAt?.island);
    if (!region) return;
    panRef.current = { x: -region.middle.x * HEX_SIZE, y: -region.middle.y * HEX_SIZE };
    requestRedraw();
  }, [lookAt, regions, requestRedraw]);

  /** The map itself, without what changes by the moment (paint) */
  const drawSheet = (
    ctx: CanvasRenderingContext2D,
    [centerX, centerY]: [number, number],
    [marginX, marginY]: [number, number]
  ) => {
    const zoom = zoomRef.current;
    // Only the hexes on the sheet are drawn: a hex draws nothing past about
    // HEX_SIZE from its center (outline, river/cliff/bridge edges,
    // marker, label), so with twice that as margin a hex left out would put
    // no pixel on it.
    const margin = 2 * HEX_SIZE;
    const left = -(centerX + marginX) / zoom - margin;
    const right = (width + marginX - centerX) / zoom + margin;
    const top = -(centerY + marginY) / zoom - margin;
    const bottom = (height + marginY - centerY) / zoom + margin;
    const cells = regions.flatMap(({ island, offset }) => {
      const move = hexToPixel(offset.q, offset.r, HEX_SIZE);
      const seen = [...getCells(island), ...getCellsByHand(island)].filter((cell) => {
        const { x, y } = hexToPixel(cell.q, cell.r, HEX_SIZE);
        return (
          x + move.x >= left && x + move.x <= right && y + move.y >= top && y + move.y <= bottom
        );
      });
      if (offset.q === 0 && offset.r === 0) return seen;
      return seen.map((cell) => ({ ...cell, q: cell.q + offset.q, r: cell.r + offset.r }));
    });

    // Terrain mosaic
    const size = zoom < SIGNS_FROM_ZOOM ? HEX_SIZE + 0.4 / zoom : HEX_SIZE - 1;
    for (const cell of cells) drawHex(ctx, cell, size, showFog);

    for (const region of regions.slice(1)) drawRegionBox(ctx, region, zoom);

    if (zoom >= SIGNS_FROM_ZOOM && showArt) {
      drawSketches(ctx, cells, showFog, zoom, (cell) => {
        if (cell.marker) return cell.marker === 'none';
        return !hexTowns.has(`${cell.q},${cell.r}`);
      });
    }

    // Cliffs, rivers, bridges, and landmarks on top. Cliffs go when the lines
    // between the hexes do.
    if (zoom >= SIGNS_FROM_ZOOM) drawCliffs(ctx, cells, zoom);
    const icons = zoom >= ICONS_FROM_ZOOM;
    for (const cell of icons ? cells : []) {
      if (cell.river) drawRiver(ctx, cell);
      if (cell.riverEdges.length > 0) drawRiverEdges(ctx, cell);
      if (cell.bridgeEdges.length > 0) drawBridgeEdges(ctx, cell);
      // ("No icon" means nothing at all, not the diamond)
      if (cell.marker === 'none') continue;
      // (Or what its place is called: the hex of the Fountain of Renewal only
      // speaks of a path)
      const place = hexTowns.get(`${cell.q},${cell.r}`)?.[0].name;
      const marker = cell.marker ?? (place ? classifyLandmark(place) : null);
      if (marker) drawCellMarker(ctx, cell, marker);
      else if (cell.landmarks.some((l) => !isSceneryLandmark(l))) drawLandmarkMarker(ctx, cell);
    }

    // Places with a room map: a rim (a dot, far out), then names over
    // everything they cross
    for (const cell of cells) {
      const towns = hexTowns.get(`${cell.q},${cell.r}`);
      if (!towns) continue;
      if (icons) drawTownRim(ctx, cell, false, zoom);
      else if (towns[0].rooms >= NAMED_FROM_ROOMS) drawTownDot(ctx, cell, zoom);
    }
    labelsRef.current = layLabels(zoom);
    for (const label of labelsRef.current) drawLabel(ctx, label, label.place.name, zoom);
  };

  /** The names on the map, for all of it: they stay put while it is dragged */
  const layLabels = (zoom: number): PlacedLabel<{ key: string; name: string }>[] => {
    // (Far out a piece beside the mainland has its name on its box)
    const far = zoom < SIGNS_FROM_ZOOM;
    const size = labelSize(zoom);
    const marks: { x: number; y: number }[] = [];
    const labels: PlaceLabel<{ key: string; name: string }>[] = [];
    for (const [key, [{ name, rooms }]] of hexTowns) {
      if (rooms < NAMED_FROM_ROOMS) continue;
      const [q, r] = key.split(',').map(Number);
      const at = hexToPixel(q, r, HEX_SIZE);
      marks.push(at);
      if (far && hexAt({ q, r })?.island !== regions[0].island) continue;
      labels.push({ place: { key, name }, ...at, rooms, width: name.length * size * 0.6 });
    }
    return placeLabels(labels, marks, {
      height: size,
      below: labelBelow(zoom),
      mark: Math.max(HEX_SIZE * 0.4, 5 / zoom),
    });
  };

  const sheetRef = useRef<Sheet | null>(null);
  /** The names on that sheet: a click on one opens its place */
  const labelsRef = useRef<PlacedLabel<{ key: string; name: string }>[]>([]);
  const paint = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // HiDPI
    const dpr = window.devicePixelRatio || 1;
    fitCanvas(canvas, width * dpr, height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const zoom = zoomRef.current;
    const pan = panRef.current;
    // (On whole screen pixels, or the sheet would blur)
    const centerX = Math.round((width / 2 + pan.x * zoom) * dpr) / dpr;
    const centerY = Math.round((height / 2 + pan.y * zoom) * dpr) / dpr;

    // Clear
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, width, height);

    // Subtle background grid pattern
    drawBackgroundGrid(ctx, width, height, centerX, centerY, zoom);

    // The map, off its sheet; drawn anew when it changed or the view left it
    const from = [
      version,
      regions,
      hexTowns,
      showFog,
      showArt,
      width,
      height,
      dpr,
      zoom,
      getCells,
      getCellsByHand,
    ];
    let sheet = sheetRef.current;
    if (
      !sheet ||
      from.some((v, i) => v !== sheet!.from[i]) ||
      Math.abs(centerX - sheet.centerX) > sheet.marginX ||
      Math.abs(centerY - sheet.centerY) > sheet.marginY
    ) {
      const reach = (view: number) =>
        Math.round(Math.min(view * SHEET_MARGIN, SHEET_MARGIN_MAX) * dpr) / dpr;
      const [marginX, marginY] = [reach(width), reach(height)];
      const page = sheet?.canvas ?? document.createElement('canvas');
      sheet = { canvas: page, from, centerX, centerY, marginX, marginY };
      sheetRef.current = sheet;
      const pen = page.getContext('2d');
      if (!pen) return;
      fitCanvas(page, (width + 2 * marginX) * dpr, (height + 2 * marginY) * dpr);
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, page.width, page.height);
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      pen.save();
      pen.translate(centerX + marginX, centerY + marginY);
      pen.scale(zoom, zoom);
      drawSheet(pen, [centerX, centerY], [marginX, marginY]);
      pen.restore();
    }
    ctx.drawImage(
      sheet.canvas,
      centerX - sheet.centerX - sheet.marginX,
      centerY - sheet.centerY - sheet.marginY,
      sheet.canvas.width / dpr,
      sheet.canvas.height / dpr
    );

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.scale(zoom, zoom);

    // The place under the cursor: a stronger rim, and its name whatever its size
    const over = overTown ? hexTowns.get(overTown) : undefined;
    if (over) {
      const [q, r] = overTown!.split(',').map(Number);
      if (zoom >= ICONS_FROM_ZOOM) drawTownRim(ctx, { q, r }, true, zoom);
      const at = hexToPixel(q, r, HEX_SIZE);
      const label = labelsRef.current.find((l) => l.place.key === overTown) ?? {
        x: at.x,
        y: at.y + labelBelow(zoom) + labelSize(zoom) / 2,
      };
      drawLabel(ctx, label, over[0].name, zoom);
    }

    // The way still to go on this walk: a dashed line on a dark one, to be
    // seen on any terrain, and a rim where it ends
    if (walking && walking.path.length > 0 && currentPos) {
      const points = [
        currentPos,
        ...walking.path.map((p) => ({ q: p.q + homeQ, r: p.r + homeR })),
      ].map((p) => hexToPixel(p.q, p.r, HEX_SIZE));
      tracePath(ctx, points);
      strokeRoute(ctx, 1 / zoom);
      const goal = walking.path[walking.path.length - 1];
      if (zoom >= ICONS_FROM_ZOOM) {
        traceHex(ctx, { q: goal.q + homeQ, r: goal.r + homeR }, HEX_SIZE - 1.5);
        strokeRoute(ctx, 1 / zoom);
      }
    }

    const markedOn = marked && regions.find((r) => r.island === marked.island);
    if (markedOn) {
      const { offset } = markedOn;
      traceHex(ctx, { q: marked.q + offset.q, r: marked.r + offset.r }, HEX_SIZE - 1);
      ctx.strokeStyle = BG_COLOR;
      ctx.lineWidth = 5 / zoom;
      ctx.stroke();
      ctx.strokeStyle = MARKED_COLOR;
      ctx.lineWidth = 2.5 / zoom;
      ctx.stroke();
    }

    // The player: a rim around the hex (its icon stays clear), or a dot
    if (currentPos) {
      drawPlayer(ctx, currentPos, zoom);
      const here = `${currentPos.q},${currentPos.r}`;
      const name = labelsRef.current.find((l) => l.place.key === here);
      if (name) drawLabel(ctx, name, name.place.name, zoom);
    }

    ctx.restore();
  };
  // Draw: after every render, and by a drag on its own (nothing else changes)
  const paintNow = useRef(paint);
  useEffect(() => {
    paintNow.current = paint;
    paint();
  });
  useEffect(() => () => cancelAnimationFrame(animFrameRef.current), []);

  // Mouse handlers
  const pointAtMouse = useCallback((e: { clientX: number; clientY: number }) => {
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
  const hexAtMouse = useCallback(
    (e: { clientX: number; clientY: number }): HexCoord | null => {
      const at = pointAtMouse(e);
      return at && pixelToHex(at.x, at.y, HEX_SIZE);
    },
    [pointAtMouse]
  );
  /** The hex ("q,r") of the place whose name is under the mouse */
  const labelAtMouse = useCallback(
    (e: { clientX: number; clientY: number }): string | null => {
      const at = pointAtMouse(e);
      const label =
        at &&
        labelsRef.current.find(
          (l) => Math.abs(l.x - at.x) <= l.halfX && Math.abs(l.y - at.y) <= l.halfY
        );
      return label ? label.place.key : null;
    },
    [pointAtMouse]
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      cancelHover(true);
      pressRef.current = { x: e.clientX, y: e.clientY };
      pannedRef.current = false;
      paintRef.current = null;
      paintedRef.current = false;
      const hex = e.shiftKey && e.button === 0 && brushRef.current && hexAtMouse(e);
      const gap = hex && gapPos(hex);
      if (gap) {
        paintRef.current = { island: gap.island, x: e.clientX, y: e.clientY, painted: false };
        return;
      }
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        panX: panRef.current.x,
        panY: panRef.current.y,
      };
    },
    [cancelHover, hexAtMouse, gapPos]
  );

  /** End a drag, remembering where it left the map */
  const endPan = useCallback(() => {
    const pan = dragRef.current;
    dragRef.current = null;
    paintedRef.current = paintRef.current?.painted ?? false;
    paintRef.current = null;
    if (paintedRef.current) requestRedraw(); // the pieces, where they are now
    if (pan && (pan.panX !== panRef.current.x || pan.panY !== panRef.current.y)) {
      rememberPan();
      lookingAhead(true);
    }
  }, [rememberPan, requestRedraw, lookingAhead]);

  const handleMouseUp = endPan;

  const handleMouseLeave = useCallback(() => {
    endPan();
    cancelHover(true);
    setOverTown(null);
  }, [endPan, cancelHover]);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const was = zoomRef.current;
      const zoom = wheelZoom(e, was, ZOOM_STEP, WORLD_MIN_ZOOM);
      if (zoom === was) return;
      // What is under the mouse stays there: out, point somewhere, and back in
      const box = e.currentTarget.getBoundingClientRect();
      const [x, y] = [e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2];
      const by = 1 / zoom - 1 / was;
      const pan = { x: panRef.current.x + x * by, y: panRef.current.y + y * by };
      if (zoom < was && regions.length > 0) {
        const span = (axis: 'x' | 'y') =>
          [
            Math.min(...regions.map((r) => r.middle[axis] - r.half[axis])) * HEX_SIZE,
            Math.max(...regions.map((r) => r.middle[axis] + r.half[axis])) * HEX_SIZE,
          ] as const;
        pan.x = keepInView(pan.x, span('x'), box.width, zoom);
        pan.y = keepInView(pan.y, span('y'), box.height, zoom);
      }
      panRef.current = pan;
      zoomRef.current = zoom;
      mapViews.setZoom('hex', viewKey, zoom);
      rememberPan();
      cancelHover(true); // tooltip position would go stale under the new zoom
      requestRedraw();
    },
    [requestRedraw, cancelHover, viewKey, rememberPan, regions]
  );

  /** The hex as the hover card shows it: the game's, or the player's own */
  const cellToShow = useCallback(
    (hex: HexCoord): HexCell | null => {
      const known = hexAt(hex);
      if (known) return known.cell;
      const at = gapPos(hex);
      if (!at || !getTerrainByHand(at.q, at.r, at.island)) return null;
      const own = getCellsByHand(at.island).find((c) => c.q === at.q && c.r === at.r);
      return own ? { ...own, ...hex } : null;
    },
    [hexAt, gapPos, getTerrainByHand, getCellsByHand]
  );

  /** The mouse moved since the button went down: that was a drag */
  const dragged = useCallback((e: React.MouseEvent) => {
    const press = pressRef.current;
    return !!press && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= CLICK_SLOP;
  }, []);

  /** How long the cursor must rest on a hex before its info popup shows */
  const HOVER_DELAY = 800;

  // Drag-pan + hover-to-inspect. The tooltip appears only after the cursor
  // rests on a mapped hex, so click-dragging the map never pops it up.
  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const paint = paintRef.current;
      const brush = brushRef.current;
      if (paint && brush) {
        const [dx, dy] = [e.clientX - paint.x, e.clientY - paint.y];
        const far = Math.hypot(dx, dy);
        if (!paint.painted && far < CLICK_SLOP) return;
        // Every hex on the way from the last point: a quick drag skips some
        const steps = Math.ceil(far / (HEX_SIZE * zoomRef.current * 0.5)) || 1;
        for (let i = 0; i <= steps; i++) {
          const hex = hexAtMouse({
            clientX: paint.x + (dx * i) / steps,
            clientY: paint.y + (dy * i) / steps,
          });
          const at = hex && gapPos(hex, paint.island);
          if (at && getTerrainByHand(at.q, at.r, at.island) !== brush.terrain) {
            setByHand([at], brush.terrain, at.island);
          }
        }
        paintRef.current = { ...paint, x: e.clientX, y: e.clientY, painted: true };
        return;
      }
      if (dragRef.current) {
        if ((e.buttons & 2) !== 0 && dragged(e)) pannedRef.current = true;
        const dx = (e.clientX - dragRef.current.startX) / zoomRef.current;
        const dy = (e.clientY - dragRef.current.startY) / zoomRef.current;
        panRef.current = {
          x: dragRef.current.panX + dx,
          y: dragRef.current.panY + dy,
        };
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = requestAnimationFrame(() => paintNow.current());
        return;
      }

      const canvas = canvasRef.current;
      const hex = hexAtMouse(e);
      const cell = hex && cellToShow(hex);
      const over = hex ? `${hex.q},${hex.r}` : null;
      const name = labelAtMouse(e);
      setOverTown(over && hexTowns.has(over) ? over : name);
      if (!canvas || !hex || !cell) {
        cancelHover(true);
        return;
      }
      const key = `${hex.q},${hex.r}`;
      const h = hoverRef.current;
      // Moving within the hex the tooltip is already shown for — keep it
      if (h.shownKey === key) return;
      // Already counting down on this hex — let the timer run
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
        // Re-read the cell so the popup shows fresh data at display time
        const fresh = cellToShow(hex);
        if (fresh) setTooltip({ x: tipX, y: tipY, cell: fresh });
      }, HOVER_DELAY);
    },
    [
      hexAtMouse,
      labelAtMouse,
      cellToShow,
      gapPos,
      getTerrainByHand,
      setByHand,
      hexTowns,
      cancelHover,
      dragged,
    ]
  );

  const openGapMenu = useCallback(
    (e: React.MouseEvent, hex: HexCoord) => {
      const at = gapPos(hex);
      if (!at) return;
      cancelHover(true);
      setGapMenu({
        x: e.clientX,
        y: e.clientY,
        hex: at,
        current: getTerrainByHand(at.q, at.r, at.island),
        gap: getGapAt(at.q, at.r, at.island),
      });
    },
    [gapPos, cancelHover, getTerrainByHand, getGapAt]
  );

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (paintedRef.current) return;
      const hex = hexAtMouse(e);
      if (!hex) return;
      const plain = !e.shiftKey && !e.ctrlKey && !e.altKey;
      // A plain click opens the town map of the hex, or of the name on it,
      // unless it ended a drag (inspecting a hex happens on hover)
      const towns = hexTowns.get(`${hex.q},${hex.r}`) ?? hexTowns.get(labelAtMouse(e) ?? '');
      if (plain) {
        if (!towns || dragged(e)) return;
        cancelHover(true);
        if (towns.length === 1) onOpenTown?.(towns[0].id);
        else setTownMenu({ x: e.clientX, y: e.clientY, towns });
        return;
      }
      const at = hexAt(hex);
      if (!at) {
        if (e.shiftKey) openGapMenu(e, hex);
        return;
      }
      const { cell, island } = at;
      // Shift+click opens the landmark marker picker
      if (e.shiftKey) {
        setPicker({
          x: e.clientX,
          y: e.clientY,
          hex: { island, q: at.q, r: at.r },
          current: cell.marker,
          places: getPlacesAt(at.q, at.r, island),
        });
        cancelHover(true);
        return;
      }
      // Ctrl+click clears incorrect blocked/river/cliff marks on the hex
      if (
        (e.ctrlKey || e.altKey) &&
        (cell.blocked.length > 0 ||
          cell.riverEdges.length > 0 ||
          cell.cliffEdges.length > 0 ||
          cell.bridgeEdges.length > 0 ||
          cell.river)
      ) {
        clearBlockedAt(at.q, at.r, island);
        cancelHover(true);
      }
    },
    [
      hexAtMouse,
      labelAtMouse,
      hexAt,
      openGapMenu,
      getPlacesAt,
      clearBlockedAt,
      cancelHover,
      hexTowns,
      onOpenTown,
      dragged,
    ]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      if (pannedRef.current) return;
      const hex = hexAtMouse(e);
      if (!hex) return;
      const at = hexAt(hex);
      if (at) onWalkTo?.(at.q, at.r, at.island);
      else if (!readOnly) openGapMenu(e, hex);
    },
    [hexAtMouse, hexAt, onWalkTo, openGapMenu, readOnly]
  );

  return (
    <div
      className="relative"
      style={{
        width,
        height,
        cursor: dragRef.current ? 'grabbing' : overTown ? 'pointer' : 'grab',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{ width, height, display: 'block' }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onWheel={handleWheel}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
      />
      {tooltip && (
        <CellTooltip
          cell={tooltip.cell}
          byHand={!hexAt(tooltip.cell)}
          towns={hexTowns.get(`${tooltip.cell.q},${tooltip.cell.r}`)}
          x={tooltip.x}
          y={tooltip.y}
          isCurrent={
            !!currentPos && tooltip.cell.q === currentPos.q && tooltip.cell.r === currentPos.r
          }
        />
      )}
      {townMenu && (
        <PopoverMenu
          x={townMenu.x}
          y={townMenu.y}
          onClose={() => setTownMenu(null)}
          className="flex flex-col py-1 bg-bg-secondary border border-border rounded-md shadow-lg min-w-[150px] max-w-[260px] text-[10px]"
        >
          <div className="px-2 pb-1 text-[9px] text-text-dim">Open the map of</div>
          {townMenu.towns.map((t) => (
            <button
              key={t.id}
              className="text-left px-2 py-1 text-text-label hover:bg-bg-primary cursor-pointer truncate"
              onClick={() => {
                setTownMenu(null);
                onOpenTown?.(t.id);
              }}
            >
              {t.name} <span className="opacity-50">({t.rooms})</span>
            </button>
          ))}
        </PopoverMenu>
      )}
      {gapMenu && (
        <HexTerrainMenu
          x={gapMenu.x}
          y={gapMenu.y}
          current={gapMenu.current}
          gapSize={gapMenu.gap?.length ?? null}
          fills={TERRAIN_FILL}
          onPick={(terrain, wholeGap) => {
            const { hex, gap } = gapMenu;
            brushRef.current = { terrain };
            setByHand(wholeGap && gap ? gap : [hex], terrain, hex.island);
          }}
          onClose={() => setGapMenu(null)}
        />
      )}
      {picker && (
        <MarkerPicker
          x={picker.x}
          y={picker.y}
          title="Hex marker"
          options={HEX_MARKER_TYPES}
          guess={classifyLandmark}
          current={picker.current}
          onPick={(value) => setMarkerAt(picker.hex.q, picker.hex.r, value, picker.hex.island)}
          onClose={() => setPicker(null)}
          footer={
            (picker.places.length > 0 || (picker.current && picker.current !== 'none')) && (
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div>Clear this hex</div>
                  <div className="opacity-60 break-words">
                    Removes{' '}
                    {[
                      ...(picker.current && picker.current !== 'none' ? ['its icon'] : []),
                      ...picker.places,
                    ].join(', ')}
                    . The hex stays.
                  </div>
                </div>
                <ConfirmDeleteButton
                  variant="fixed"
                  size={11}
                  confirmText="Clear?"
                  title="Clear this hex"
                  onDelete={() => {
                    clearPlacesAt(picker.hex.q, picker.hex.r, picker.hex.island);
                    setPicker(null);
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
// Drawing functions
// ---------------------------------------------------------------------------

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

/** Setting a canvas's size empties it and gives it new memory: only when it changed */
function fitCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
  const [w, h] = [Math.round(width), Math.round(height)];
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

function traceHex(ctx: CanvasRenderingContext2D, { q, r }: HexCoord, size: number) {
  const { x, y } = hexToPixel(q, r, HEX_SIZE);
  ctx.beginPath();
  hexCorners(x, y, size).forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
  ctx.closePath();
}

/** One hex of terrain. A path for each: thousands of them in one took the
 *  graphics card ten times as long. */
function drawHex(ctx: CanvasRenderingContext2D, cell: HexCell, size: number, showFog: boolean) {
  traceHex(ctx, cell, size);
  ctx.globalAlpha = showFog && !cell.visited ? 0.45 : 1;
  ctx.fillStyle = TERRAIN_FILL[cell.terrain] ?? TERRAIN_FILL.unknown;
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** The terrain's own drawing in every hex that `plain` says has no icon */
function drawSketches(
  ctx: CanvasRenderingContext2D,
  cells: readonly HexCell[],
  showFog: boolean,
  zoom: number,
  plain: (cell: HexCell) => boolean
) {
  const groups = new Map<HexTerrainType, { q: number; r: number; x: number; y: number }[]>();
  for (const cell of cells) {
    if ((showFog && !cell.visited) || !plain(cell)) continue;
    const at = { q: cell.q, r: cell.r, ...hexToPixel(cell.q, cell.r, HEX_SIZE) };
    const group = groups.get(cell.terrain);
    if (group) group.push(at);
    else groups.set(cell.terrain, [at]);
  }
  const large = zoom < SKETCHES_FROM_ZOOM;
  ctx.lineWidth = large ? 1.1 / zoom : 1.2;
  ctx.lineJoin = 'round';
  for (const [terrain, hexes] of groups) {
    ctx.strokeStyle = TERRAIN_INK[terrain] ?? TERRAIN_INK.unknown;
    ctx.beginPath();
    sketchTerrain(ctx, terrain, hexes, large);
    ctx.stroke();
  }
  ctx.lineJoin = 'miter';
}

/**
 * Which hex corners bound each edge (flat-top layout, hexCorners order:
 * 0=E, 1=SE-bottom, 2=SW-bottom, 3=W, 4=NW-top, 5=NE-top).
 */
const EDGE_CORNERS: Record<Direction, [number, number]> = {
  n: [4, 5],
  ne: [5, 0],
  se: [0, 1],
  s: [1, 2],
  sw: [2, 3],
  nw: [3, 4],
};

/** Rivers running along hex sides — drawn as thick blue edge segments */
function drawRiverEdges(ctx: CanvasRenderingContext2D, cell: HexCell) {
  const { x, y } = hexToPixel(cell.q, cell.r, HEX_SIZE);
  const corners = hexCorners(x, y, HEX_SIZE - 1);
  ctx.strokeStyle = RIVER_COLOR;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (const dir of cell.riverEdges) {
    const [a, b] = EDGE_CORNERS[dir];
    ctx.beginPath();
    ctx.moveTo(corners[a].x, corners[a].y);
    ctx.lineTo(corners[b].x, corners[b].y);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

/** Blue stream meandering across a hex (rivers run through other terrain) */
function drawRiver(ctx: CanvasRenderingContext2D, cell: HexCell) {
  const { x, y } = hexToPixel(cell.q, cell.r, HEX_SIZE);
  const w = HEX_SIZE * 0.72;
  ctx.strokeStyle = RIVER_COLOR;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - w, y + HEX_SIZE * 0.1);
  ctx.bezierCurveTo(
    x - w * 0.35,
    y - HEX_SIZE * 0.28,
    x + w * 0.35,
    y + HEX_SIZE * 0.38,
    x + w,
    y - HEX_SIZE * 0.05
  );
  ctx.stroke();
  ctx.lineCap = 'butt';
}

/**
 * Bridges: a short amber bar crossing the edge perpendicular to it —
 * a plank over the river, marking the zero-concentration crossing.
 */
function drawBridgeEdges(ctx: CanvasRenderingContext2D, cell: HexCell) {
  const { x, y } = hexToPixel(cell.q, cell.r, HEX_SIZE);
  const corners = hexCorners(x, y, HEX_SIZE - 1);
  ctx.strokeStyle = BRIDGE_COLOR;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  for (const dir of cell.bridgeEdges) {
    const [a, b] = EDGE_CORNERS[dir];
    const mx = (corners[a].x + corners[b].x) / 2;
    const my = (corners[a].y + corners[b].y) / 2;
    // Perpendicular to the edge
    const dx = corners[b].x - corners[a].x;
    const dy = corners[b].y - corners[a].y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const px = -dy / len;
    const py = dx / len;
    const half = HEX_SIZE * 0.22;
    ctx.beginPath();
    ctx.moveTo(mx - px * half, my - py * half);
    ctx.lineTo(mx + px * half, my + py * half);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

/** Cliffs along hex sides: a light ledge with its shadow on the lower hex.
 *  Both hexes know of a cliff; it is drawn once. */
function drawCliffs(ctx: CanvasRenderingContext2D, cells: readonly HexCell[], zoom: number) {
  const byHex = new Map(cells.map((c) => [`${c.q},${c.r}`, c]));
  const height = (cell: HexCell) => CLIFF_HEIGHT[cell.terrain] ?? 1;
  // No thinner on the screen than can be seen
  const wide = Math.max(1, 0.6 / zoom);
  const ledges = new Path2D();
  const shadows = new Path2D();
  for (const cell of cells) {
    for (const dir of cell.cliffEdges) {
      const beyond = applyDirection(cell, dir);
      const other = byHex.get(`${beyond.q},${beyond.r}`);
      if (other?.cliffEdges.includes(oppositeDirection(dir))) {
        const drop = height(cell) - height(other);
        if (drop < 0 || (drop === 0 && !dir.startsWith('s'))) continue;
      }
      const { x, y } = hexToPixel(beyond.q, beyond.r, HEX_SIZE);
      const outer = hexCorners(x, y, HEX_SIZE);
      const inner = hexCorners(x, y, HEX_SIZE - 6 * wide);
      const [a, b] = EDGE_CORNERS[oppositeDirection(dir)];
      ledges.moveTo(outer[a].x, outer[a].y);
      ledges.lineTo(outer[b].x, outer[b].y);
      shadows.moveTo(outer[a].x, outer[a].y);
      for (const p of [outer[b], inner[b], inner[a]]) shadows.lineTo(p.x, p.y);
      shadows.closePath();
    }
  }
  ctx.fillStyle = CLIFF_SHADOW;
  ctx.fill(shadows);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = CLIFF_RIM;
  ctx.lineWidth = 4.4 * wide;
  ctx.stroke(ledges);
  ctx.strokeStyle = CLIFF_COLOR;
  ctx.lineWidth = 2 * wide;
  ctx.stroke(ledges);
  ctx.restore();
}

/** Landmark marker glyph (house, castle, cave, ...) in landmark gold */
function drawCellMarker(ctx: CanvasRenderingContext2D, cell: HexCell, marker: HexMarkerType) {
  const { x, y } = hexToPixel(cell.q, cell.r, HEX_SIZE);
  paintMarkerGlyph(ctx, marker, x, y, HEX_SIZE * 0.32, BG_COLOR);
}

function drawLandmarkMarker(ctx: CanvasRenderingContext2D, cell: HexCell) {
  const { x, y } = hexToPixel(cell.q, cell.r, HEX_SIZE);
  const size = 4;
  ctx.fillStyle = LANDMARK_COLOR;
  ctx.beginPath();
  ctx.moveTo(x, y - HEX_SIZE * 0.55 - size);
  ctx.lineTo(x + size, y - HEX_SIZE * 0.55);
  ctx.lineTo(x, y - HEX_SIZE * 0.55 + size);
  ctx.lineTo(x - size, y - HEX_SIZE * 0.55);
  ctx.closePath();
  ctx.fill();
}

/** The rim of a hex whose click opens a map */
function drawTownRim(ctx: CanvasRenderingContext2D, hex: HexCoord, over: boolean, zoom: number) {
  traceHex(ctx, hex, HEX_SIZE - 2.5);
  ctx.strokeStyle = over ? TOWN_NAME_COLOR : TOWN_RIM_COLOR;
  ctx.lineWidth = Math.max(over ? 2.5 : 1.25, (over ? 2 : 1) / zoom);
  ctx.stroke();
}

/** Far out, where a rim is a speck */
function drawTownDot(ctx: CanvasRenderingContext2D, hex: HexCoord, zoom: number) {
  const { x, y } = hexToPixel(hex.q, hex.r, HEX_SIZE);
  ctx.beginPath();
  ctx.arc(x, y, 2 / zoom, 0, Math.PI * 2);
  ctx.fillStyle = TOWN_NAME_COLOR;
  ctx.fill();
  ctx.lineWidth = 1 / zoom;
  ctx.strokeStyle = BG_COLOR;
  ctx.stroke();
}

/** Names shrink with the map down to 10 px on screen, no further */
const labelSize = (zoom: number) => Math.max(10, 10 / zoom);
/** From the middle of a hex to a name under it */
const labelBelow = (zoom: number) => Math.max(HEX_SIZE * 0.42, 6 / zoom);

/** A place's name with its middle at `at`, readable at any zoom and over any
 *  terrain */
function drawLabel(
  ctx: CanvasRenderingContext2D,
  at: { x: number; y: number },
  name: string,
  zoom: number
) {
  const { x } = at;
  const size = labelSize(zoom);
  ctx.font = `600 ${size}px "Courier New", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.35;
  ctx.strokeStyle = BG_COLOR;
  const top = at.y - size / 2;
  ctx.strokeText(name, x, top);
  ctx.fillStyle = TOWN_NAME_COLOR;
  ctx.fillText(name, x, top);
  ctx.lineJoin = 'miter';
}

/** Where the player is */
function drawPlayer(ctx: CanvasRenderingContext2D, hex: HexCoord, zoom: number) {
  if (zoom >= RIM_FROM_ZOOM) {
    traceHex(ctx, hex, HEX_SIZE - 1);
    ctx.strokeStyle = BG_COLOR;
    ctx.lineWidth = 5 / zoom;
    ctx.stroke();
    ctx.strokeStyle = PLAYER_COLOR;
    ctx.lineWidth = 3 / zoom;
    ctx.stroke();
    return;
  }
  // A dot of one size on the screen, however far out
  const { x, y } = hexToPixel(hex.q, hex.r, HEX_SIZE);
  ctx.beginPath();
  ctx.arc(x, y, 4.5 / zoom, 0, Math.PI * 2);
  ctx.lineWidth = 4 / zoom;
  ctx.strokeStyle = BG_COLOR;
  ctx.stroke();
  ctx.fillStyle = PLAYER_COLOR;
  ctx.fill();
}

/** The piece of the map a point (for hexes of size 1) is on or nearest to;
 *  the biggest last, since the others lie beside it */
function nearestRegion(regions: readonly MapRegion[], at: { x: number; y: number }): MapRegion {
  let best = regions[0];
  let nearest = Infinity;
  for (const region of [...regions.slice(1), regions[0]]) {
    const { middle, half } = region;
    const away = Math.hypot(
      Math.max(0, Math.abs(at.x - middle.x) - half.x),
      Math.max(0, Math.abs(at.y - middle.y) - half.y)
    );
    if (away < nearest) [best, nearest] = [region, away];
  }
  return best;
}

// ---------------------------------------------------------------------------
// Tooltip component
// ---------------------------------------------------------------------------

function CellTooltip({
  cell,
  byHand,
  towns,
  x,
  y,
  isCurrent,
}: {
  /** Viewport (client) coords — rendered via portal with fixed positioning */
  x: number;
  y: number;
  cell: HexCell;
  /** Set by the player: the game has not shown it */
  byHand: boolean;
  /** The places with a room map on this hex */
  towns: HexTown[] | undefined;
  isCurrent: boolean;
}) {
  const tipW = 220;
  const tipH = 110;
  const tx = x + tipW + 16 > window.innerWidth ? x - tipW - 8 : x + 8;
  const ty = y + tipH + 16 > window.innerHeight ? window.innerHeight - tipH - 8 : y + 8;

  const terrainLabel = TERRAIN_LABELS[cell.terrain] ?? 'Unknown';
  const blocked = cell.blocked.map((d) => directionLabel(d)).join(', ');

  return createPortal(
    <div
      className="fixed pointer-events-none z-[10000] bg-bg-secondary border border-border rounded-md shadow-lg text-text-label px-3 py-2 max-w-[220px]"
      style={{
        left: tx,
        top: ty,
      }}
    >
      <div
        className="text-[11px] font-semibold mb-1"
        style={{ color: isCurrent ? PLAYER_COLOR : '#d4d4d4' }}
      >
        {terrainLabel}
        {byHand && <span> · set by you</span>}
        {cell.marker && cell.marker !== 'none' && (
          <span style={{ color: glyphColor(cell.marker) }}>
            {' '}
            · {HEX_MARKER_TYPES.find((m) => m.type === cell.marker)?.label ?? cell.marker}
          </span>
        )}
        {(cell.river || cell.riverEdges.length > 0) && (
          <span style={{ color: RIVER_COLOR }}>
            {' '}
            · river
            {cell.riverEdges.length > 0
              ? ` (${cell.riverEdges.map((d) => directionLabel(d)).join(', ')})`
              : ''}
            <span className="italic"> · Ctrl+click clears it</span>
          </span>
        )}
        {cell.cliffEdges.length > 0 && (
          <span style={{ color: CLIFF_COLOR }}>
            {' '}
            · cliff ({cell.cliffEdges.map((d) => directionLabel(d)).join(', ')})
            <span className="italic"> · Ctrl+click clears it</span>
          </span>
        )}
        {cell.bridgeEdges.length > 0 && (
          <span style={{ color: BRIDGE_COLOR }}>
            {' '}
            · bridge ({cell.bridgeEdges.map((d) => directionLabel(d)).join(', ')})
          </span>
        )}
        <span className="font-normal ml-1.5">
          ({cell.q}, {cell.r})
        </span>
      </div>
      {towns && (
        <div className="text-[10px] font-semibold mb-1" style={{ color: TOWN_NAME_COLOR }}>
          {towns.map((t) => t.name).join(' · ')}
          <span className="font-normal italic"> Click to open the map</span>
        </div>
      )}
      {cell.landmarks.length > 0 && (
        <div className="text-[9px] mb-1" style={{ color: LANDMARK_COLOR }}>
          {cell.landmarks.slice(0, 2).join(' · ')}
        </div>
      )}
      {cell.description && <div className="text-[9px] mb-1 line-clamp-2">{cell.description}</div>}
      {blocked && (
        <div className="text-[9px] text-red-400">
          Blocked: {blocked}
          <span className="italic"> · Ctrl+click clears it</span>
        </div>
      )}
      <div className="text-[9px] mt-0.5">
        {cell.visited ? `Visited ${cell.visitCount}x` : 'Seen from afar'}
        {cell.notes ? ' · Has notes' : ''}
      </div>
      {!isCurrent && (
        <div className="text-[9px] mt-0.5 italic text-[#8f8f8f]">
          {/* (No route crosses water that was never crossed) */}
          {crossable(cell) && 'Right-click to go here · '}Shift+click to set its icon
        </div>
      )}
    </div>,
    document.body
  );
}

/** The box around a piece of the map whose place in the world is not known,
 *  with its name (the same size on screen at any zoom) */
function drawRegionBox(ctx: CanvasRenderingContext2D, region: MapRegion, zoom: number) {
  const { middle, half, name } = region;
  const [w, h] = [(half.x + 1) * HEX_SIZE, (half.y + 1) * HEX_SIZE];
  const [x, y] = [middle.x * HEX_SIZE, middle.y * HEX_SIZE];
  ctx.save();
  ctx.strokeStyle = 'rgba(200, 185, 160, 0.45)';
  ctx.lineWidth = 1 / zoom;
  ctx.setLineDash([5 / zoom, 4 / zoom]);
  ctx.strokeRect(x - w, y - h, 2 * w, 2 * h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = TOWN_NAME_COLOR;
  ctx.font = `bold ${11 / zoom}px monospace`;
  const far = zoom < SIGNS_FROM_ZOOM;
  ctx.fillText(name, x, y - h - (far ? 3 : 15) / zoom);
  if (!far) {
    ctx.globalAlpha = 0.65;
    ctx.font = `${9 / zoom}px monospace`;
    ctx.fillText('not joined up yet', x, y - h - 4 / zoom);
  }
  ctx.restore();
}
