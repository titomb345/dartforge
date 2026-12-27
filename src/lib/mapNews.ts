/**
 * The maps on a phone: a copy of the saved map (over a megabyte), brought up
 * to date with only the hexes and towns that changed. MapTeller is the
 * computer's end, MapCopy the phone's.
 */

import { HexMapStore } from './hexMap';
import { TownMapStore } from './townMap';

type Json = Record<string, unknown>;
interface SavedTown {
  id: number;
}

export interface MapNews {
  /** One more than the news before it: a gap means something was missed */
  n: number;
  /** All of it, whatever came before */
  whole: boolean;
  cells: Json;
  goneCells: string[];
  towns: SavedTown[];
  goneTowns: number[];
  /** The rest of each save, which is small */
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
}

export class MapTeller {
  private cells = new Changes();
  private towns = new Changes();
  private rest = '';
  private n = 0;

  /** The changes since the last time (null: none), or the whole of it */
  tell(hexes: HexMapStore, towns: TownMapStore, whole: boolean): MapNews | null {
    if (whole) {
      this.cells = new Changes();
      this.towns = new Changes();
    }
    const { cells, ...hexRest } = hexes.serialize() as unknown as Json & { cells: Json };
    const { towns: saved, ...townRest } = towns.serialize() as Json & { towns: SavedTown[] };
    const c = this.cells.find(Object.entries(cells));
    const t = this.towns.find(saved.map((town) => [String(town.id), town]));
    const rest = JSON.stringify([hexRest, townRest]);
    const same = rest === this.rest;
    this.rest = rest;
    const none = [c.changed, c.gone, t.changed, t.gone].every((keys) => keys.length === 0);
    if (none && same && !whole) return null;
    const changedTowns = new Set(t.changed);
    return {
      n: ++this.n,
      whole,
      cells: Object.fromEntries(c.changed.map((key) => [key, cells[key]])),
      goneCells: c.gone,
      towns: saved.filter((town) => changedTowns.has(String(town.id))),
      goneTowns: t.gone.map(Number),
      hexRest,
      townRest,
    };
  }
}

export class MapCopy {
  hexes = new HexMapStore();
  towns = new TownMapStore();
  private n = -1;
  private cells: Json = {};
  private saved = new Map<number, SavedTown>();

  /** Takes the news in; false: some are missing, ask for the whole of it */
  take(news: MapNews): boolean {
    if (news.whole) {
      this.cells = {};
      this.saved.clear();
    } else if (news.n !== this.n + 1) return false;
    this.n = news.n;
    for (const key of news.goneCells) delete this.cells[key];
    Object.assign(this.cells, news.cells);
    for (const id of news.goneTowns) this.saved.delete(id);
    for (const town of news.towns) this.saved.set(town.id, town);
    // (Copies: a store makes what it is given its own)
    this.hexes = HexMapStore.deserialize(structuredClone({ ...news.hexRest, cells: this.cells }));
    this.towns = TownMapStore.deserialize(
      structuredClone({ ...news.townRest, towns: [...this.saved.values()] })
    );
    return true;
  }
}
