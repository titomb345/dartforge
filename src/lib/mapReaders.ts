/**
 * What the map's panels read from the two maps: on the computer from the ones
 * in use, on a phone from its copy (mapNews.ts).
 */

import type { HexCell, HexMapStore } from './hexMap';
import type { HexCoord } from './hexUtils';
import type { HexTerrainType } from './hexTerrainPatterns';
import type { ManualLayout } from './townDisplayLayout';
import {
  mapRegions,
  townsByHex,
  waysOut,
  type HexTown,
  type MapRegion,
  type WayOut,
} from './townDoorways';
import { hexAnchorKey, type TownMapStore, type TownRoom } from './townMap';

export interface MapStores {
  hexes: HexMapStore;
  towns: TownMapStore;
}

/** Where a portal of a room comes out */
export interface PortalEnd {
  /** The portal's word where a room has several ("north") */
  dir: string | null;
  townId: number;
  townName: string;
  roomId: number;
  floor: number;
}

export type MapReaders = ReturnType<typeof mapReaders>;

/** `stores` is asked each time: the maps can be replaced by others.
 *  (`island` left out: the player's) */
export function mapReaders(stores: () => MapStores) {
  const homeIsland = (): number => {
    const { hexes } = stores();
    return hexes.pos?.island ?? hexes.primaryIsland();
  };
  /** The town of that number; left out, the player's */
  const resolveTown = (townId?: number) => {
    const { towns } = stores();
    if (townId !== undefined) return towns.get(townId);
    return towns.pos ? towns.get(towns.pos.townId) : undefined;
  };

  return {
    homeIsland,
    getRegions: (): MapRegion[] => mapRegions(stores().towns, stores().hexes),
    getCells: (island = homeIsland()): HexCell[] => stores().hexes.cellsOfIsland(island),
    getCellAt: (q: number, r: number, island = homeIsland()): HexCell | undefined =>
      stores().hexes.get(island, q, r),
    getHexTowns: (island = homeIsland()): ReadonlyMap<string, HexTown[]> =>
      townsByHex(stores().towns, stores().hexes, island),
    getPlacesAt: (q: number, r: number, island = homeIsland()): string[] => {
      const { hexes, towns } = stores();
      return [
        ...(hexes.get(island, q, r)?.landmarks ?? []),
        ...towns.townsAtHex(hexAnchorKey(island, q, r)).map((t) => `entrance to ${t.name}`),
      ];
    },
    getCellsByHand: (island = homeIsland()): readonly HexCell[] =>
      stores().hexes.cellsByHand(island),
    getTerrainByHand: (q: number, r: number, island = homeIsland()): HexTerrainType | null =>
      stores().hexes.terrainByHand(island, q, r),
    getGapAt: (q: number, r: number, island = homeIsland()): HexCoord[] | null =>
      stores().hexes.gapAt(island, q, r),

    getTowns: (): { id: number; name: string; roomCount: number }[] =>
      [...stores().towns.towns.values()]
        .map((t) => ({ id: t.id, name: t.name, roomCount: t.rooms.size }))
        .sort((a, b) => b.roomCount - a.roomCount),
    getTownRooms: (townId?: number): TownRoom[] => [...(resolveTown(townId)?.rooms.values() ?? [])],
    getTownFloors: (townId?: number): number[] => {
      const town = resolveTown(townId);
      return town ? stores().towns.floorsOf(town) : [];
    },
    getTownLayout: (townId: number): ManualLayout | null => {
      // Deletes and merges take rooms out of the layout in place: one left
      // empty is no arrangement (no "Reset layout" button, nothing to restore)
      const layout = stores().towns.get(townId)?.layout;
      return layout && layout.size > 0 ? layout : null;
    },
    getTownKey: (townId: number): object | null => stores().towns.get(townId) ?? null,
    getWaysOut: (townId: number): ReadonlyMap<number, WayOut> => {
      const town = stores().towns.get(townId);
      return town ? waysOut(town, stores().towns, stores().hexes) : new Map();
    },
    /** Where the portals of a room lead, as far as anybody has gone through */
    getPortalsFrom: (townId: number, roomId: number): PortalEnd[] => {
      const { towns } = stores();
      return towns.portalLinks().flatMap(({ from, dir, to }) => {
        const town = towns.get(to.townId);
        const room = town?.rooms.get(to.roomId);
        return town && room && from.townId === townId && from.roomId === roomId
          ? [{ dir, townId: town.id, townName: town.name, roomId: room.id, floor: room.z }]
          : [];
      });
    },
    getUnreachableCopies: (townId: number): ReadonlySet<number> => {
      const town = stores().towns.get(townId);
      return town ? stores().towns.unreachableCopies(town) : new Set();
    },
  };
}
