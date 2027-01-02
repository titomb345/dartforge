/**
 * useMapTracker — React hook that ties the room parsers, the localizers
 * and the map stores together: hex wilderness mapping and the town mapper.
 *
 * Every survey paints all visible hexes onto a global grid; position is
 * resolved by correlating each view against the already-painted map (see
 * hexLocalizer.ts). Town room blocks resolve through the town localizer
 * (townLocalizer.ts). Also owns the click-to-walk executors (hexWalk.ts,
 * townWalk.ts; their pacing: walkPacing.ts) and the trips between towns made
 * of them (journey.ts).
 *
 * Wiring rules this hook must keep in step with the corpus replay engine
 * (scripts/lib/townReplay.ts) — a difference here is a difference between
 * what the app does and what every measurement measured:
 *  - each output line goes to dispatchTownLine (the server lines the town
 *    engine reads directly), then the hex RoomParser, then the TownParser;
 *  - every sent command goes to both localizers (each gates itself);
 *  - a GMCP Room.Info first completes what the parsers hold half-read (it
 *    comes after its room's text), then goes to both localizers;
 *  - at every login line the town localizer that resolves the login burst
 *    starts a new session (onLogin) — after a character switch, the new
 *    character's: the stores switch at the login line, before the burst
 *    (mapSession.ts holds the input while the new map loads).
 */

import { useRef, useState, useCallback, useEffect, useMemo } from 'react';
import { RoomParser } from '../lib/roomParser';
import { HexLocalizer } from '../lib/hexLocalizer';
import { HexMapStore, type HexCell, type HexPos } from '../lib/hexMap';
import { getDirectionOffset, type Direction, type HexCoord } from '../lib/hexUtils';
import { DOOR_LOCKED_RE, type DoorAhead } from '../lib/doorSequence';
import type { PortalEnd } from '../lib/mapReaders';
import type { HexTerrainType } from '../lib/hexTerrainPatterns';
import { HexWalkExecutor } from '../lib/hexWalk';
import {
  JourneyExecutor,
  planJourney,
  travelDistances,
  type JourneyPlace,
  type Trip,
} from '../lib/journey';
import { PortalUse, type PortalLink } from '../lib/portals';
import { BoxWatcher } from '../lib/demonBoxes';
import { claimSharedMap } from '../lib/platform';
import { searchRooms as findRooms, type RoomSearchResult } from '../lib/roomSearch';
import { hexOfTown, type HexTown, type MapRegion, type WayOut } from '../lib/townDoorways';
import { TownParser } from '../lib/townParser';
import { TownLocalizer } from '../lib/townLocalizer';
import { dispatchTownLine } from '../lib/townLineEvents';
import { STILL_MOVING_MS, TownWalkExecutor } from '../lib/townWalk';
import { StoppedWalk } from '../lib/stoppedWalk';
import { MapStoreSession, type HeldMapInput } from '../lib/mapSession';
import { mapReaders } from '../lib/mapReaders';
import { TownMapStore, hexAnchorKey, roomTitle, type TownRoom } from '../lib/townMap';
import { SharedMapFile, type SharedMap } from '../lib/sharedMap';
import { whenAsked } from '../lib/unsaved';
import type { ManualLayout } from '../lib/townDisplayLayout';
import { handFuseOptions, planHandMerge, type MergeDoubt } from '../lib/townMapEdit';
import type { HexMarkerType, RoomIconType } from '../lib/mapMarkers';
import { type DataStore } from '../contexts/DataStoreContext';
import { parseRoomInfo } from '../lib/gmcpRoom';
import type { GmcpPayload } from '../types';

/** Idle time before a half-read survey / wrapped exits line is flushed (ms) */
const IDLE_FLUSH_MS = 400;

export interface WalkState {
  target: { q: number; r: number };
  remaining: number;
  /** Remaining route as hex coordinates (route preview) */
  path: { q: number; r: number }[];
}

/** Summary of the town the player is (or was last) in */
export interface TownSummary {
  id: number;
  name: string;
  roomId: number;
  roomName: string;
  floor: number;
  roomCount: number;
}

export interface MapTrackerState {
  /** Bumped on every map mutation — triggers canvas redraws */
  version: number;
  /** The hex the player is on, or the one their town is on */
  currentPos: HexPos | null;
  cellCount: number;
  visitedCount: number;
  islandCount: number;
  /** True when position is unknown (teleported into featureless terrain) */
  lost: boolean;
  /**
   * True while inside a town/building (set by exits-line rooms, cleared by
   * the next wilderness survey). Hex movement doesn't apply indoors.
   */
  indoors: boolean;
  walking: WalkState | null;
  /** Town the player is in (or was last in — persists while outdoors) */
  town: TownSummary | null;
  /** Total towns mapped for this character */
  townCount: number;
  /** Inside a town but the room couldn't be identified */
  townLost: boolean;
  /** The town localizer is tracking a room (false outdoors, with the town
   *  mapper off, and after a login or a re-enable until a block resolves) */
  townActive: boolean;
  /** Active town walk — `path` holds the remaining rooms (route preview) */
  townWalking: { remaining: number; path: number[] } | null;
  /** Where the trip under way goes (between towns, or out of one: its walks
   *  show as `walking` / `townWalking`), null when there is none */
  traveling: Trip | null;
  /** Where the walk or trip went that stopped on the way, to go on with it */
  stoppedWalk: { label: string } | null;
}

export interface MapTrackerActions {
  /**
   * Feed an ANSI-stripped line (leading whitespace preserved!).
   * `raw` is the same line with ANSI codes, for color-based river detection.
   */
  feedLine: (line: string, raw?: string) => void;
  /** Track an outgoing command (all sends — user, triggers, walk steps) */
  trackCommand: (command: string) => void;
  /** The door a move sent now would meet, null when the map knows of none */
  doorAhead: (command: string) => DoorAhead | null;
  /** "open w door" with the word this door goes by ("open w gate") */
  withDoorWord: (command: string) => string;
  /** A GMCP message arrived (only Room.Info is used), in stream order with
   *  the lines: call it after the text that came before it */
  feedGmcp: (payload: GmcpPayload) => void;
  /**
   * A login line named the character — call it synchronously, BEFORE the
   * rest of the login chunk is filtered: when it is not the character whose
   * map is loaded, the stores switch now and input is held until the map
   * has loaded. (The activeCharacter effect does the same for switches that
   * happen outside a login.)
   */
  beginCharacter: (name: string) => void;
  /** A login line arrived (a new server session) — call it right after
   *  beginCharacter, before the login chunk is filtered */
  /** A login line; `resumed`: "reconnecting to old object" */
  noteLogin: (resumed: boolean) => void;
  // (`island`, in all that take one: a piece of the world map not joined to
  // the one the player is on; left out, the player's)
  /** The maps themselves, to be read and never changed (mapNews.ts) */
  getStores: () => { hexes: HexMapStore; towns: TownMapStore };
  /** The pieces of the world map, biggest first */
  getRegions: () => MapRegion[];
  /** Cells of an island */
  getCells: (island?: number) => HexCell[];
  /** Cell lookup on an island */
  getCellAt: (q: number, r: number, island?: number) => HexCell | undefined;
  /** Path from the player to a cell on the current island */
  findPathTo: (q: number, r: number) => Direction[] | null;
  /** Walk the player to a hex, one confirmed step at a time (from inside a
   *  town: out of it first; to another island: through portals). `name`:
   *  what to call the hex on the way */
  walkTo: (q: number, r: number, island?: number, name?: string) => void;
  /** The places with a town map on an island ("q,r" -> them) */
  getHexTowns: (island?: number) => ReadonlyMap<string, HexTown[]>;
  cancelWalk: () => void;
  setCellNotes: (q: number, r: number, notes: string) => void;
  /**
   * Clear a hex's blocked-direction AND river/cliff marks (both sides of
   * each edge). Correct data re-detects on the next survey there.
   */
  clearBlockedAt: (q: number, r: number, island?: number) => void;
  /** Hexes set by hand, as cells to draw (HexMapStore.byHand) */
  getCellsByHand: (island?: number) => readonly HexCell[];
  /** What the player set a hex to */
  getTerrainByHand: (q: number, r: number, island?: number) => HexTerrainType | null;
  /** The hexes of the gap a hex is in, null when it is open */
  getGapAt: (q: number, r: number, island?: number) => HexCoord[] | null;
  /** Set hexes the game has not shown; null makes them gaps again */
  setByHand: (hexes: HexCoord[], terrain: HexTerrainType | null, island?: number) => void;
  /** Set a hex's landmark marker ('none' = remove, null = back to auto) */
  setMarkerAt: (
    q: number,
    r: number,
    marker: HexMarkerType | 'none' | null,
    island?: number
  ) => void;
  /** What clearPlacesAt would remove: landmarks and entrances to towns */
  getPlacesAt: (q: number, r: number, island?: number) => string[];
  /** Clear a hex's icon, landmarks and entrances to towns; the hex stays */
  clearPlacesAt: (q: number, r: number, island?: number) => void;
  clearMap: () => void;
  /** Center request — bumps a counter to signal MapCanvas to re-center */
  centerOnPlayer: () => void;
  centerVersion: number;
  /** Whose maps these are (keys the remembered views, see lib/mapViews.ts) */
  mapOwner: string;
  // --- Town mapper ---
  /** All mapped towns (for the browse picker), biggest first */
  getTowns: () => { id: number; name: string; roomCount: number }[];
  /** Rooms of a town (default: the player's town; canvas filters by floor) */
  getTownRooms: (townId?: number) => TownRoom[];
  /** Sorted floor indices of a town (default: the player's town) */
  getTownFloors: (townId?: number) => number[];
  /** Walk the player to a room, one confirmed step at a time: of the town
   *  they are in, or of another one, over the world map */
  walkToRoom: (townId: number, roomId: number) => void;
  /** Find rooms and places on every town map, nearest to the player first */
  searchRooms: (text: string) => RoomSearchResult;
  /** Go on with the walk or trip that stopped (`stoppedWalk`) */
  resumeWalk: () => void;
  /** Offer it no more */
  forgetStoppedWalk: () => void;
  /** Stop the trip between towns */
  cancelTravel: () => void;
  cancelTownWalk: () => void;
  renameTown: (name: string, townId?: number) => void;
  /** Delete a town's map entirely (default: the player's town) */
  deleteTown: (townId?: number) => void;
  /** Set a room's icon ('none' = remove, null = back to auto) */
  setRoomIcon: (townId: number, roomId: number, icon: RoomIconType | 'none' | null) => void;
  /** Give a room a name of the player's own ('' takes it away) */
  setRoomLabel: (townId: number, roomId: number, label: string) => void;
  /** Forget the demon boxes seen in a room */
  forgetBoxes: (townId: number, roomId: number) => void;
  // --- Town map editor ---
  /** The town's hand-arranged room cells (null: drawn automatically) */
  getTownLayout: (townId: number) => ManualLayout | null;
  /** The town itself, as a key for what must stay with it and not with
   *  its id (the editor's Ctrl+Z history: another character's map reuses
   *  the ids); null when there is no such town */
  getTownKey: (townId: number) => object | null;
  /** Save a hand-arranged layout (null: back to automatic) */
  setTownLayout: (townId: number, cells: ManualLayout | null) => void;
  /** The rooms that lead out to the hexes, and how */
  getWaysOut: (townId: number) => ReadonlyMap<number, WayOut>;
  /** Where the portals of a room lead, as far as anybody has gone through */
  getPortalsFrom: (townId: number, roomId: number) => PortalEnd[];
  /** Rooms nothing leads into that copy a room the map does reach */
  getUnreachableCopies: (townId: number) => ReadonlySet<number>;
  /** What merging `dupId` into `keepId` would do: the rooms it folds, and why the map
   *  doubts it, if it does (null: they can't be one room, see planHandMerge) */
  planRoomMerge: (
    townId: number,
    dupId: number,
    keepId: number
  ) => { count: number; doubt: MergeDoubt | null } | null;
  /** Merge a copy into the room it copies; returns the rooms folded */
  mergeRooms: (townId: number, dupId: number, keepId: number) => number;
  /** Delete rooms (never the one the player stands in); returns the rooms deleted */
  deleteRooms: (townId: number, roomIds: readonly number[]) => number;
}

const neverHeld = () => false;

/** The object it was, when it is the same place: the map only follows real moves */
function samePos(before: HexPos | null, now: HexPos | null): HexPos | null {
  const same =
    before && now && before.island === now.island && before.q === now.q && before.r === now.r;
  return same ? before : now;
}

export function useMapTracker(
  dataStore: DataStore,
  activeCharacter: string | null,
  /** Sends a movement command (hex dirs, room dirs, or named exits like "back") */
  sendDirection: (dir: string) => Promise<void>,
  echo: (message: string) => void,
  /** Keyring slots the auto-door sequence tries (see /door) */
  doorKeys = 5,
  /** Kill switch: false = hex mapping only, town blocks are ignored */
  townMapperEnabled = true,
  /**
   * True while the client holds outgoing commands (the action blocker,
   * during a cast): walks wait instead of queueing steps behind it — queued,
   * they counted as sent, then went out untracked as "manual movement"
   */
  sendsHeld: () => boolean = neverHeld
): MapTrackerState & MapTrackerActions {
  const mapRef = useRef<HexMapStore>(new HexMapStore());
  const localizerRef = useRef<HexLocalizer>(new HexLocalizer(mapRef.current));
  const townMapRef = useRef<TownMapStore>(new TownMapStore());
  const townLocalizerRef = useRef<TownLocalizer>(new TownLocalizer(townMapRef.current));
  const [state, setState] = useState<MapTrackerState>({
    version: 0,
    currentPos: null,
    cellCount: 0,
    visitedCount: 0,
    islandCount: 0,
    lost: false,
    indoors: false,
    walking: null,
    town: null,
    townCount: 0,
    townLost: false,
    townActive: false,
    townWalking: null,
    traveling: null,
    stoppedWalk: null,
  });
  const [centerVersion, setCenterVersion] = useState(0);

  const parserRef = useRef<RoomParser | null>(null);
  const townParserRef = useRef<TownParser | null>(null);
  // The walk executors (driven by parser events and sends, not renders)
  const hexWalkRef = useRef<HexWalkExecutor | null>(null);
  const townWalkRef = useRef<TownWalkExecutor | null>(null);
  const journeyRef = useRef<JourneyExecutor | null>(null);
  const stoppedRef = useRef(new StoppedWalk());
  const onWalkStopped = useCallback((reason: string) => stoppedRef.current.onStopped(reason), []);
  /** How far everything is, for the search: null once anything came in or went out */
  const distancesRef = useRef<ReturnType<typeof travelDistances> | null>(null);
  /** Indoors, after the map of that town was deleted: the hex it is on */
  const keptHexRef = useRef<HexPos | null>(null);
  const sessionRef = useRef<MapStoreSession<SharedMap> | null>(null);
  const portalUseRef = useRef(new PortalUse());
  const boxesRef = useRef(new BoxWatcher());
  /** Which characters' own old maps the live stores hold (sharedMap.ts) */
  const joinedRef = useRef<Record<string, number>>({});
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** While held input replays: its own time (the localizers' clock) */
  const clockRef = useRef<number | null>(null);

  const dataStoreRef = useRef(dataStore);
  dataStoreRef.current = dataStore;
  const sendDirectionRef = useRef(sendDirection);
  sendDirectionRef.current = sendDirection;
  const doorKeysRef = useRef(doorKeys);
  doorKeysRef.current = doorKeys;
  const townEnabledRef = useRef(townMapperEnabled);
  townEnabledRef.current = townMapperEnabled;
  const echoRef = useRef(echo);
  echoRef.current = echo;
  const sendsHeldRef = useRef(sendsHeld);
  sendsHeldRef.current = sendsHeld;

  const now = useCallback(() => clockRef.current ?? Date.now(), []);

  /** Where the player stands, when the map knows */
  const playerPlace = useCallback((): JourneyPlace | null => {
    const town = townLocalizerRef.current;
    const pos = townMapRef.current.pos;
    if (town.active) return !town.lost && pos ? { kind: 'room', pos } : null;
    const hex = localizerRef.current;
    if (hex.indoors || hex.lost || hex.waitingForRoomInfo || !mapRef.current.pos) return null;
    return { kind: 'hex', hex: mapRef.current.pos };
  }, []);

  // Sync summary state from refs to React state
  const syncState = useCallback(() => {
    distancesRef.current = null;
    const map = mapRef.current;
    const walk = hexWalkRef.current?.progress ?? null;
    let hexWalkPath: { q: number; r: number }[] = [];
    if (walk && map.pos) {
      let q = map.pos.q;
      let r = map.pos.r;
      hexWalkPath = walk.remaining.map((d) => {
        const o = getDirectionOffset(d);
        q += o.dq;
        r += o.dr;
        return { q, r };
      });
    }
    const townMap = townMapRef.current;
    const townPos = townMap.pos;
    let town: TownSummary | null = null;
    if (townPos) {
      const t = townMap.get(townPos.townId);
      const r = t?.rooms.get(townPos.roomId);
      if (t && r) {
        town = {
          id: t.id,
          name: t.name,
          roomId: r.id,
          roomName: roomTitle(r),
          floor: r.z,
          roomCount: t.rooms.size,
        };
      }
    }
    const townWalking = townWalkRef.current?.progress ?? null;
    const inTown =
      localizerRef.current.indoors && townLocalizerRef.current.active && townEnabledRef.current;
    if (townPos || !localizerRef.current.indoors) keptHexRef.current = null;
    const townHex =
      inTown && townPos ? hexOfTown(townPos, map.pos, townMap, map) : keptHexRef.current;
    const stopped = stoppedRef.current.offer(playerPlace(), (target) =>
      target.kind === 'room'
        ? !!townMap.get(target.townId)?.rooms.has(target.roomId)
        : !!map.get(target.hex.island, target.hex.q, target.hex.r)
    );
    setState((prev) => ({
      version: prev.version + 1,
      currentPos: samePos(prev.currentPos, townHex ?? map.pos),
      cellCount: map.size,
      visitedCount: map.visitedCount,
      islandCount: map.islandCount,
      lost: localizerRef.current.lost,
      indoors: localizerRef.current.indoors,
      walking: walk
        ? {
            target: walk.target,
            remaining: walk.remaining.length,
            path: hexWalkPath,
          }
        : null,
      town,
      townCount: townMap.towns.size,
      townLost: townLocalizerRef.current.lost,
      townActive: townLocalizerRef.current.active,
      townWalking,
      traveling: journeyRef.current?.trip ?? null,
      stoppedWalk: stopped && { label: stopped.label },
    }));
  }, [playerPlace]);

  // ---------------------------------------------------------------------
  // Store ownership (whose map the refs hold; load / save / held input)
  // ---------------------------------------------------------------------

  const session = useCallback((): MapStoreSession<SharedMap> => sessionRef.current!, []);
  const scheduleSave = useCallback(() => session().scheduleSave(), [session]);

  // ---------------------------------------------------------------------
  // Walk executors
  // ---------------------------------------------------------------------

  const hexWalk = useCallback((): HexWalkExecutor => {
    if (!hexWalkRef.current) {
      hexWalkRef.current = new HexWalkExecutor({
        send: (dir) => sendDirectionRef.current(dir),
        sendsHeld: () => sendsHeldRef.current(),
        echo: (message) => echoRef.current(message),
        changed: () => syncState(),
        stopped: onWalkStopped,
      });
    }
    return hexWalkRef.current;
  }, [syncState, onWalkStopped]);

  const townWalk = useCallback((): TownWalkExecutor => {
    if (!townWalkRef.current) {
      townWalkRef.current = new TownWalkExecutor({
        map: () => townMapRef.current,
        localizer: () => townLocalizerRef.current,
        send: (cmd) => sendDirectionRef.current(cmd),
        doorKeys: () => doorKeysRef.current,
        sendsHeld: () => sendsHeldRef.current(),
        indoors: () => localizerRef.current.indoors,
        echo: (message) => echoRef.current(message),
        changed: () => syncState(),
        stopped: onWalkStopped,
        // (Indoors no hex walk is under way: entering stopped it)
        starting: () => hexWalk().cancel(),
      });
    }
    return townWalkRef.current;
  }, [syncState, onWalkStopped, hexWalk]);

  /** The portals the character playing can take: none until they were seen
   *  lighting one */
  const portals = useCallback((): PortalLink[] => {
    const towns = townMapRef.current;
    const who = sessionRef.current?.owner;
    return who && towns.portalUsers.has(who) ? towns.portalLinks() : [];
  }, []);

  const journey = useCallback((): JourneyExecutor => {
    if (!journeyRef.current) {
      journeyRef.current = new JourneyExecutor({
        towns: () => townMapRef.current,
        hexes: () => mapRef.current,
        place: playerPlace,
        oldestMove: () => {
          const town = townLocalizerRef.current;
          if (town.active) return town.pendingMoves.find((m) => m.kind !== 'look')?.at ?? null;
          return localizerRef.current.pendingMoves[0]?.at ?? null;
        },
        townWalk,
        hexWalk,
        send: (cmd) => sendDirectionRef.current(cmd),
        sendsHeld: () => sendsHeldRef.current(),
        doorKeys: () => doorKeysRef.current,
        portals,
        echo: (message) => echoRef.current(message),
        changed: () => syncState(),
        stopped: onWalkStopped,
      });
    }
    return journeyRef.current;
  }, [syncState, onWalkStopped, playerPlace, portals, townWalk, hexWalk]);

  // ---------------------------------------------------------------------
  // Parser wiring
  // ---------------------------------------------------------------------

  /** Hex the player is parked on — the anchor key for town entries */
  const currentAnchor = useCallback((): string | null => {
    const pos = mapRef.current.pos;
    if (!pos || localizerRef.current.lost) return null;
    return hexAnchorKey(pos.island, pos.q, pos.r);
  }, []);

  /**
   * A room's exits line read while aboard a boat, held from the hex engine
   * until the town engine says whose room it is (the hex parser sees the
   * line first): a boat's room is no building (the hex map stays outdoors:
   * the boat is on it), the dock the player steps off onto is.
   */
  const heldTownRoomRef = useRef<number | null>(null);

  const makeTownParser = useCallback(
    () =>
      new TownParser((block) => {
        const res = townLocalizerRef.current.onRoomBlock(block, currentAnchor(), now());
        boxesRef.current.onRoom(
          res.kind === 'lost' ? null : (townMapRef.current.room(res.pos) ?? null),
          now()
        );
        const held = heldTownRoomRef.current;
        heldTownRoomRef.current = null;
        if (held !== null && res.kind !== 'aboard') {
          // Ashore: indoors, but no hex move led here (the pending ones are rows)
          localizerRef.current.onTownRoom(held, false);
          hexWalk().cancel('entered a building');
        }
        // (The far side of a doorway is the trip's, not a walk's step)
        if (!journey().onRoom(res)) townWalk().onResolution(res);
        syncState();
        scheduleSave();
      }),
    [currentAnchor, now, townWalk, hexWalk, journey, syncState, scheduleSave]
  );

  const makeHexParser = useCallback(
    () =>
      new RoomParser((event) => {
        const localizer = localizerRef.current;
        switch (event.type) {
          case 'survey': {
            heldTownRoomRef.current = null;
            townLocalizerRef.current.onWilderness();
            boxesRef.current.onRoom(null, now());
            townWalk().onWilderness();
            const wasWaiting = localizer.waitingForRoomInfo;
            const res = localizer.onSurvey({
              art: event.art,
              description: event.description,
              now: now(),
              // Out of a town: the hexes leaving that room led to before
              exitHexes: townLocalizerRef.current.exitHexes(),
            });
            // Learn "leaving room R puts you on hex H" for instant re-entry.
            // A survey waiting for its Room.Info learns it when placed; one
            // this survey replaced (placed by terrain) never learns it.
            if (wasWaiting) townLocalizerRef.current.noteOutdoorPosition(null);
            else if (!localizer.waitingForRoomInfo) {
              townLocalizerRef.current.noteOutdoorPosition(currentAnchor());
            }
            hexWalk().onResolution(res);
            journey().onOutdoors();
            syncState();
            scheduleSave();
            break;
          }
          case 'move-failed':
            journey().onMoveFailed();
            if (townLocalizerRef.current.active) {
              // Indoors: the failure belongs to a room move, not a hex move
              townLocalizerRef.current.onMoveFailed(event.shut);
              townWalk().onMoveFailed();
            } else {
              localizer.onMoveFailed(event.hard);
              hexWalk().cancel('movement blocked');
              if (event.hard) {
                syncState();
                scheduleSave();
              }
            }
            break;
          case 'forced-move':
            localizer.trackForcedMove(event.dir, now());
            break;
          case 'unseen-move':
            hexWalk().onResolution(localizer.onUnseenMove(now()));
            syncState();
            scheduleSave();
            break;
          case 'town-room':
            if (townEnabledRef.current && townLocalizerRef.current.aboard) {
              heldTownRoomRef.current = now(); // see heldTownRoomRef
              break;
            }
            localizer.onTownRoom(now());
            hexWalk().cancel('entered a building');
            syncState();
            scheduleSave();
            break;
        }
      }),
    [now, townWalk, currentAnchor, hexWalk, journey, syncState, scheduleSave]
  );

  if (!townParserRef.current) townParserRef.current = makeTownParser();
  if (!parserRef.current) parserRef.current = makeHexParser();

  const clearIdleFlush = useCallback(() => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  }, []);

  /**
   * The MUD's trailing prompt has no newline, so a survey (or wrapped exits
   * line) without a clean terminator would wait for the NEXT output burst.
   * Flush once the stream goes idle instead (both flushes are no-ops when
   * nothing is pending) — never while a map loads (held input replays
   * first), and the town parser only while the town mapper is on.
   */
  const armIdleFlush = useCallback(() => {
    clearIdleFlush();
    const townPending = townEnabledRef.current && townParserRef.current?.hasPending();
    if (!parserRef.current?.hasPendingSurvey() && !townPending) return;
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      if (sessionRef.current?.holding) return;
      parserRef.current?.flushPending();
      if (townEnabledRef.current) townParserRef.current?.flushPending();
    }, IDLE_FLUSH_MS);
  }, [clearIdleFlush]);

  /** One output line through the live pipeline — the replay engine's order */
  const processLine = useCallback(
    (line: string, raw?: string) => {
      distancesRef.current = null;
      if (townEnabledRef.current) {
        const who = sessionRef.current?.owner;
        if (portalUseRef.current.onLine(line, now()) && who) {
          const { portalUsers } = townMapRef.current;
          if (!portalUsers.has(who)) {
            portalUsers.add(who);
            scheduleSave();
          }
        }
        const events = dispatchTownLine(line, townLocalizerRef.current, now());
        if (events.length > 0) {
          // On a boat the hex map counts rows again (see HexLocalizer.onBoardBoat)
          if (events.some((e) => e.kind === 'board')) localizerRef.current.onBoardBoat();
          if (events.some((e) => e.kind === 'portal' || e.kind === 'teleport')) {
            localizerRef.current.onTransit();
          }
          journey().onLineEvents(events);
          townWalk().onLineEvents(events);
          // A dark step moves the position, a portal marks its room
          if (events.some((e) => e.kind === 'dark' || e.kind === 'portal' || e.kind === 'board')) {
            syncState();
            scheduleSave();
          }
        }
      }
      if (DOOR_LOCKED_RE.test(line)) townLocalizerRef.current.onDoorLocked();
      parserRef.current?.feedLine(line, raw);
      if (townEnabledRef.current) {
        townParserRef.current?.feedLine(line);
        // (After the parser: the line may have finished the room before it)
        if (boxesRef.current.onLine(line, now())) {
          syncState();
          scheduleSave();
        }
      }
      armIdleFlush();
    },
    [now, townWalk, journey, syncState, scheduleSave, armIdleFlush]
  );

  /** One sent command through both localizers */
  const processCommand = useCallback(
    (command: string) => {
      distancesRef.current = null;
      const t = now();
      // A move the walks did not send is the player taking over
      hexWalk().onCommand(command);
      if (townEnabledRef.current) townWalk().onCommand(command, t);
      journey().onCommand(command);
      // Each localizer gates itself (town only queues while indoors, hex
      // only while outdoors), so both can safely see every command.
      if (!townEnabledRef.current || !townLocalizerRef.current.trackCommand(command, t)) {
        localizerRef.current.trackCommand(command, t);
      }
    },
    [now, hexWalk, townWalk, journey]
  );

  /**
   * The game's Room.Info for the room the player stands in (it follows that
   * room's text). Both localizers check it against what they decided and
   * learn from it (hexLocalizer.ts and townLocalizer.ts, onRoomInfo).
   */
  const processRoomInfo = useCallback(
    (data: string) => {
      const info = parseRoomInfo(data);
      if (!info) return;
      distancesRef.current = null;
      // The text before the message is complete: a survey waiting for its
      // end, or a wrapped exits line, is resolved first
      clearIdleFlush();
      parserRef.current?.flushPending();
      if (townEnabledRef.current) townParserRef.current?.flushPending();
      let changed = false;
      const wasLost = localizerRef.current.lost;
      const hex = localizerRef.current.onRoomInfo(info, now());
      if (!wasLost && localizerRef.current.lost) {
        // The message proved the position wrong and dropped it (with any
        // addresses learned on a terrain guess): the panel must stop showing
        // it, and a walk's route from it is void
        hexWalk().cancel('position lost');
        changed = true;
      }
      if (hex.survey) {
        // A survey that waited for this message is placed now
        townLocalizerRef.current.noteOutdoorPosition(currentAnchor());
        hexWalk().onResolution(hex.survey);
        journey().onOutdoors();
        changed = true;
      }
      if (hex.kind === 'corrected' || hex.kind === 'merged') {
        hexWalk().cancel('map corrected');
        // Right after a town exit placed wrong, that exit's hex moves with
        // the position (not after a dark step: the exit's hex was right)
        if (!hex.stepped) townLocalizerRef.current.onOutdoorCorrected(currentAnchor());
        changed = true;
      }
      if (hex.kind === 'relocalized' && !hex.survey) {
        // Lost, and placed by the message: the walk's route is void
        hexWalk().cancel('position lost');
      }
      if (hex.learned > 0 || hex.kind === 'relocalized' || hex.kind === 'repaired') changed = true;
      if (townEnabledRef.current) {
        const town = townLocalizerRef.current.onRoomInfo(info);
        if (town.kind === 'fused' || town.kind === 'moved' || town.kind === 'relocalized') {
          townWalk().onMapCorrected();
          changed = true;
        } else if (town.unseen) {
          // The usual reply in a known room: no render for it
          scheduleSave();
        } else if (town.kind !== 'ignored') {
          // Saved state may have changed whatever the outcome: a number
          // stamped, made firm ('confirmed'), or taken off a room that held
          // it under another name or lost a refused fold
          changed = true;
        }
      }
      if (changed) {
        syncState();
        scheduleSave();
      }
    },
    [now, clearIdleFlush, currentAnchor, hexWalk, townWalk, journey, syncState, scheduleSave]
  );

  /** A new server session: the town localizer that resolves its burst resets */
  const applyLogin = useCallback(
    (resumed: boolean) => {
      // (Of a trip the lost connection cut off, the rest can still be walked)
      if (!resumed) stoppedRef.current.drop();
      journey().cancel();
      hexWalk().cancel();
      townWalk().cancel();
      townLocalizerRef.current.onLogin();
      // Whether this session sends Room.Info is seen afresh
      localizerRef.current.onLogin(resumed);
      syncState();
    },
    [hexWalk, townWalk, journey, syncState]
  );

  const fileRef = useRef<SharedMapFile | null>(null);
  if (!sessionRef.current) {
    const file = (fileRef.current = new SharedMapFile(
      () => dataStoreRef.current,
      (message) => echoRef.current(message),
      claimSharedMap
    ));
    sessionRef.current = new MapStoreSession<SharedMap>({
      load: (character, stale) => file.load(character, stale),
      install: (stores) => {
        // A walk planned on the old map, and parser state from its session
        // (a half-read block), must not carry over
        stoppedRef.current.drop();
        journey().cancel();
        hexWalk().cancel();
        townWalk().cancel();
        clearIdleFlush();
        mapRef.current = stores?.hex ?? new HexMapStore();
        localizerRef.current = new HexLocalizer(mapRef.current);
        townMapRef.current = stores?.town ?? new TownMapStore();
        joinedRef.current = stores?.joined ?? {};
        townLocalizerRef.current = new TownLocalizer(townMapRef.current);
        // Town anchors follow world-map islands when they join
        const town = townMapRef.current;
        mapRef.current.onIslandsMerged = (from, into, dq, dr) =>
          town.rekeyAnchors(from, into, dq, dr);
        parserRef.current = makeHexParser();
        townParserRef.current = makeTownParser();
        syncState();
      },
      save: (character) => {
        file.save(character, {
          hex: mapRef.current,
          town: townMapRef.current,
          joined: joinedRef.current,
        });
      },
      replay: (input: HeldMapInput) => {
        clockRef.current = input.at;
        try {
          if (input.kind === 'line') processLine(input.line, input.raw);
          else if (input.kind === 'command') processCommand(input.command);
          else if (input.kind === 'room-info') processRoomInfo(input.data);
          else applyLogin(input.resumed ?? false);
        } finally {
          clockRef.current = null;
        }
      },
      loadFailed: (character, error) => {
        console.error(`Failed to load the map for ${character}:`, error);
        echoRef.current(
          `[Map] Could not load the map. Mapping goes on without saving; the map is read again at your next login.`
        );
      },
    });
  }

  // Before the data folder changes or a backup is restored: the map as it is
  useEffect(
    () =>
      whenAsked(() => {
        session().flush();
        return fileRef.current?.saved();
      }),
    [session]
  );

  // Load on character change. A data-dir change (new dataStore identity)
  // reloads the same character's map from the new place.
  const loadedStoreRef = useRef(dataStore);
  useEffect(() => {
    const dirChanged = loadedStoreRef.current !== dataStore;
    loadedStoreRef.current = dataStore;
    if (activeCharacter) session().begin(activeCharacter, dirChanged);
  }, [activeCharacter, dataStore, session]);

  // Unmount: pending changes go to the owner's file
  useEffect(() => () => session().flush(), [session]);

  // Kill switch flip (either way): stop any town walk, start the town
  // parser over (a block half-read before the flip must not be emitted
  // into a reset localizer) and clear the localizer's transient state
  // (queue, indoors flag). Mapped town data is untouched — turning the
  // mapper back on resumes from the persisted map at the next room block.
  const townEnabledSeenRef = useRef(townMapperEnabled);
  useEffect(() => {
    if (townEnabledSeenRef.current === townMapperEnabled) return;
    townEnabledSeenRef.current = townMapperEnabled;
    journey().cancel();
    townWalk().cancel();
    townParserRef.current = makeTownParser();
    townLocalizerRef.current.reset();
    syncState();
  }, [townMapperEnabled, townWalk, journey, makeTownParser, syncState]);

  // ---------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------

  const feedLine = useCallback(
    (line: string, raw?: string) => {
      if (session().hold({ kind: 'line', line, raw, at: Date.now() })) return;
      processLine(line, raw);
    },
    [session, processLine]
  );

  const trackCommand = useCallback(
    (command: string) => {
      if (session().hold({ kind: 'command', command, at: Date.now() })) return;
      processCommand(command);
    },
    [session, processCommand]
  );

  const doorAhead = useCallback(
    (command: string) =>
      townEnabledRef.current ? townLocalizerRef.current.doorAhead(command) : null,
    []
  );
  const withDoorWord = useCallback(
    (command: string) =>
      townEnabledRef.current ? townLocalizerRef.current.withDoorWord(command) : command,
    []
  );

  const feedGmcp = useCallback(
    (payload: GmcpPayload) => {
      if (payload.package !== 'Room.Info') return;
      if (session().hold({ kind: 'room-info', data: payload.data, at: Date.now() })) return;
      processRoomInfo(payload.data);
    },
    [session, processRoomInfo]
  );

  const beginCharacter = useCallback((name: string) => void session().begin(name), [session]);

  const noteLogin = useCallback(
    (resumed: boolean) => {
      if (session().hold({ kind: 'login', at: Date.now(), resumed })) return;
      applyLogin(resumed);
    },
    [session, applyLogin]
  );

  /** Reading the maps (shared with the phone) */
  const [readers] = useState(() =>
    mapReaders(() => ({ hexes: mapRef.current, towns: townMapRef.current }))
  );
  const { homeIsland, getHexTowns } = readers;

  const findPathTo = useCallback((q: number, r: number): Direction[] | null => {
    const map = mapRef.current;
    if (!map.pos) return null;
    return map.findPath(map.pos, { island: map.pos.island, q, r });
  }, []);

  const walkTo = useCallback(
    (q: number, r: number, island?: number, name?: string) => {
      const map = mapRef.current;
      const { active } = townLocalizerRef.current;
      const hex = { island: island ?? homeIsland(), q, r };
      const label =
        name ?? getHexTowns(hex.island).get(`${q},${r}`)?.[0].name ?? 'the hex you clicked';
      const away = map.pos !== null && island !== undefined && island !== map.pos.island;
      if ((localizerRef.current.indoors && active && townEnabledRef.current) || away) {
        // Inside a town the map knows: out of it first (this character may
        // not have been outside yet). To another piece of the map: only
        // portals go there
        stoppedRef.current.asked({ kind: 'hex', hex }, label);
        journey().start({ kind: 'hex', hex }, label);
        return;
      }
      journey().cancel();
      if (localizerRef.current.indoors) {
        echoRef.current('[Map] You are indoors. Step outside to walk.');
        return;
      }
      if (localizerRef.current.lost || !map.pos) {
        echoRef.current('[Map] Cannot walk: position unknown.');
        return;
      }
      if (map.pos.q === q && map.pos.r === r) {
        echoRef.current('[Map] You are already there.');
        return;
      }
      // Moves on their way would take the new walk past its first hexes
      hexWalk().cancel('new destination');
      const last = localizerRef.current.pendingMoves.slice(-1)[0];
      if (last && now() - last.at < STILL_MOVING_MS) {
        echoRef.current('[Map] Still moving...');
        return;
      }
      const target = { kind: 'hex', hex: { island: map.pos.island, q, r } } as const;
      const from = { kind: 'hex', hex: map.pos } as const;
      const trip = planJourney(from, target, townMapRef.current, map, portals());
      if (!('error' in trip) && trip.portals > 0) {
        stoppedRef.current.asked(target, label);
        journey().start(target, label);
        return;
      }
      const path = map.findPath(map.pos, target.hex);
      if (!path || path.length === 0) {
        echoRef.current('[Map] No known way there over land.');
        return;
      }
      stoppedRef.current.asked(target, label);
      hexWalk().start(path, { q, r });
    },
    [homeIsland, hexWalk, journey, getHexTowns, now, portals]
  );

  const setCellNotes = useCallback(
    (q: number, r: number, notes: string) => {
      const map = mapRef.current;
      const island = map.pos?.island ?? map.primaryIsland();
      map.setNotes(island, q, r, notes);
      syncState();
      scheduleSave();
    },
    [syncState, scheduleSave]
  );

  const clearBlockedAt = useCallback(
    (q: number, r: number, island = homeIsland()) => {
      const map = mapRef.current;
      map.clearBlocked(island, q, r);
      map.clearOverlayMarks(island, q, r);
      syncState();
      scheduleSave();
    },
    [homeIsland, syncState, scheduleSave]
  );

  const clearPlacesAt = useCallback(
    (q: number, r: number, island = homeIsland()) => {
      const map = mapRef.current;
      map.clearPlaces(island, q, r);
      townMapRef.current.forgetHex(hexAnchorKey(island, q, r));
      syncState();
      scheduleSave();
    },
    [homeIsland, syncState, scheduleSave]
  );

  const setByHand = useCallback(
    (hexes: HexCoord[], terrain: HexTerrainType | null, island = homeIsland()) => {
      mapRef.current.setByHand(island, hexes, terrain);
      syncState();
      scheduleSave();
    },
    [homeIsland, syncState, scheduleSave]
  );

  const setMarkerAt = useCallback(
    (q: number, r: number, marker: HexMarkerType | 'none' | null, island = homeIsland()) => {
      mapRef.current.setMarker(island, q, r, marker);
      syncState();
      scheduleSave();
    },
    [homeIsland, syncState, scheduleSave]
  );

  const setRoomIcon = useCallback(
    (townId: number, roomId: number, icon: RoomIconType | 'none' | null) => {
      townMapRef.current.setRoomIcon(townId, roomId, icon);
      syncState();
      scheduleSave();
    },
    [syncState, scheduleSave]
  );

  const setRoomLabel = useCallback(
    (townId: number, roomId: number, label: string) => {
      townMapRef.current.setRoomLabel(townId, roomId, label);
      syncState();
      scheduleSave();
    },
    [syncState, scheduleSave]
  );

  const forgetBoxes = useCallback(
    (townId: number, roomId: number) => {
      townMapRef.current.forgetBoxes(townId, roomId);
      syncState();
      scheduleSave();
    },
    [syncState, scheduleSave]
  );

  const clearMap = useCallback(() => {
    journey().cancel();
    hexWalk().cancel();
    mapRef.current.clear();
    // (Kept, the towns would sit on whatever hexes the new map puts there)
    townMapRef.current.forgetHexes();
    const { indoors } = localizerRef.current;
    localizerRef.current = new HexLocalizer(mapRef.current);
    // (The player still stands where they stood)
    localizerRef.current.indoors = indoors;
    syncState();
    scheduleSave();
  }, [hexWalk, journey, syncState, scheduleSave]);

  const centerOnPlayer = useCallback(() => {
    setCenterVersion((v) => v + 1);
  }, []);

  const cancelWalkAction = useCallback(() => hexWalk().cancel('cancelled'), [hexWalk]);

  // ---------------------------------------------------------------------
  // Town actions
  // ---------------------------------------------------------------------

  const walkToRoom = useCallback(
    (townId: number, roomId: number) => {
      if (!townEnabledRef.current) {
        echoRef.current('[Map] Town mapper is disabled (Settings > Map).');
        return;
      }
      const towns = townMapRef.current;
      const town = towns.get(townId);
      const loc = townLocalizerRef.current;
      const { pos } = towns;
      // In this town, with a way there inside it: a plain walk
      if (
        !town ||
        (loc.active &&
          pos?.townId === townId &&
          (loc.lost || towns.findPath(town, pos.roomId, roomId)))
      ) {
        journey().cancel();
        const goal = town?.rooms.get(roomId);
        if (goal) stoppedRef.current.asked({ kind: 'room', townId, roomId }, roomTitle(goal));
        // (A walk that starts stops the hex walk: see `starting`)
        townWalk().start(roomId);
        return;
      }
      const room = town.rooms.get(roomId);
      const name = room && roomTitle(room);
      const label = name && name !== town.name ? `${name} in ${town.name}` : town.name;
      stoppedRef.current.asked({ kind: 'room', townId, roomId }, label);
      journey().start({ kind: 'room', townId, roomId }, label);
    },
    [townWalk, journey]
  );

  const searchRooms = useCallback(
    (text: string): RoomSearchResult => {
      const towns = townMapRef.current;
      const from = playerPlace();
      // (Kept from one letter to the next: on a large map this takes long)
      if (from) distancesRef.current ??= travelDistances(from, towns, mapRef.current, portals());
      return findRooms(text, towns, from && distancesRef.current);
    },
    [playerPlace, portals]
  );

  const renameTown = useCallback(
    (name: string, townId?: number) => {
      const map = townMapRef.current;
      const id = townId ?? map.pos?.townId;
      if (id === undefined) return;
      map.renameTown(id, name.trim() || 'Town');
      syncState();
      scheduleSave();
    },
    [syncState, scheduleSave]
  );

  const deleteTown = useCallback(
    (townId?: number) => {
      const map = townMapRef.current;
      const id = townId ?? map.pos?.townId;
      if (id === undefined) return;
      const { trip } = journey();
      if (trip?.target.kind === 'room' && trip.target.townId === id)
        journey().cancel('the map it goes to was deleted');
      // Only disturb live tracking when deleting the town we're standing in
      if (map.pos?.townId === id) {
        townWalk().cancel();
        townLocalizerRef.current.reset();
        keptHexRef.current = hexOfTown(map.pos, mapRef.current.pos, map, mapRef.current);
      }
      map.deleteTown(id);
      syncState();
      scheduleSave();
    },
    [townWalk, journey, syncState, scheduleSave]
  );

  const cancelTownWalkAction = useCallback(() => townWalk().cancel('cancelled'), [townWalk]);
  const resumeWalk = useCallback(() => {
    const goal = stoppedRef.current.offer(null, () => true);
    if (!goal) return;
    const { target } = goal;
    if (target.kind === 'room') walkToRoom(target.townId, target.roomId);
    else walkTo(target.hex.q, target.hex.r, target.hex.island);
    // ("Still moving...": the click after this one may do it)
    if (!journey().trip && !townWalk().active && !hexWalk().active) {
      stoppedRef.current.keep(goal);
      syncState();
    }
  }, [walkTo, walkToRoom, journey, townWalk, hexWalk, syncState]);
  const forgetStoppedWalk = useCallback(() => {
    stoppedRef.current.drop();
    syncState();
  }, [syncState]);
  const cancelTravel = useCallback(() => journey().cancel('cancelled'), [journey]);

  // ---------------------------------------------------------------------
  // Town map editor
  // ---------------------------------------------------------------------

  const setTownLayout = useCallback(
    (townId: number, cells: ManualLayout | null) => {
      townMapRef.current.setLayout(townId, cells);
      syncState();
      scheduleSave();
    },
    [syncState, scheduleSave]
  );

  const planRoomMerge = useCallback((townId: number, dupId: number, keepId: number) => {
    const map = townMapRef.current;
    const town = map.get(townId);
    const merge = town ? planHandMerge(map, town, dupId, keepId) : null;
    return merge && { count: merge.plan.size, doubt: merge.doubt };
  }, []);

  const mergeRooms = useCallback(
    (townId: number, dupId: number, keepId: number): number => {
      const map = townMapRef.current;
      const town = map.get(townId);
      if (!town) return 0;
      const merge = planHandMerge(map, town, dupId, keepId);
      if (!merge) return 0;
      const folded = map.fuseRooms(town, dupId, keepId, handFuseOptions(merge));
      townLocalizerRef.current.onRoomsRemoved(townId, merge.plan);
      if (map.pos?.townId === townId) townWalk().onMapCorrected();
      syncState();
      scheduleSave();
      return folded;
    },
    [townWalk, syncState, scheduleSave]
  );

  const deleteRooms = useCallback(
    (townId: number, roomIds: readonly number[]): number => {
      const map = townMapRef.current;
      const town = map.get(townId);
      if (!town) return 0;
      // Never the player's room (or, while lost, the last one known): the
      // localizer finds its way back from it, and without it the next room
      // would read as a fresh town entry
      const here = map.pos;
      const ids = roomIds.filter((id) => !(here?.townId === townId && here.roomId === id));
      const deleted = map.deleteRooms(town, ids);
      if (deleted === 0) return 0;
      townLocalizerRef.current.onRoomsRemoved(townId, new Map(ids.map((id) => [id, null])));
      if (here?.townId === townId) townWalk().onMapCorrected();
      syncState();
      scheduleSave();
      return deleted;
    },
    [townWalk, syncState, scheduleSave]
  );

  const getStores = useCallback(() => ({ hexes: mapRef.current, towns: townMapRef.current }), []);

  return useMemo(
    () => ({
      ...state,
      ...readers,
      feedLine,
      trackCommand,
      doorAhead,
      withDoorWord,
      feedGmcp,
      beginCharacter,
      noteLogin,
      getStores,
      findPathTo,
      walkTo,
      cancelWalk: cancelWalkAction,
      setCellNotes,
      clearBlockedAt,
      setMarkerAt,
      setByHand,
      clearPlacesAt,
      clearMap,
      centerOnPlayer,
      // (One map for every character: so is where each view of it was left)
      mapOwner: 'all',
      centerVersion,
      walkToRoom,
      searchRooms,
      resumeWalk,
      forgetStoppedWalk,
      cancelTravel,
      cancelTownWalk: cancelTownWalkAction,
      renameTown,
      deleteTown,
      setRoomIcon,
      setRoomLabel,
      forgetBoxes,
      setTownLayout,
      planRoomMerge,
      mergeRooms,
      deleteRooms,
    }),
    [
      state,
      readers,
      feedLine,
      trackCommand,
      doorAhead,
      withDoorWord,
      feedGmcp,
      beginCharacter,
      noteLogin,
      getStores,
      findPathTo,
      walkTo,
      cancelWalkAction,
      setCellNotes,
      clearBlockedAt,
      setMarkerAt,
      setByHand,
      clearPlacesAt,
      clearMap,
      centerOnPlayer,
      centerVersion,
      walkToRoom,
      searchRooms,
      resumeWalk,
      forgetStoppedWalk,
      cancelTravel,
      cancelTownWalkAction,
      renameTown,
      deleteTown,
      setRoomIcon,
      setRoomLabel,
      forgetBoxes,
      setTownLayout,
      planRoomMerge,
      mergeRooms,
      deleteRooms,
    ]
  );
}
