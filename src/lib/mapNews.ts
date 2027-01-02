/**
 * The maps on a phone: a copy of the saved map (over a megabyte), brought up
 * to date with only the hexes and rooms that changed. MapTeller is the
 * computer's end, MapCopy the phone's.
 */

import { HexMapStore, type HexCell } from './hexMap';
import { TownMapStore, type TownRoom } from './townMap';

type Json = Record<string, unknown>;
/** A town as it is saved, without its rooms */
type SavedTown = Json & { id: number };

interface TownNews {
  id: number;
  /** Its rooms that are new or changed, and those that are gone */
  rooms: TownRoom[];
  goneRooms: number[];
  /** All else of it, when something of that changed */
  town?: SavedTown;
}

export interface MapNews {
  /** One more than the news before it: a gap means something was missed */
  n: number;
  /** All of it, whatever came before */
  whole: boolean;
  cells: Record<string, HexCell>;
  goneCells: string[];
  towns: TownNews[];
  goneTowns: number[];
  /** Of what else each map saves (where the player is, say) what changed.
   *  Null: it is not there any more */
  hexRest: Json;
  townRest: Json;
}

/** Keeps what it was given last, and says what is different now */
class Changes {
  private known = new Map<string, string>();

  /** The keys whose value is new, and those that are gone */
  find(entries: Iterable<[string, unknown]>): { changed: string[]; gone: string[] } {
    const now = new Map<string, string>();
    const changed: string[] = [];
    for (const [key, value] of entries) {
      const text = JSON.stringify(value);
      now.set(key, text);
      if (this.known.get(key) !== text) changed.push(key);
    }
    const gone = [...this.known.keys()].filter((key) => !now.has(key));
    this.known = now;
    return { changed, gone };
  }

  /** The same for the parts of one thing: what changed, null for what is gone */
  parts(all: Json): Json {
    const { changed, gone } = this.find(Object.entries(all));
    return Object.fromEntries([
      ...changed.map((key) => [key, all[key]]),
      ...gone.map((key) => [key, null]),
    ]);
  }
}

export class MapTeller {
  private cells = new Changes();
  private towns = new Changes();
  /** Of all towns, by "town room" */
  private rooms = new Changes();
  private hexRest = new Changes();
  private townRest = new Changes();
  /** (Begins anywhere: a page may still hold what another one told, before the
   *  app was started again, and must not take this one's news for the next) */
  private n = Math.floor(Math.random() * 2 ** 40);

  /** The number of what was told last */
  get last(): number {
    return this.n;
  }

  /** The changes since the last time (null: none), or the whole of it */
  tell(hexes: HexMapStore, towns: TownMapStore, whole: boolean): MapNews | null {
    if (whole) {
      this.cells = new Changes();
      this.towns = new Changes();
      this.rooms = new Changes();
      this.hexRest = new Changes();
      this.townRest = new Changes();
    }
    const { cells, ...hexRest } = hexes.serialize();
    const { towns: saved, ...townRest } = towns.serialize() as Json & {
      towns: (SavedTown & { rooms: TownRoom[] })[];
    };
    const c = this.cells.find(Object.entries(cells));
    const t = this.towns.find(saved.map(({ rooms: _, ...town }) => [String(town.id), town]));
    const rooms = new Map<string, TownRoom>();
    for (const town of saved)
      for (const room of town.rooms) rooms.set(`${town.id} ${room.id}`, room);
    const r = this.rooms.find(rooms);

    const changed = new Map<number, TownNews>();
    const newsOf = (id: number) => {
      const news = changed.get(id) ?? { id, rooms: [], goneRooms: [] };
      changed.set(id, news);
      return news;
    };
    const goneTowns = t.gone.map(Number);
    for (const key of t.changed) {
      const { rooms: _, ...town } = saved.find((s) => String(s.id) === key)!;
      newsOf(town.id).town = town as SavedTown;
    }
    for (const key of r.changed) newsOf(Number(key.split(' ')[0])).rooms.push(rooms.get(key)!);
    for (const key of r.gone) {
      const [town, room] = key.split(' ').map(Number);
      if (!goneTowns.includes(town)) newsOf(town).goneRooms.push(room);
    }

    const news: MapNews = {
      n: this.n + 1,
      whole,
      cells: Object.fromEntries(c.changed.map((key) => [key, cells[key]])),
      goneCells: c.gone,
      towns: [...changed.values()],
      goneTowns,
      hexRest: this.hexRest.parts(hexRest),
      townRest: this.townRest.parts(townRest),
    };
    const none =
      [c.changed, c.gone, news.towns, goneTowns].every((list) => list.length === 0) &&
      [news.hexRest, news.townRest].every((rest) => Object.keys(rest).length === 0);
    if (none && !whole) return null;
    this.n++;
    return news;
  }
}

/**
 * What it is told goes into the maps it has: made anew from all that is saved
 * at every step of a walk, they kept a phone busy for a third of a second.
 */
export class MapCopy {
  hexes = new HexMapStore();
  towns = new TownMapStore();
  private n = -1;
  private hexRest: Json = {};
  private townRest: Json = {};
  private saved = new Map<number, SavedTown>();

  /** The number of the news it is as new as (-1: it has none) */
  get last(): number {
    return this.n;
  }

  /** Takes the news in; false: some are missing, ask for the whole of it */
  take(news: MapNews): boolean {
    if (news.whole) {
      this.hexRest = {};
      this.townRest = {};
      this.saved.clear();
    } else if (news.n !== this.n + 1) return false;
    this.n = news.n;
    Object.assign(this.hexRest, news.hexRest);
    Object.assign(this.townRest, news.townRest);
    for (const id of news.goneTowns) this.saved.delete(id);
    for (const { town } of news.towns) if (town) this.saved.set(town.id, town);

    // A map of the hexes and the towns in the news alone: reading a saved map
    // sees to it that nothing in there is missing or makes no sense
    const hexes = HexMapStore.deserialize({ ...this.hexRest, cells: news.cells });
    const towns = TownMapStore.deserialize({
      ...this.townRest,
      towns: news.towns.map(({ id, rooms, goneRooms }) => {
        const all = new Map(news.whole ? [] : this.towns.get(id)?.rooms);
        for (const gone of goneRooms) all.delete(gone);
        for (const room of rooms) all.set(room.id, room);
        return { ...this.saved.get(id), rooms: [...all.values()] };
      }),
    });
    if (news.whole) {
      this.hexes = hexes;
      this.towns = towns;
      return true;
    }
    this.hexes.takeOver(hexes, news.goneCells);
    this.towns.takeOver(towns, news.goneTowns, this.townRest);
    return true;
  }
}
