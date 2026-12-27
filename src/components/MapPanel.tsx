/**
 * MapPanel — pinnable panel wrapper for the auto-mapper.
 *
 * Two views, the tabs in the header: the hex wilderness map (World) and the
 * town room map (Town). The panel follows the player: the town view while
 * indoors once the town localizer is tracking (it has read a room since the
 * last login or re-enable; it may still be LOST), the world otherwise. A tab
 * that shows something else, a town picked from the list (click its name on
 * the map), a click on a town's hex or on a way out of a town leave that; the target button in the
 * corner says so then ("Back to you") and goes back to following.
 * Right-clicking a room or a hex goes there from anywhere: out of the town
 * you are in, over the hexes and into the other town (journey.ts).
 * There is no toolbar row: pinned, the panel is 300 px wide and about as
 * tall, so the header holds the search over all towns (MapSearch.tsx) and
 * the gear menu, and the rest lies on the map: where you are top-left,
 * floors / center / full screen bottom-right, the walk and LOST bottom-left.
 */

import { memo, useMemo, useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { PinnablePanelProps } from '../types';
import { panelRootClass } from '../lib/panelUtils';
import { PanelHeader } from './PanelHeader';
import {
  ChevronDownIcon,
  CollapseIcon,
  ExpandIcon,
  FocusIcon,
  GearIcon,
  MapIcon,
  MoveIcon,
  SearchIcon,
  XIcon,
} from './icons';
import { MapCanvas, type LookAt } from './MapCanvas';
import { MAP_SEARCH_WIDTH, MapSearch } from './MapSearch';
import { TownMapCanvas } from './TownMapCanvas';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { NameInput } from './NameInput';
import { ToggleSwitch } from './shared';
import { useMapContext } from '../contexts/MapContext';
import { useKeepPanelLive } from '../contexts/PanelLiveContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { WAY_OUT_COLOR } from '../lib/mapDraw';
import { MARKER_COLOR } from '../lib/mapMarkers';
import type { RoomHit } from '../lib/roomSearch';
import { cn } from '../lib/cn';
import type { HexPos } from '../lib/hexMap';
import { focusCommandInput } from '../lib/commandFocus';
import { nearestPlace, TERRAIN_NAMES } from '../lib/mapWhere';
import { roomTitle } from '../lib/townMap';
import { mapViews } from '../lib/mapViews';
import { menuItemClass, panelIconClass } from './MenuButton';
import { PopoverMenu } from './PopoverMenu';

type ViewMode = 'auto' | 'hex' | 'town';

const ACCENT = '#e8a849';
/** A click that switched the map may be the first of two (ms) */
const SECOND_CLICK_MS = 450;

export const MapPanel = memo(function MapPanel({ mode = 'slideout' }: PinnablePanelProps) {
  const isPinned = mode === 'pinned';
  const {
    version,
    currentPos,
    cellCount,
    visitedCount,
    islandCount,
    lost,
    indoors,
    walking,
    town,
    townActive,
    townCount,
    townLost,
    townWalking,
    traveling,
    getCellAt,
    getTowns,
    getTownFloors,
    getTownRooms,
    getHexTowns,
    getRegions,
    centerOnPlayer,
    mapOwner,
    clearMap,
    walkTo,
    cancelWalk,
    walkToRoom,
    cancelTownWalk,
    cancelTravel,
    stoppedWalk,
    resumeWalk,
    forgetStoppedWalk,
    renameTown,
    deleteTown,
  } = useMapContext();
  const {
    mapShowFog,
    updateMapShowFog,
    mapShowLabels,
    updateMapShowLabels,
    mapShowTerrainArt,
    updateMapShowTerrainArt,
    townMapperEnabled,
  } = useAppSettingsContext();
  const bodyRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 400, height: 300 });
  const [viewMode, setViewMode] = useState<ViewMode>('auto');
  const [menuOpen, setMenuOpen] = useState(false);
  const gearBtnRef = useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 });
  /** Town being browsed; null = follow the player's town */
  const [browseTownId, setBrowseTownId] = useState<number | null>(null);
  /** The piece of the world map picked from the list, or the hex outside a
   *  town (MapCanvas goes there once) */
  const [lookAt, setLookAt] = useState<LookAt | null>(null);
  const switchedAtRef = useRef(-Infinity);
  /** The list of towns (or pieces of the world), under the name it opens from */
  const [pickerPos, setPickerPos] = useState<{ x: number; y: number } | null>(null);
  /** Floor being browsed, of which town; null = follow the player's floor */
  const [floorOverride, setFloorOverride] = useState<{ townId: number; z: number } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBtnRef = useRef<HTMLButtonElement>(null);
  const [searchPos, setSearchPos] = useState({ top: 0, right: 0 });
  const [searchText, setSearchText] = useState('');
  /** The search result on show: ringed, and centered once */
  const [focusRoom, setFocusRoom] = useState<{
    townId: number;
    roomId: number;
    others: number[];
    nonce: number;
  } | null>(null);
  /** Full-screen popout (same pattern as the script editor's expand) */
  const [fullscreen, setFullscreen] = useState(false);
  /** The town map editor (TownMapCanvas edit mode) */
  const [editing, setEditing] = useState(false);

  useKeepPanelLive(fullscreen);

  // Esc leaves full screen, unless an open menu or popover takes it (it
  // closes on the same key) or the town map editor used it
  useEffect(() => {
    if (!fullscreen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[data-popover-menu]')) return;
      e.preventDefault(); // or it closes the slide-out too
      setFullscreen(false);
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [fullscreen]);

  // Kill switch off: always the hex map (its second line says "you are
  // indoors"). Following the player shows the town map
  // only while the town localizer is actually tracking a room: right after
  // the switch is turned back on indoors (or when a room block didn't
  // parse), the hex side already says "indoors" but `town` is still the
  // last persisted position — a stale room presented as current.
  const followed: 'hex' | 'town' =
    townMapperEnabled && indoors && townActive && town !== null ? 'town' : 'hex';
  const shown = viewMode === 'auto' ? followed : viewMode;
  const townView = townMapperEnabled && shown === 'town';

  // The editor and the search result on show belong to the town view:
  // leaving it ends them
  useEffect(() => {
    if (townView) return;
    setEditing(false);
    setFocusRoom(null);
  }, [townView]);

  const towns = getTowns();
  const displayedTownId = browseTownId ?? town?.id ?? towns[0]?.id;
  const displayed = towns.find((t) => t.id === displayedTownId);
  /** Browsing a town other than the one the player is (last) in */
  const browsing = townView && displayedTownId !== undefined && displayedTownId !== town?.id;

  const floors = townView && displayedTownId !== undefined ? getTownFloors(displayedTownId) : [];
  const playerFloor = town?.floor ?? 0;
  const defaultFloor = browsing ? (floors.includes(0) ? 0 : (floors[0] ?? 0)) : playerFloor;
  const browsedFloor = floorOverride?.townId === displayedTownId ? floorOverride?.z : undefined;
  const floor = browsedFloor ?? defaultFloor;
  const floorIdx = floors.indexOf(floor);

  // Entering a different town shows that one, unless one is being edited
  const editingRef = useRef(editing);
  editingRef.current = editing;
  useEffect(() => {
    if (!editingRef.current) setBrowseTownId(null);
  }, [town?.id]);
  // (An editor that found itself on another town would take its keys there)
  useEffect(() => setEditing(false), [displayedTownId]);

  const regions = useMemo(() => {
    void version; // the map changed
    return townView ? [] : getRegions();
  }, [version, townView, getRegions]);

  /** A piece of the world picked from the list that the player is not on */
  const lookedAt =
    (!townView && lookAt && !lookAt.hex && lookAt.island !== currentPos?.island
      ? regions.find((r) => r.island === lookAt.island)
      : null) ?? null;
  /** The hex outside a town that was clicked, unless the player is on it */
  const lookedHex =
    !townView &&
    lookAt?.hex &&
    !(
      lookAt.island === currentPos?.island &&
      lookAt.hex.q === currentPos.q &&
      lookAt.hex.r === currentPos.r
    )
      ? { island: lookAt.island, ...lookAt.hex }
      : null;
  // (The map goes along with the player's next step)
  useEffect(() => setLookAt(null), [currentPos]);

  // The view that was picked is the player's own again: follow from here
  const caughtUp = viewMode === followed && !browsing;
  useEffect(() => {
    if (caughtUp) setViewMode('auto');
  }, [caughtUp]);

  // The town on show is gone (the editor deleted its last room, or the
  // gear menu the town): stop browsing it, and stop editing it
  const displayedGone = displayedTownId !== undefined && !displayed;
  useEffect(() => {
    if (!displayedGone) return;
    setBrowseTownId(null);
    setEditing(false);
  }, [displayedGone]);

  // Kill switch flipped off while Town view was selected — back to Auto
  useEffect(() => {
    if (!townMapperEnabled) setViewMode((m) => (m === 'town' ? 'auto' : m));
  }, [townMapperEnabled]);

  // Moving to another floor in-game (or switching displayed towns) snaps
  // the floor back to the default. (Not that of another town on show)
  const ownTownId = town?.id;
  useEffect(() => {
    setFloorOverride((o) => (o?.townId === ownTownId ? null : o));
  }, [playerFloor, ownTownId]);
  // (Not the floor a search result in that town was just opened on)
  useEffect(() => {
    setFloorOverride((o) => (o?.townId === displayedTownId ? o : null));
    setFocusRoom((f) => (f?.townId === displayedTownId ? f : null));
  }, [displayedTownId]);

  /** Show a floor of the town on show */
  const showFloor = (z: number) => {
    if (displayedTownId !== undefined) setFloorOverride({ townId: displayedTownId, z });
  };

  /** What is typed next is for the game (or for the "Move yourself to stop"
   *  of the trip that just began), not for the search button */
  const closeSearch = () => {
    setSearchOpen(false);
    requestAnimationFrame(focusCommandInput);
  };

  /** Show a search result: its town's map, on the room */
  const showHit = ({ townId, floor: z, roomIds: [roomId, ...others] }: RoomHit) => {
    showRoom(townId, roomId, z, others);
    closeSearch();
  };
  const showRoom = (townId: number, roomId: number, z: number, others: number[] = []) => {
    openTown(townId);
    setFloorOverride({ townId, z });
    setFocusRoom((prev) => ({ townId, roomId, others, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  /** A double-clicked staircase names the floor it leads to (true = shown) */
  const handleStairJump = (z: number) => {
    if (!floors.includes(z)) return false;
    showFloor(z);
    return true;
  };

  /** Show a town's map (its hex was clicked, or its name in the list) */
  const openTown = (id: number) => {
    setBrowseTownId(id === town?.id ? null : id);
    setLookAt(null);
    setViewMode('town');
  };

  /** From one map to the other by a click on it. The second click of a
   *  double-click falls on the new map, and must not lead back */
  const switchMap = (go: () => void) => {
    const at = performance.now();
    if (at - switchedAtRef.current < SECOND_CLICK_MS) return;
    switchedAtRef.current = at;
    go();
  };
  /** Show the hex a room leads out to */
  const showHex = ({ island, q, r }: HexPos) =>
    switchMap(() => {
      setBrowseTownId(null);
      setLookAt({ island, hex: { q, r } });
      setViewMode('hex');
    });

  /** A tab: the player's own place in that view (a second click centers it) */
  const chooseView = (m: 'hex' | 'town') => {
    if (shown === m) centerView();
    setLookAt(null);
    setBrowseTownId(null);
    setFloorOverride(null);
    setViewMode(m);
  };

  /** Off to where the player is, not to where a map was last dragged */
  const centerView = () => {
    setLookAt(null);
    mapViews.clearPan(`${mapOwner}:hex`);
    if (town) mapViews.clearPan(`${mapOwner}:t${town.id}:f${town.floor}`);
    centerOnPlayer();
  };

  /** What is on show is not where the player is */
  const away =
    lookedAt !== null ||
    lookedHex !== null ||
    shown !== followed ||
    browsing ||
    (townView && town !== null && floor !== playerFloor);
  const backToPlayer = () => {
    setBrowseTownId(null);
    setFloorOverride(null);
    setViewMode('auto');
    centerView();
  };

  // Resize observer to fill available space. Re-armed on fullscreen toggle —
  // the body div remounts into (or out of) the portal, so the old observed
  // element is gone.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setSize({ width: Math.floor(width), height: Math.floor(height) });
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [fullscreen]);

  // The canvases draw at the screen's pixel ratio: redraw when it changes (the
  // window moved to another monitor), or the map stays blurry until you move
  const [pixelRatio, setPixelRatio] = useState(() => window.devicePixelRatio);
  useEffect(() => {
    const query = window.matchMedia?.(`(resolution: ${pixelRatio}dppx)`);
    if (!query) return;
    const update = () => setPixelRatio(window.devicePixelRatio);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [pixelRatio]);

  const shownHex = lookedHex ?? currentPos;
  const shownCell = shownHex ? getCellAt(shownHex.q, shownHex.r, shownHex.island) : undefined;
  const shownIsland = shownHex?.island;

  const hexTowns = useMemo(() => {
    void version; // the map changed
    return townView || shownIsland === undefined ? null : getHexTowns(shownIsland);
  }, [version, townView, shownIsland, getHexTowns]);

  /** Where the map shows: in large, and more about it below */
  let place: string | null = null;
  let about: string | null = null;
  if (townView) {
    place = displayed?.name ?? null;
    if (browsing) about = `${displayed?.roomCount ?? 0} rooms`;
    else if (town) about = floor === playerFloor ? town.roomName : `floor ${floor}`;
    if (!browsing && town && !indoors) about = 'you are outside';
  } else if (lookedAt) {
    place = lookedAt.name;
    const own = regions.find((r) => r.island === currentPos?.island)?.name;
    about =
      indoors && townActive && town ? `you are in ${town.name}` : own ? `you are on ${own}` : null;
  } else if (shownHex && shownCell) {
    const terrain = TERRAIN_NAMES[shownCell.terrain];
    const here = hexTowns?.get(`${shownHex.q},${shownHex.r}`)?.[0];
    place = here?.name ?? terrain;
    about = here ? terrain : hexTowns && nearestPlace(shownHex, hexTowns);
    if (indoors && !lookedHex) {
      if (townActive && town)
        about = town.name === place ? 'you are inside' : `you are in ${town.name}`;
      else about = 'you are indoors';
    }
  } else if (indoors) place = 'Indoors';

  /** Buttons that lie on the map, in one block */
  const overlayBtn =
    'flex items-center justify-center h-6 min-w-6 hover:text-text-primary hover:bg-white/[0.06] disabled:opacity-30 disabled:cursor-default cursor-pointer transition-colors';

  // (A trip shows whichever leg it is on, in either view)
  const activeWalk = traveling ? (townWalking ?? walking) : townView ? townWalking : walking;
  const cancelActiveWalk = traveling ? cancelTravel : townView ? cancelTownWalk : cancelWalk;
  const offered = !activeWalk && !traveling && !lost && !townLost ? stoppedWalk : null;
  const isLost = townView ? townLost && !browsing : lost;

  /** Where the walk or trip under way goes: its name, and how to see it */
  const goal = (() => {
    const path = townWalking?.path;
    const target =
      traveling?.target ??
      (townView && town && path
        ? ({ kind: 'room', townId: town.id, roomId: path[path.length - 1] } as const)
        : null);
    if (target?.kind === 'room') {
      const room = getTownRooms(target.townId).find((r) => r.id === target.roomId);
      if (!room) return traveling && { name: traveling.label, show: null };
      return {
        name: traveling?.label ?? roomTitle(room),
        show: () => showRoom(target.townId, room.id, room.z),
      };
    }
    if (traveling) return { name: traveling.label, show: null };
    if (!walking || lookedHex) return null;
    const { q, r } = walking.target;
    const name = hexTowns?.get(`${q},${r}`)?.[0].name;
    return name ? { name, show: null } : null;
  })();
  /** (All of a trip, not only the walk it is on) */
  const stepsLeft = traveling?.left ?? activeWalk?.remaining ?? 0;
  /** A short map: its buttons in one row, or they cover the rooms */
  const low = size.height < 340;
  /** (In a narrow panel the walk's own box needs the room) */
  const backInWords = away && (!(activeWalk || traveling || offered) || size.width >= 440) && !low;

  const tabs = (
    <span className="flex items-center gap-2.5">
      {(townMapperEnabled ? (['hex', 'town'] as const) : (['hex'] as const)).map((m) => (
        <button
          key={m}
          onClick={() => chooseView(m)}
          aria-pressed={shown === m}
          title={m === 'hex' ? 'World map' : 'Town map'}
          className={cn(
            'border-b cursor-pointer',
            shown === m
              ? 'text-text-heading border-[#e8a849]'
              : 'text-text-dim border-transparent hover:text-text-label'
          )}
        >
          {m === 'hex' ? 'World' : 'Town'}
        </button>
      ))}
    </span>
  );

  const tools = (
    <span className="flex items-center">
      {townMapperEnabled && towns.length > 0 && (
        <button
          ref={searchBtnRef}
          onClick={() => {
            const rect = searchBtnRef.current?.getBoundingClientRect();
            if (rect) {
              // (A panel on the left may be narrower than the box)
              const room = window.innerWidth - MAP_SEARCH_WIDTH - 8;
              setSearchPos({
                top: rect.bottom + 4,
                right: Math.max(0, Math.min(window.innerWidth - rect.right, room)),
              });
            }
            setMenuOpen(false);
            setSearchOpen(true);
          }}
          data-help-id="map-search"
          className={cn(panelIconClass, searchOpen && 'text-text-primary')}
          title="Find a room or place in any town, and travel there"
        >
          <SearchIcon size={12} />
        </button>
      )}
      {searchOpen && (
        <MapSearch
          top={searchPos.top}
          right={searchPos.right}
          query={searchText}
          onQuery={setSearchText}
          onShow={showHit}
          onClose={closeSearch}
        />
      )}

      <button
        ref={gearBtnRef}
        onClick={() => {
          const rect = gearBtnRef.current?.getBoundingClientRect();
          if (rect) {
            setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
          }
          setMenuOpen((v) => !v);
        }}
        data-help-id="map-options"
        className={cn(panelIconClass, menuOpen && 'text-text-primary')}
        title="Map options"
      >
        <GearIcon size={12} />
      </button>
      {menuOpen && (
        <PopoverMenu
          top={menuPos.top}
          right={menuPos.right}
          onClose={() => setMenuOpen(false)}
          className="flex flex-col gap-1.5 bg-bg-secondary border border-border rounded-md p-2 shadow-lg w-[220px] max-h-[70vh] overflow-y-auto text-[10px]"
        >
          <div className="text-text-label">
            {townView
              ? displayed
                ? `${displayed.roomCount} room${displayed.roomCount === 1 ? '' : 's'} · ${floors.length} floor${floors.length === 1 ? '' : 's'} · ${townCount} town${townCount === 1 ? '' : 's'} mapped`
                : 'No town mapped yet'
              : `${visitedCount}/${cellCount} hexes${islandCount > 1 ? ` · ${islandCount} parts not joined up` : ''}${townCount > 0 ? ` · ${townCount} town${townCount === 1 ? '' : 's'}` : ''}`}
          </div>
          <div className="h-px bg-border-subtle" />
          {townView && displayed && (
            <button
              onClick={() => {
                setMenuOpen(false);
                setEditing((v) => !v);
              }}
              className={cn(menuItemClass, 'px-0 py-0.5')}
              title="Move rooms, merge copies, delete junk"
            >
              <MoveIcon size={11} />
              {editing ? 'Stop editing the map' : "Edit this town's map"}
            </button>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-text-label">{townView ? 'Room labels' : 'Terrain pictures'}</span>
            <ToggleSwitch
              checked={townView ? mapShowLabels : mapShowTerrainArt}
              onChange={townView ? updateMapShowLabels : updateMapShowTerrainArt}
              accent={ACCENT}
            />
          </div>
          {!townView && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-text-label" title="Dim hexes you've seen but never entered">
                Fog of war
              </span>
              <ToggleSwitch checked={mapShowFog} onChange={updateMapShowFog} accent={ACCENT} />
            </div>
          )}
          {townView && displayed && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-text-label shrink-0">Name</span>
              <NameInput
                key={displayed.id}
                value={displayed.name}
                onName={(name) => renameTown(name, displayed.id)}
                staysOpen
                className="flex-1 min-w-0"
                label="Name of this town"
                title="Rename this town"
              />
            </div>
          )}
          <div className="h-px bg-border-subtle" />
          {townView ? (
            displayed && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-text-label">Delete town map</span>
                {/* (Its key: armed for one town, it must not delete the next,
                    or the whole hex map, when the player walks on) */}
                <ConfirmDeleteButton
                  key={`town-${displayed.id}`}
                  confirmText={`Delete ${displayed.roomCount} room${displayed.roomCount === 1 ? '' : 's'}?`}
                  onDelete={() => {
                    deleteTown(displayed.id);
                    setBrowseTownId(null);
                    setMenuOpen(false);
                  }}
                  variant="fixed"
                  title={`Delete "${displayed.name}" (it re-maps as you walk)`}
                />
              </div>
            )
          ) : (
            <div className="flex items-center justify-between gap-3">
              <span className="text-text-label">Clear hex map</span>
              <ConfirmDeleteButton
                key="hexes"
                confirmText={`Clear ${cellCount.toLocaleString()} hexes?`}
                onDelete={() => {
                  clearMap();
                  setMenuOpen(false);
                }}
                variant="fixed"
                title="Clear the hex map for all your characters (towns are kept)"
              />
            </div>
          )}
          <div className="h-px bg-border-subtle" />
          <MapKey town={townView} />
        </PopoverMenu>
      )}
    </span>
  );

  const map = (
    <div ref={bodyRef} data-help-id="map-canvas" className="relative flex-1 overflow-hidden">
      {size.width > 0 &&
        size.height > 0 &&
        (townView ? (
          displayedTownId !== undefined && (
            <TownMapCanvas
              width={size.width}
              height={size.height}
              townId={displayedTownId}
              floor={floor}
              showLabels={mapShowLabels}
              onWalkTo={(roomId) => walkToRoom(displayedTownId, roomId)}
              focus={focusRoom?.townId === displayedTownId ? focusRoom : null}
              onStairJump={handleStairJump}
              onPortal={(end) => showRoom(end.townId, end.roomId, end.floor)}
              onShowHex={showHex}
              onWalkToHex={({ island, q, r }) =>
                walkTo(q, r, island, displayed && `just outside ${displayed.name}`)
              }
              editing={editing}
              onEditDone={() => setEditing(false)}
            />
          )
        ) : (
          <MapCanvas
            width={size.width}
            height={size.height}
            showArt={mapShowTerrainArt}
            showFog={mapShowFog}
            lookAt={lookAt}
            marked={lookedHex}
            onWalkTo={walkTo}
            onOpenTown={townMapperEnabled ? (id) => switchMap(() => openTown(id)) : undefined}
          />
        ))}
      {/* Where this is, over a shade so the map can run on under it */}
      {place && !(townView && editing) && (
        <div className="absolute top-0 inset-x-0 z-20 pointer-events-none px-2.5 pt-1.5 pb-4 bg-linear-to-b from-[#0f0e0d]/95 via-[#0f0e0d]/70 to-transparent">
          {townView || regions.length > 1 ? (
            <button
              onClick={(e) => {
                // (Under both lines)
                const rect = e.currentTarget.getBoundingClientRect();
                const under = e.currentTarget.parentElement!.lastElementChild!;
                setPickerPos({ x: rect.left, y: under.getBoundingClientRect().bottom });
              }}
              className="pointer-events-auto flex items-center gap-1 max-w-full text-[12px] font-semibold leading-tight text-[#f0dcae] hover:text-white cursor-pointer transition-colors"
              title={townView ? 'Show another town' : 'Show another part of the world'}
            >
              <span className="truncate">{place}</span>
              <ChevronDownIcon size={9} />
            </button>
          ) : (
            <div className="truncate text-[12px] font-semibold leading-tight text-[#f0dcae]">
              {place}
            </div>
          )}
          {about && (
            <div className="truncate text-[10px] leading-tight text-text-label">{about}</div>
          )}
        </div>
      )}
      {pickerPos && (
        <PopoverMenu
          x={pickerPos.x}
          y={pickerPos.y}
          onClose={() => setPickerPos(null)}
          className="flex flex-col py-1 bg-bg-secondary border border-border rounded-md shadow-lg min-w-[190px] max-w-[260px] max-h-[60vh] overflow-y-auto text-[11px]"
        >
          {!townView &&
            regions.map((r) => (
              <button
                key={r.island}
                onClick={() => {
                  if (r.island === currentPos?.island) centerView();
                  else setLookAt({ island: r.island });
                  setPickerPos(null);
                }}
                className={menuItemClass}
              >
                <span className="flex-1 truncate">{r.name}</span>
                {r.island === currentPos?.island && (
                  <span className="text-[9px] text-[#f0aa3c]">you</span>
                )}
              </button>
            ))}
          {(townView ? towns : []).map((t) => (
            <button
              key={t.id}
              onClick={() => {
                openTown(t.id);
                setPickerPos(null);
              }}
              className={cn(menuItemClass, t.id === displayedTownId && 'text-[#e8a849]')}
            >
              <span className="flex-1 truncate">{t.name}</span>
              {t.id === town?.id && <span className="text-[9px] text-[#f0aa3c]">you</span>}
              <span className="text-[9px] text-text-dim">{t.roomCount} rooms</span>
            </button>
          ))}
        </PopoverMenu>
      )}

      {/* Map controls — bottom-right, like any map's */}
      <div
        className={cn(
          'absolute bottom-2 right-2 z-20 flex gap-1.5',
          low ? 'items-stretch' : 'flex-col items-end'
        )}
      >
        {townView && floors.length > 1 && (
          <div
            className={cn(
              'flex rounded-md border border-border bg-[#171512] shadow-lg overflow-hidden',
              low ? 'flex-row-reverse items-center' : 'flex-col items-stretch w-6'
            )}
            title="Browse floors (follows you when you take stairs)"
          >
            <button
              onClick={() => showFloor(floors[floorIdx + 1])}
              disabled={floorIdx < 0 || floorIdx >= floors.length - 1}
              className={cn(overlayBtn, 'text-[8px] text-text-dim')}
            >
              ▲
            </button>
            <span
              className={cn(
                'text-[10px] font-mono text-center leading-none py-0.5 min-w-5',
                !browsing && floor === playerFloor ? 'text-[#e8a849]' : 'text-text-label'
              )}
            >
              F{floor}
            </span>
            <button
              onClick={() => showFloor(floors[floorIdx - 1])}
              disabled={floorIdx <= 0}
              className={cn(overlayBtn, 'text-[8px] text-text-dim')}
            >
              ▼
            </button>
          </div>
        )}
        <div className="flex items-stretch rounded-md border border-border bg-[#171512] shadow-lg overflow-hidden">
          <button
            onClick={backToPlayer}
            className={cn(
              overlayBtn,
              away ? 'text-cyan text-[10px]' : 'text-text-label',
              backInWords && 'gap-1 px-2'
            )}
            title={away ? 'Show where you are, and follow you' : 'Center on you'}
          >
            <FocusIcon size={12} />
            {backInWords && 'Back to you'}
          </button>
          <button
            onClick={() => {
              setMenuOpen(false);
              setFullscreen((v) => !v);
            }}
            className={cn(overlayBtn, 'border-l border-border text-text-label')}
            title={fullscreen ? 'Exit full screen (Esc)' : 'Full screen map'}
          >
            {fullscreen ? <CollapseIcon size={11} /> : <ExpandIcon size={11} />}
          </button>
        </div>
      </div>

      {/* The walk under way — bottom-left */}
      {(activeWalk || traveling || offered || isLost) && (
        <div
          className={cn(
            'absolute bottom-2 left-2 z-20 flex flex-col items-start gap-1 text-[10px]',
            low && floors.length > 1 ? 'max-w-[calc(100%-150px)]' : 'max-w-[calc(100%-76px)]'
          )}
        >
          {isLost && (
            <span
              className="px-2 h-6 flex items-center rounded-md border border-red/40 text-red bg-[#171512]/90 shadow-lg"
              title={
                townView
                  ? 'The map does not know this room. Walk around and it finds you'
                  : 'The map does not know where you are. Move to terrain that stands out and it finds you'
              }
            >
              LOST
            </span>
          )}
          {(activeWalk || traveling) && (
            <div className="max-w-full h-6 flex items-stretch rounded-md border border-[#e8a849]/40 text-[#e8a849] bg-[#171512] shadow-lg overflow-hidden">
              <button
                onClick={goal?.show ?? undefined}
                disabled={!goal?.show}
                className="min-w-0 pl-2 pr-1 flex items-center gap-1.5 enabled:cursor-pointer enabled:hover:text-[#f0dcae] transition-colors"
                title={goal?.show ? `Show ${goal.name} on the map` : goal?.name}
              >
                <span className="truncate">{goal ? `To ${goal.name}` : 'Walking'}</span>
                {stepsLeft > 0 && (
                  <span className="shrink-0 text-text-label">{stepsLeft} left</span>
                )}
              </button>
              <button
                onClick={cancelActiveWalk}
                className="px-1.5 flex items-center hover:text-red hover:bg-white/[0.06] cursor-pointer transition-colors"
                title={traveling ? 'Stop the trip' : 'Stop walking'}
                aria-label={traveling ? 'Stop the trip' : 'Stop walking'}
              >
                <XIcon size={9} />
              </button>
            </div>
          )}
          {offered && (
            <div className="max-w-full h-6 flex items-stretch rounded-md border border-[#e8a849]/40 text-[#e8a849] bg-[#171512] shadow-lg overflow-hidden">
              <button
                onClick={resumeWalk}
                className="min-w-0 pl-2 pr-1 flex items-center cursor-pointer hover:text-[#f0dcae] transition-colors"
                title={`Go on to ${offered.label}`}
              >
                <span className="truncate">Go on to {offered.label}</span>
              </button>
              <button
                onClick={forgetStoppedWalk}
                className="px-1.5 flex items-center hover:text-red hover:bg-white/[0.06] cursor-pointer transition-colors"
                title="Leave it"
                aria-label="Leave the stopped walk"
              >
                <XIcon size={9} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (fullscreen) {
    // Widescreen popout — the DartMUD world is much wider than it is tall.
    // Everything works exactly as in the panel: pan/zoom, hover-to-inspect,
    // right-click walks, Ctrl+click clears, the gear menu, the works.
    return createPortal(
      <div
        data-over-window
        className="fixed inset-0 z-[9990] bg-black/60 flex items-center justify-center"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setFullscreen(false);
        }}
      >
        <div
          className="border border-[#e8a849]/30 rounded-lg bg-bg-primary flex flex-col overflow-hidden shadow-2xl"
          style={{ width: '94vw', height: '86vh', minWidth: 640, minHeight: 400 }}
        >
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-border-subtle shrink-0 text-[13px] font-semibold">
            {tabs}
            {tools}
          </div>
          {map}
        </div>
      </div>,
      document.body
    );
  }

  return (
    <div className={panelRootClass(isPinned)} style={!isPinned ? { width: 480 } : undefined}>
      <PanelHeader
        icon={<MapIcon size={12} />}
        title={tabs}
        badge={tools}
        panel="map"
        mode={mode}
      />
      {map}
    </div>
  );
});

/** What the lines and signs on the map mean */
function MapKey({ town }: { town: boolean }) {
  const signs: [sign: string, color: string, meaning: string][] = town
    ? [
        ['━', 'rgba(150, 135, 110, 0.9)', 'corridor'],
        ['╱', 'rgba(150, 135, 110, 0.6)', 'shortcut'],
        ['╌', 'rgba(150, 135, 110, 0.6)', 'not to scale'],
        ['╌', 'rgba(160, 120, 200, 0.9)', 'other way out'],
        ['┃', '#e8a849', 'door'],
        ['▲', '#c8b9a0', 'stairs'],
        ['╶', 'rgba(150, 135, 110, 0.5)', 'unexplored'],
        ['∩', 'rgba(160, 120, 200, 0.9)', 'portal'],
        ['⬡', WAY_OUT_COLOR, 'way outside'],
      ]
    : [
        ['⬡', '#e8c97a', 'has a town map'],
        ['◆', MARKER_COLOR, 'something here'],
        ['━', 'rgb(96, 158, 214)', 'river'],
        ['╌', 'rgb(205, 185, 150)', 'cliff'],
        ['━', '#e8a849', 'bridge'],
      ];
  return (
    <div className="text-[10px] leading-4 text-text-label">
      <div className="grid grid-cols-2 gap-x-3">
        {signs.map(([sign, color, meaning]) => (
          <span key={meaning} className="whitespace-nowrap">
            <span className="inline-block w-3 text-center" style={{ color }}>
              {sign}
            </span>{' '}
            {meaning}
          </span>
        ))}
      </div>
      <div className="mt-1">
        Right-click: go there
        <br />
        Shift+click: icon{town && ' and name'}
        {town && (
          <>
            <br />
            Click a way outside: the world map
            <br />
            Double-click stairs: that floor
            <br />
            Double-click a portal: where it leads
          </>
        )}
      </div>
    </div>
  );
}
