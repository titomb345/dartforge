/**
 * Where the player left each map: the zoom of the world map and of every
 * town, and where it was dragged to. The panel builds a canvas anew
 * whenever the view switches between hexes and rooms, goes full screen or
 * reopens, and each used to start at zoom 1.
 *
 * - A town never zoomed takes the zoom last used in any town.
 * - A dragged position comes back only while the player still stands where
 *   they stood when they dragged it (or is not on that map at all): once
 *   they move, the map follows them.
 *
 * Kept on this device (localStorage), for all characters: they share one
 * map (sharedMap.ts).
 */

interface SavedPan {
  x: number;
  y: number;
  /** Where the player stood (see playerAt in the canvases) */
  at: string;
}

interface Saved {
  zoom: Record<string, number>;
  pan: Record<string, SavedPan>;
}

const STORAGE_KEY = 'dartforge:map-views';
export const MIN_ZOOM = 0.2;
/** The world map: far enough out to have all of it in a pinned panel */
export const WORLD_MIN_ZOOM = 0.04;
export const MAX_ZOOM = 4;
/** Most maps remembered of each kind: the oldest go first */
const MAX_KEPT = 300;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const clampZoom = (z: number, min = MIN_ZOOM) => Math.max(min, Math.min(MAX_ZOOM, z));

/** The zoom after a turn of the wheel, or a pinch, which browsers tell as the
 *  wheel with Ctrl held (fingers.ts too): that one goes by how far it went */
export function wheelZoom(
  e: { deltaY: number; ctrlKey: boolean },
  was: number,
  step: number,
  min = MIN_ZOOM
): number {
  const by = e.ctrlKey ? Math.exp(-e.deltaY / 100) : e.deltaY > 0 ? 1 / step : step;
  return clampZoom(was * by, min);
}

/**
 * Zooming out, no empty space comes in at one side while map is cut off at the
 * other: the pan along one axis that keeps a map from `from` to `to` in a
 * `view` pixels wide, once it fits all of it.
 */
export function keepInView(
  pan: number,
  [from, to]: readonly [number, number],
  view: number,
  zoom: number
): number {
  const half = view / 2 / zoom;
  const a = -half - from; // its start at the view's start
  const b = half - to; // its end at the view's end
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), pan));
}

export class MapViews {
  private data: Saved | null = null;

  constructor(private readonly storage: () => Storage | null) {}

  private load(): Saved {
    if (this.data) return this.data;
    const data: Saved = { zoom: {}, pan: {} };
    try {
      const raw = JSON.parse(this.storage()?.getItem(STORAGE_KEY) ?? '{}') as Partial<Saved>;
      for (const [k, z] of Object.entries(raw.zoom ?? {}))
        if (isNum(z)) data.zoom[k] = clampZoom(z, WORLD_MIN_ZOOM);
      for (const [k, p] of Object.entries(raw.pan ?? {})) {
        if (p && isNum(p.x) && isNum(p.y) && typeof p.at === 'string') data.pan[k] = p;
      }
    } catch {
      // Unreadable: start over, it is only a view
    }
    return (this.data = data);
  }

  private save(): void {
    const data = this.load();
    for (const kept of [data.zoom, data.pan]) {
      const keys = Object.keys(kept);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_KEPT))) delete kept[k];
    }
    try {
      this.storage()?.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Storage full or blocked: remembered until the app closes
    }
  }

  /** The zoom of map `key`; else the last one used on a map of its `kind` */
  zoom(kind: string, key: string): number {
    const { zoom } = this.load();
    return zoom[key] ?? zoom[`last:${kind}`] ?? 1;
  }

  setZoom(kind: string, key: string, zoom: number): void {
    const saved = this.load().zoom;
    for (const k of [key, `last:${kind}`]) {
      delete saved[k]; // re-added last: the newest
      saved[k] = zoom;
    }
    this.save();
  }

  /** Where map `key` was dragged to; null once the player is elsewhere on
   *  it (`at`; null when they are not on this map) */
  pan(key: string, at: string | null): { x: number; y: number } | null {
    const p = this.load().pan[key];
    return p && (at === null || p.at === at) ? { x: p.x, y: p.y } : null;
  }

  setPan(key: string, pan: { x: number; y: number }, at: string | null): void {
    const saved = this.load().pan;
    delete saved[key];
    saved[key] = { x: pan.x, y: pan.y, at: at ?? '' };
    this.save();
  }

  /** The map follows the player again */
  clearPan(key: string): void {
    const saved = this.load().pan;
    if (!(key in saved)) return;
    delete saved[key];
    this.save();
  }
}

export const mapViews = new MapViews(() =>
  typeof localStorage === 'undefined' ? null : localStorage
);
