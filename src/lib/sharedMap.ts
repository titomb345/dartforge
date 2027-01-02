/**
 * The one map all characters share: map-_shared.json, the world every one of
 * them walks (hexes, towns, doorways, icons, notes), with where each of them
 * was last (HexMapStore.places, TownMapStore.places). (A character's name
 * has letters only, so none owns that file name.)
 *
 * Until v1.32 each character had a map of their own, map-<character>.json.
 * Those are joined into the shared map (mapJoin.ts): at the first load the
 * ones of the characters set up for auto-login and the one playing, the
 * biggest first (its names, icons and layouts win), any other at that
 * character's first login. The old files are only ever read. One that has
 * been walked on since it was joined (an older DartForge, on this computer
 * or another one with the same data folder) is joined again.
 *
 * Two DartForge windows at once would write the file over each other. The
 * first one to open it keeps it (`claim`: storage.rs holds a lock); a second
 * one starts from it, but saves to a file of its own per character,
 * map-_shared-<character>.json, joined into the shared map at the next load
 * by a window that has the claim (it looks for the characters set up for
 * auto-login, those on the shared map, and the one playing). Where both changed the same name or icon
 * the shared file's holds.
 *
 * mapSession.ts decides when to load and save; this is its IO.
 */
import type { DataStore } from '../contexts/DataStoreContext';
import { HexMapStore } from './hexMap';
import { joinMaps, type MapStores } from './mapJoin';
import { TownMapStore } from './townMap';

export const SHARED_MAP_FILE = 'map-_shared.json';

export interface SharedMap extends MapStores {
  /** The characters whose own old map is in here, with that map's newest
   *  sighting when it was joined (see lastSighting) */
  joined: Record<string, number>;
}

type Store = Pick<DataStore, 'get' | 'set' | 'readText'>;

const ownMapFile = (character: string) => `map-${character}.json`;
/** What a second window mapped, `character` playing in it */
const sideMapFile = (character: string) => `map-_shared-${character}.json`;
/** Its key in SharedMap.joined (no character is called that) */
const sideKey = (character: string) => `_${character}`;

/** A map read from a file, with the mark it gets once joined */
interface Joinable {
  name: string;
  key: string;
  seen: number;
  stores: MapStores;
}

/** Does a map file's text name a sighting newer than `seen`? Told without
 *  building the map, which takes far longer. (It may be one that the map would
 *  leave out: a yes only means that it has to be read) */
export function mayHoldNewer(text: string, seen: number): boolean {
  for (const [, at] of text.matchAll(/"lastSeen":\s*([\d.eE+-]+)/g)) if (+at > seen) return true;
  return false;
}

/** When a map's newest hex or room was last seen (0: an empty map) */
export function lastSighting({ hex, town }: MapStores): number {
  let last = 0;
  for (const c of hex.allCells()) last = Math.max(last, c.lastSeen);
  for (const t of town.towns.values()) {
    for (const r of t.rooms.values()) last = Math.max(last, r.lastSeen);
  }
  return last;
}

const sizeOf = ({ hex, town }: MapStores) =>
  hex.size + [...town.towns.values()].reduce((n, t) => n + t.rooms.size, 0);

const count = (n: number, one: string, many: string) => `${n} new ${n === 1 ? one : many}`;

export class SharedMapFile {
  /** Loads run one after the other: two at once would join a map twice */
  private last: Promise<unknown> = Promise.resolve();
  /** The save on its way into the store: a load reads what it wrote */
  private saving: Promise<unknown> = Promise.resolve();
  /** The file this window saves to: the shared one, or its own */
  private file = SHARED_MAP_FILE;
  /** The shared file was another window's: what the store remembers of it
   *  (from before) may be old */
  private othersWrote = false;
  /** Own files this window saved to: the store has what is not on disk yet */
  private readonly sidesWritten = new Set<string>();

  /** `claim`: may this window write the shared map? (True for good once it
   *  was; asked again at each load until then) */
  constructor(
    private readonly store: () => Store,
    private readonly echo: (message: string) => void,
    private readonly claim: () => Promise<boolean> = async () => true
  ) {}

  /** The shared map, with `character`'s position as the current one */
  load(character: string, stale: () => boolean = () => false): Promise<SharedMap> {
    const run = this.last.then(() => this.read(character.toLowerCase(), stale));
    this.last = run.catch(() => {});
    return run;
  }

  /** Write the live stores, `character` playing */
  save(character: string, map: SharedMap): void {
    const c = character.toLowerCase();
    map.hex.keepPlace(c);
    map.town.keepPlace(c);
    this.saving = this.write(this.store(), map);
  }

  /** Once the last save is with the data store */
  saved(): Promise<unknown> {
    return this.saving;
  }

  private write(store: Store, map: SharedMap): Promise<unknown> {
    const { file } = this;
    if (file !== SHARED_MAP_FILE) this.sidesWritten.add(file);
    return Promise.all([
      store.set(file, 'mapData', map.hex.serialize()),
      store.set(file, 'townData', map.town.serialize()),
      store.set(file, 'joined', map.joined),
    ]).catch(console.error);
  }

  /** The shared file as it is now */
  private async readShared(store: Store): Promise<SharedMap> {
    let get = <T>(key: string) => store.get<T>(SHARED_MAP_FILE, key);
    if (this.othersWrote) {
      const text = await store.readText(SHARED_MAP_FILE);
      const data = (text ? JSON.parse(text) : {}) as Record<string, unknown>;
      get = async <T>(key: string) => (data[key] ?? null) as T | null;
    }
    return {
      hex: HexMapStore.deserialize(await get('mapData')),
      town: TownMapStore.deserialize(await get('townData')),
      joined: { ...(await get<Record<string, number>>('joined')) },
    };
  }

  private async read(character: string, stale: () => boolean): Promise<SharedMap> {
    await this.saving;
    const store = this.store();
    const nothing = { hex: new HexMapStore(), town: new TownMapStore(), joined: {} };
    if (stale()) return nothing;
    const claimed = await this.claim();
    if (stale()) return nothing;
    const second = this.file !== SHARED_MAP_FILE;
    if (!claimed) this.othersWrote = true;
    let map = await this.readShared(store);
    if (claimed) this.othersWrote = false;
    this.file = claimed ? SHARED_MAP_FILE : sideMapFile(character);
    if (!claimed && !second) {
      this.echo(
        '[Map] Another DartForge window has the map open. What you map in this one is added to it the next time you log in with only one window open.'
      );
    }

    // --- Characters' own maps that are not in it yet ---
    const names = await store.get<unknown>('settings.json', 'autoLoginNames');
    const characters = new Set([character]);
    for (const n of Array.isArray(names) ? names : []) {
      if (typeof n === 'string' && n.trim()) characters.add(n.trim().toLowerCase());
    }
    const news = async (names: Iterable<string>, file: typeof ownMapFile, key: typeof sideKey) => {
      const found: Joinable[] = [];
      for (const name of names) {
        const known = map.joined[key(name)] ?? 0;
        const stores = await this.readMap(store, file(name), known);
        const seen = stores ? lastSighting(stores) : 0;
        if (stores && seen > known) {
          found.push({ name, key: key(name), seen, stores });
        }
      }
      return found;
    };
    const own = await news(characters, ownMapFile, (name) => name);
    // --- and what second windows mapped (in one: only its own) ---
    const { hex, town } = map;
    const everyone = new Set([...characters, ...hex.places.keys(), ...town.places.keys()]);
    const sides = await news(claimed ? everyone : [character], sideMapFile, sideKey);
    // (Superseded: the session drops the result, the next load does this)
    if (stale()) return nothing;
    own.sort((a, b) => sizeOf(b.stores) - sizeOf(a.stores));
    let joined = false;
    for (const { name, key, seen, stores } of [...own, ...sides]) {
      if (sizeOf(map) === 0) {
        // The first one is the shared map
        const { joined: before } = map;
        const places = { hex: map.hex.places, town: map.town.places };
        map = { ...stores, joined: before };
        for (const [c, p] of places.hex) map.hex.places.set(c, { ...p, pos: null });
        for (const c of places.town.keys()) {
          map.town.places.set(c, { pos: null, teleportReturn: null });
        }
        map.hex.keepPlace(name);
        map.town.keepPlace(name);
      } else {
        const done = joinMaps(map, stores, name);
        const who = name[0].toUpperCase() + name.slice(1);
        const added = `${count(done.hexesAdded, 'hex', 'hexes')}, ${count(done.roomsAdded, 'room', 'rooms')}`;
        if (key === name) {
          this.echo(
            `[Map] ${who}'s map is now part of the map all your characters share (${added}).`
          );
        } else if (claimed && done.hexesAdded + done.roomsAdded > 0) {
          this.echo(`[Map] Added what ${who} mapped in a second window (${added}).`);
        }
      }
      map.joined[key] = seen;
      joined = true;
    }
    if (joined) this.saving = this.write(store, map);
    map.hex.takePlace(character);
    map.town.takePlace(character);
    return map;
  }

  /** A map to join (null: none, or it can't be read now, or it has nothing
   *  seen after `known`). Not through the store's cache, which would keep it
   *  in memory for good, except for the one this window saves. */
  private async readMap(store: Store, file: string, known: number): Promise<MapStores | null> {
    try {
      let data: { mapData?: unknown; townData?: unknown };
      if (this.sidesWritten.has(file)) {
        data = {
          mapData: await store.get(file, 'mapData'),
          townData: await store.get(file, 'townData'),
        };
      } else {
        const text = await store.readText(file);
        if (!text || !mayHoldNewer(text, known)) return null;
        data = JSON.parse(text) as typeof data;
      }
      return {
        hex: HexMapStore.deserialize(data.mapData),
        town: TownMapStore.deserialize(data.townData),
      };
    } catch (error) {
      console.error(`Could not read ${file}:`, error);
      return null;
    }
  }
}
