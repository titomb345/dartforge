/** The maps of the computer (mapNews.ts), to look at and to walk by */

import { useEffect, useMemo, useRef, useState } from 'react';
import { MapCanvas, type LookAt } from '../components/MapCanvas';
import { TownMapCanvas } from '../components/TownMapCanvas';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CollapseIcon,
  ExpandIcon,
  FocusIcon,
  SearchIcon,
  XIcon,
} from '../components/icons';
import { MapProvider, type MapContextValue } from '../contexts/MapContext';
import { cn } from '../lib/cn';
import type { PhoneMapState } from '../lib/companion';
import { describeDistance } from '../lib/journey';
import type { HexPos } from '../lib/hexMap';
import { MapCopy } from '../lib/mapNews';
import { mapReaders, type MapReaders } from '../lib/mapReaders';
import { nearestPlace, TERRAIN_NAMES } from '../lib/mapWhere';
import { mapViews } from '../lib/mapViews';
import { MIN_QUERY, type RoomHit, type RoomSearchResult } from '../lib/roomSearch';
import { roomTitle } from '../lib/townMap';
import { useFingers } from './fingers';
import { link, useTold } from './link';
import { IconTap, MapOnItsWay, PhoneBack, SearchField, TextButton } from './parts';
import { buzz, refuse, useRoom } from './typing';

link.maps = new MapCopy();

/** What was tapped: a hex or a room, and what can be done with it */
interface Picked {
  title: string;
  about: string;
  go: () => void;
  /** The town on that hex */
  townId?: number;
  hex?: HexPos;
  /** The hex a room leads out to */
  outside?: HexPos;
}
/** Null: wherever the player is */
type View = null | 'world' | { townId: number; floor: number | null };

const FLOAT = 'bg-[#141414ee] border border-[#333] rounded-[9px]';

function describeHex(readers: MapReaders, q: number, r: number, island: number): Picked {
  const cell = readers.getCellAt(q, r, island);
  const towns = readers.getHexTowns(island);
  const town = towns.get(`${q},${r}`)?.[0];
  const terrain = cell ? TERRAIN_NAMES[cell.terrain] : 'Unknown';
  const seen = cell?.landmarks[0];
  return {
    title: town?.name ?? seen ?? terrain,
    about: [town || seen ? terrain : null, nearestPlace({ q, r }, towns)]
      .filter(Boolean)
      .join(', '),
    go: () => link.ask({ do: 'walkToHex', q, r, island }),
    townId: town?.id,
    hex: { q, r, island },
  };
}

export function MapView() {
  const { maps, mapVersion, place } = useTold('maps', 'mapVersion', 'place');
  useEffect(() => {
    link.show('map', true);
    return () => link.show('map', false);
  }, []);
  if (!maps || !place) return <MapOnItsWay />;
  return <Maps key="maps" version={mapVersion} place={place} />;
}

function Maps({ version, place }: { version: number; place: PhoneMapState }) {
  const { town, currentPos, indoors, townActive, walking, townWalking, traveling } = place;
  const { stoppedWalk, lost, townLost, look } = place;
  const [readers] = useState(() => mapReaders(() => link.get().maps!));
  const [view, setView] = useState<View>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [searching, setSearching] = useState(false);
  /** The room that was tapped or searched for */
  const [focus, setFocus] = useState<{
    roomId: number;
    others: number[];
    nonce: number;
    stay: boolean;
  } | null>(null);
  /** The hex outside a town that was asked for */
  const [lookAt, setLookAt] = useState<LookAt | null>(null);
  const [centerVersion, setCenterVersion] = useState(0);
  /** Over the whole page */
  const [full, setFull] = useState(false);
  const page = useRoom();
  const cover = useRef<HTMLDivElement>(null);
  useFingers(cover);

  // The room for it
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const watch = new ResizeObserver(([{ contentRect: r }]) =>
      setSize({ width: Math.round(r.width), height: Math.round(r.height) })
    );
    watch.observe(frame.current!);
    return () => watch.disconnect();
  }, []);

  const context = useMemo(
    // (The canvases are only looked at here: what would change the map is
    // never called, see `readOnly`)
    () =>
      ({
        ...place,
        ...readers,
        version,
        centerVersion,
        mapOwner: 'all',
      }) as unknown as MapContextValue,
    [place, readers, version, centerVersion]
  );

  const inTown = indoors && townActive && town !== null;
  const shownTown =
    view === null ? (inTown ? town.id : null) : view === 'world' ? null : view.townId;
  const floors = shownTown === null ? [] : readers.getTownFloors(shownTown);
  const home = town?.id === shownTown;
  const floor =
    (view && view !== 'world' ? view.floor : null) ??
    (home ? town!.floor : floors.includes(0) ? 0 : (floors[0] ?? 0));
  const at = floors.indexOf(floor);
  const showTown = (townId: number, z: number | null = null) => {
    setPicked(null);
    setLookAt(null);
    setView({ townId, floor: z });
  };

  const towns = readers.getTowns();
  const townName = towns.find((t) => t.id === shownTown)?.name;
  // (It goes through all the towns: only where it is shown, and once for each step)
  const onWorld = shownTown === null;
  const hex = useMemo(() => {
    void version; // the map changed
    if (!onWorld || !currentPos) return null;
    return describeHex(readers, currentPos.q, currentPos.r, currentPos.island);
  }, [version, onWorld, currentPos, readers]);
  const heading =
    shownTown !== null
      ? {
          title: townName ?? 'Town',
          about: home && town!.roomName !== townName ? town!.roomName : '',
        }
      : { title: hex?.title ?? 'World', about: hex?.about ?? '' };

  const steps = traveling?.left ?? walking?.remaining ?? townWalking?.remaining ?? 0;
  const under = traveling || walking || townWalking;
  /** The map shows some other place than the player's */
  const away = (shownTown !== null) !== inTown || (inTown && (!home || floor !== town.floor));

  const toPlayer = () => {
    setView(null);
    setPicked(null);
    setFocus(null);
    setLookAt(null);
    mapViews.clearPan('all:hex');
    if (town) mapViews.clearPan(`all:t${town.id}:f${town.floor}`);
    setCenterVersion((v) => v + 1);
  };
  const showHit = (hit: RoomHit) => {
    setSearching(false);
    showTown(hit.townId, hit.floor);
    const [roomId, ...others] = hit.roomIds;
    setFocus((f) => ({ roomId, others, nonce: (f?.nonce ?? 0) + 1, stay: false }));
    setPicked({
      title: hit.name,
      about: hit.townName === hit.name ? '' : hit.townName,
      go: () => link.ask({ do: 'walkToRoom', townId: hit.townId, roomId }),
    });
  };
  const pickRoom = (roomId: number) => {
    const townId = shownTown!;
    const room = readers.getTownRooms(townId).find((r) => r.id === roomId);
    if (!room) return;
    setFocus((f) => ({ roomId, others: [], nonce: (f?.nonce ?? 0) + 1, stay: true }));
    setPicked({
      title: roomTitle(room),
      about: room.label ? room.name : home ? '' : (townName ?? ''),
      go: () => link.ask({ do: 'walkToRoom', townId, roomId }),
      outside: readers.getWaysOut(townId).get(roomId)?.hexes[0],
    });
  };
  /** The hex beside a room was tapped */
  const pickOutside = (at: HexPos) => {
    setFocus(null);
    setPicked({
      ...describeHex(readers, at.q, at.r, at.island),
      title: `Outside ${townName ?? 'here'}`,
      about: TERRAIN_NAMES[readers.getCellAt(at.q, at.r, at.island)?.terrain ?? 'unknown'],
      townId: undefined,
      outside: at,
    });
  };
  const showOutside = ({ island, q, r }: HexPos) => {
    setLookAt({ island, hex: { q, r } });
    setView('world');
    setPicked(describeHex(readers, q, r, island));
  };
  // Another town, another room: the one that was tapped is no longer meant
  useEffect(() => setPicked(null), [town?.id]);

  return (
    <div
      data-stay
      data-full={full || undefined}
      onKeyDown={(e) => e.key === 'Escape' && !e.defaultPrevented && setFull(false)}
      className={cn(
        'flex flex-col',
        full ? 'fixed inset-x-0 top-0 z-30 bg-bg-primary' : 'h-full relative'
      )}
      // (The page's height, not the screen's: the keyboard may be open)
      style={
        full
          ? {
              height: page.height,
              paddingTop: 'env(safe-area-inset-top)',
              paddingBottom: page.keyboard ? 0 : 'env(safe-area-inset-bottom)',
            }
          : undefined
      }
    >
      {full && <PhoneBack onBack={() => setFull(false)} />}
      <div ref={frame} className="flex-1 min-h-0 relative overflow-hidden select-none">
        <MapProvider value={context}>
          {size.width > 0 &&
            (shownTown === null ? (
              <MapCanvas
                {...size}
                showArt={look.terrainArt}
                showFog={look.fog}
                readOnly
                lookAt={lookAt}
                marked={picked?.hex}
                onWalkTo={(q, r, island) =>
                  setPicked(describeHex(readers, q, r, island ?? readers.homeIsland()))
                }
                onOpenTown={showTown}
              />
            ) : (
              <TownMapCanvas
                {...size}
                townId={shownTown}
                floor={floor}
                showLabels={look.roomLabels}
                focus={picked && focus}
                onWalkTo={pickRoom}
                onWalkToHex={pickOutside}
              />
            ))}
        </MapProvider>
        <div ref={cover} className="absolute inset-0" style={{ touchAction: 'none' }} />

        {/* Where this is, over a band the map's names can't be read through */}
        <div className="absolute inset-x-0 top-0 flex items-start pl-3 pb-4 pointer-events-none bg-[linear-gradient(#0d0d0d_55%,#0d0d0d00)]">
          <div className="flex-1 min-w-0 pt-2 leading-[1.3]">
            <div className="truncate text-[13px] font-semibold text-[#f5e1b0]">{heading.title}</div>
            <div className="truncate text-[11px] text-[#bbb]">{heading.about}</div>
          </div>
          <div className="pointer-events-auto flex pr-1">
            {(['world', 'town'] as const).map((kind) => {
              const on = (kind === 'town') === (shownTown !== null);
              const townId = town?.id ?? towns[0]?.id;
              return (
                <button
                  key={kind}
                  aria-pressed={on}
                  disabled={kind === 'town' && townId === undefined}
                  onClick={() => {
                    if (kind === 'town') return showTown(townId);
                    setLookAt(null);
                    setView('world');
                  }}
                  className="h-10 px-2.5 text-[12.5px]"
                >
                  <span
                    className={cn(
                      'pb-0.5 border-b-[1.5px]',
                      on ? 'text-white border-[#ddd]' : 'text-[#888] border-transparent'
                    )}
                  >
                    {kind === 'world' ? 'World' : 'Town'}
                  </span>
                </button>
              );
            })}
            <IconTap
              label={full ? 'Leave full screen' : 'Full screen map'}
              onClick={() => {
                buzz();
                setFull(!full);
              }}
              className="h-10"
            >
              {full ? <CollapseIcon size={16} /> : <ExpandIcon size={16} />}
            </IconTap>
          </div>
        </div>

        {!searching && (
          <div className="absolute right-2 bottom-2 flex gap-2">
            {floors.length > 1 && (
              <div className={cn(FLOAT, 'flex items-center')}>
                <IconTap
                  label="A floor up"
                  onClick={() => showTown(shownTown!, floors[Math.min(at + 1, floors.length - 1)])}
                  className={at === floors.length - 1 ? 'opacity-30' : ''}
                >
                  <ChevronUpIcon size={15} />
                </IconTap>
                <span className="text-[12px] tabular-nums">{floor}</span>
                <IconTap
                  label="A floor down"
                  onClick={() => showTown(shownTown!, floors[Math.max(at - 1, 0)])}
                  className={at <= 0 ? 'opacity-30' : ''}
                >
                  <ChevronDownIcon size={15} />
                </IconTap>
              </div>
            )}
            <div className={cn(FLOAT, 'flex')}>
              <IconTap label="Search the towns" onClick={() => setSearching(true)}>
                <SearchIcon size={16} />
              </IconTap>
              <IconTap
                label="To where you are"
                onClick={toPlayer}
                className={away ? 'text-amber' : ''}
              >
                <FocusIcon size={17} />
              </IconTap>
            </div>
          </div>
        )}
        {under && !searching && (
          <button
            onClick={() => {
              buzz();
              link.ask({ do: 'stopWalk' });
            }}
            className={cn(FLOAT, 'absolute left-2 bottom-2 h-[42px] px-3 text-[12.5px]')}
          >
            <b className="text-[#f08a80]">Stop</b>
            <span className="text-text-label"> {steps} left</span>
          </button>
        )}
        {!under && stoppedWalk && !lost && !townLost && !searching && (
          <div className={cn(FLOAT, 'absolute left-2 bottom-2 max-w-[75%] h-[42px] text-[12.5px]')}>
            <button
              onClick={() => {
                buzz();
                link.ask({ do: 'resumeWalk' });
              }}
              className="h-full pl-3 pr-1 min-w-0 truncate"
            >
              <b className="text-amber">Go on</b>
              <span className="text-text-label"> to {stoppedWalk.label}</span>
            </button>
            <IconTap label="Leave it" onClick={() => link.ask({ do: 'forgetWalk' })}>
              <XIcon size={13} />
            </IconTap>
          </div>
        )}
      </div>

      {picked && !searching && (
        <div className="shrink-0 flex items-center gap-2 pl-3 pr-1 py-1.5 border-t border-border-dim">
          <div className="flex-1 min-w-0 leading-[1.35]">
            <div className="truncate text-[13px] font-semibold">{picked.title}</div>
            <div className="truncate text-[11px] text-text-dim">{picked.about}</div>
          </div>
          {picked.townId !== undefined && (
            <TextButton onClick={() => showTown(picked.townId!)}>Its map</TextButton>
          )}
          {picked.outside && (
            <TextButton onClick={() => showOutside(picked.outside!)}>World map</TextButton>
          )}
          <TextButton
            tone="good"
            onClick={() => {
              if (!link.canSend()) return refuse();
              buzz();
              picked.go();
              setPicked(null);
              setFocus(null);
              setLookAt(null);
              setView(null);
            }}
          >
            Go there
          </TextButton>
          <IconTap label="Close" onClick={() => setPicked(null)} className="w-9">
            <XIcon size={14} />
          </IconTap>
        </div>
      )}
      {searching && (
        <Search
          onPick={showHit}
          onGone={() => {
            setSearching(false);
            setPicked(null);
            toPlayer();
          }}
          onClose={() => setSearching(false)}
        />
      )}
    </div>
  );
}

/** With nothing typed: the favorites, and the rooms the player named */
function Search({
  onPick,
  onGone,
  onClose,
}: {
  onPick: (hit: RoomHit) => void;
  /** Off to a place of the list */
  onGone: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<RoomSearchResult | null>(null);
  const typed = text.trim().length >= MIN_QUERY ? text : '';
  const { inGame } = useTold('inGame');
  useEffect(() => {
    let old = false;
    const timer = setTimeout(
      async () => {
        const answer = await link.search(typed);
        if (!old && answer) setResult(answer.result);
      },
      typed ? 200 : 0
    );
    return () => {
      old = true;
      clearTimeout(timer);
    };
  }, [typed]);
  const go = (hit: RoomHit) => {
    if (!inGame) return refuse();
    buzz();
    link.ask({ do: 'walkToRoom', townId: hit.townId, roomId: hit.roomIds[0] });
    onGone();
  };
  return (
    <div className="absolute inset-0 bg-bg-primary flex flex-col">
      <div className="shrink-0 flex border-b border-border-subtle">
        <SearchField
          text={text}
          onText={setText}
          onClose={onClose}
          placeholder="Bank, healer, a room's name"
        />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-1">
        {result?.hits.map((hit) => (
          <div
            key={`${hit.kind}:${hit.townId}:${hit.name}:${hit.roomIds[0]}`}
            className="flex items-center pr-2 hover:bg-white/5"
          >
            <button
              onClick={() => onPick(hit)}
              className="flex-1 min-w-0 text-left px-3 py-2 active:bg-white/5"
            >
              <span className="block truncate text-[13px]">{hit.name}</span>
              <span className="block truncate text-[11px] text-text-dim">
                {[
                  hit.gameName,
                  hit.kind === 'town' || hit.name === hit.townName ? null : hit.townName,
                  !result.located
                    ? null
                    : hit.distance
                      ? describeDistance(hit.distance) || 'you are here'
                      : 'no known way',
                  ...hit.boxes,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </button>
            {!(hit.distance && describeDistance(hit.distance) === '') && (
              <TextButton tone="good" onClick={() => go(hit)}>
                Go
              </TextButton>
            )}
          </div>
        ))}
        {result && result.hits.length === 0 && (
          <p className="p-4 text-[12px] text-text-dim">
            {typed
              ? 'Nothing mapped by that name'
              : 'Your favorites are listed here. On the computer, Shift+click a room on its map to make it one'}
          </p>
        )}
        {result && result.more > 0 && (
          <p className="px-3 py-2 text-[11px] text-text-dim">
            and {result.more} more: type more to narrow it
          </p>
        )}
      </div>
    </div>
  );
}
