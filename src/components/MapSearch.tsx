/**
 * MapSearch — the map panel's search box: rooms and places of every town
 * map, nearest first (lib/roomSearch.ts). Clicking a result shows it on its
 * town's map, its Go button travels there.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMapContext } from '../contexts/MapContext';
import { describeDistance } from '../lib/journey';
import { MIN_QUERY, type RoomHit } from '../lib/roomSearch';
import { PopoverMenu } from './PopoverMenu';

/** Its width (px): the panel keeps that much room beside its button */
export const MAP_SEARCH_WIDTH = 330;

interface MapSearchProps {
  top: number;
  right: number;
  /** What was typed: the panel keeps it for the next time */
  query: string;
  onQuery: (query: string) => void;
  onShow: (hit: RoomHit) => void;
  onClose: () => void;
}

function away({ distance }: RoomHit): string {
  return distance ? describeDistance(distance) || 'you are here' : 'no known way';
}

export function MapSearch({ top, right, query, onQuery, onShow, onClose }: MapSearchProps) {
  const { searchRooms, walkToRoom } = useMapContext();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(0);
  // (Not again on every step the player takes: a list that reorders itself
  // under the mouse gets the wrong room clicked)
  const { hits, more, located } = useMemo(() => searchRooms(query), [searchRooms, query]);

  // Ready to type over what was searched last
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const go = (hit: RoomHit) => {
    walkToRoom(hit.townId, hit.roomIds[0]);
    onClose();
  };

  const select = (i: number) => {
    setSelected(i);
    listRef.current?.children[i]?.scrollIntoView({ block: 'nearest' });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (hits.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const by = e.key === 'ArrowDown' ? 1 : hits.length - 1;
      select((selected + by) % hits.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey || e.ctrlKey) go(hits[selected]);
      else onShow(hits[selected]);
    }
  };

  return (
    <PopoverMenu
      top={top}
      right={right}
      onClose={onClose}
      className="flex flex-col gap-1.5 bg-bg-secondary border border-border rounded-md p-2 shadow-lg text-[10px]"
      style={{ width: MAP_SEARCH_WIDTH }}
    >
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          onQuery(e.target.value);
          setSelected(0);
        }}
        onKeyDown={onKeyDown}
        placeholder="Find a room or place in any town…"
        spellCheck={false}
        className="w-full bg-bg-primary border border-border-dim focus:border-border-subtle rounded px-1.5 py-1 text-[11px] text-text-label placeholder:text-[#8a8a8a] outline-none placeholder:text-text-dim/60"
        title="Type a name or a kind of place (bank, healer, smithy, blue box). Add a town's name to look only there"
      />
      {hits.length > 0 ? (
        <div ref={listRef} className="flex flex-col gap-0.5 max-h-[50vh] overflow-y-auto">
          {hits.map((hit, i) => {
            const here = hit.distance && describeDistance(hit.distance) === '';
            const where = hit.kind === 'town' || hit.name === hit.townName ? null : hit.townName;
            return (
              <div
                key={`${hit.kind}:${hit.townId}:${hit.name}`}
                className={`flex items-center gap-1.5 rounded pr-1 ${i === selected ? 'bg-bg-primary' : 'hover:bg-bg-primary/60'}`}
              >
                <button
                  onClick={() => onShow(hit)}
                  className="flex-1 min-w-0 text-left px-1.5 py-1 cursor-pointer"
                  title={`Show ${hit.name} on the map`}
                >
                  <span className="flex items-baseline gap-1.5 text-text-label">
                    <span className="truncate">{hit.name}</span>
                    {hit.roomIds.length > 1 && (
                      <span className="shrink-0 text-[9px] text-text-dim">
                        {hit.roomIds.length} rooms
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-[9px] text-text-dim">
                    {[hit.gameName, where, located ? away(hit) : null]
                      .filter(Boolean)
                      .join(' · ') || (hit.kind === 'town' ? 'town map' : '')}
                  </span>
                  {hit.boxes.map((text) => (
                    <span key={text} className="block text-[9px] text-text-dim">
                      {text}
                    </span>
                  ))}
                </button>
                {!here && (
                  <button
                    onClick={() => go(hit)}
                    className={`shrink-0 px-1.5 py-0.5 rounded border border-[#e8a849]/40 text-[#e8a849] hover:bg-[#e8a849]/15 transition-colors cursor-pointer ${hit.distance ? '' : 'opacity-40'}`}
                    title={`Travel to ${hit.name} (Shift+Enter)`}
                  >
                    Go
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="px-1.5 text-[9px] leading-4 text-text-dim">
          {query.trim().length < MIN_QUERY
            ? 'Click a result to see it on the map, or Go to travel there. Shift+click a room on its map to name it or make it a favorite, and it is listed here.'
            : 'Nothing mapped by that name.'}
        </div>
      )}
      {more > 0 && (
        <div className="px-1.5 text-[9px] text-text-dim">and {more} more: type more to narrow</div>
      )}
    </PopoverMenu>
  );
}
