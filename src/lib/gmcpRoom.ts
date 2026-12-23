/**
 * Room.Info: the game's own description of the room the player stands in,
 * sent over GMCP (see lib/gmcp.ts). What the mappers take from it, as live
 * DartMUD sends it (Dec 2026):
 *
 *   world map: { "exits": { "north": "8499725d6f7e", "south": "", ... },
 *                "adjacent_terrain": { "north": "Pln", ... },
 *                "area": "", "name": "farmland", "num": "273b9392fa0a" }
 *   town:      { "exits": { "west": "", "east": "", "southwest": "" },
 *                "area": "nonhex\nbeaten_path",
 *                "name": "Western Foregate: before the gates of Soriktos \n< w e sw >",
 *                "num": "f4c56c12fa96" }
 *
 * Ids, from both servers' logs:
 *  - A world-map exit names the neighbor's ADDRESS, which stays the same
 *    through reboots. A hex's own `num` does not (47ca1a4315b7 became
 *    bf68cc683fd3, then cfd8f004c564, with the same six neighbor addresses),
 *    so a hex is known by the address its neighbors give it, never by num.
 *    A blank address is an exit the game does not offer: every blank one
 *    in the logs led onto water, or a few onto wasteland.
 *  - On live every town exit is blank: a town room's `num` is all it has.
 *    It names one room (no other room had it), and stays through a reboot
 *    (beta, Dec 4), but not always: the beta keep's senior Bedchamber was
 *    b103cf838b65 from Dec 4 to Dec 10 and fb9922e73b6e from Dec 13, so a
 *    saved num can go stale (TownLocalizer.onRoomInfo).
 *
 * Timing: the game checks every 4 seconds and sends what changed, so a
 * room passed through between two checks gets no message. A message comes
 * after all the text sent before it (the backend keeps the stream order),
 * so it describes the room of the last room text before it.
 */

import type { HexTerrainType } from './hexTerrainPatterns';
import { parseDirection, type Direction } from './hexUtils';
import { TOWN_DIR_ALIASES, type TownDir } from './townParser';

export interface GmcpRoomInfo {
  /** The room's own id ('' when missing) */
  num: string;
  /** The room's name, as its room text's name line prints it */
  name: string;
  /** The first line of the name as sent ("Western Foregate: before the
   *  gates of Soriktos"), for names that themselves hold a colon */
  title: string;
  /** Every exit the room offers, as sent: a direction word or a name */
  exitWords: string[];
  /** Exit word → destination address ('' when the game gives none) */
  exits: Record<string, string>;
  /** Area tags ("nonhex", "beaten_path", "market"...) */
  areas: string[];
  /** A world-map hex (not a town or building room) */
  hex: boolean;
  /** World map only: the hex's terrain, when the name says one we know */
  terrain: HexTerrainType | null;
  /** World map only: each neighbor's terrain, when sent and known */
  adjacent: Partial<Record<Direction, HexTerrainType>>;
  /** World map only: each neighbor's address, where the game gives one */
  neighbors: Partial<Record<Direction, string>>;
}

/** A hex's name is its terrain (the same words the score screen uses) */
const HEX_NAME_TERRAIN: Record<string, HexTerrainType> = {
  'vast plains': 'plains',
  plains: 'plains',
  farmland: 'farmland',
  hills: 'hills',
  swamp: 'swamp',
  wasteland: 'wasteland',
  ocean: 'water',
  water: 'water',
  'tall mountains': 'mountains',
  mountains: 'mountains',
  desert: 'desert',
  woods: 'woods',
};

/** adjacent_terrain codes. Matched against the hex art of the same view in
 *  every log: Ocn and Wtr were drawn as water (~) all 146 times. */
const ADJACENT_CODE_TERRAIN: Record<string, HexTerrainType> = {
  Pln: 'plains',
  Frm: 'farmland',
  Hls: 'hills',
  Swp: 'swamp',
  Wst: 'wasteland',
  Ocn: 'water',
  Wtr: 'water',
  Mtn: 'mountains',
  Dst: 'desert',
  Wds: 'woods',
};

const HEX_DIRS: readonly Direction[] = ['n', 'ne', 'se', 's', 'sw', 'nw'];

/** Text markup the game once left in a name ("{w}{c:bold:Healer's Hall}",
 *  Dec 19 2026): the text inside is kept, the codes go */
const stripMarkup = (s: string): string =>
  s.replace(/\{\w+(?::\w+)*:([^{}:]*)\}/g, '$1').replace(/\{\w+\}/g, '');

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Read a Room.Info message's data (the JSON as sent). Null when it is not
 * a Room.Info the mappers can use (unreadable, or no name).
 */
export function parseRoomInfo(data: string): GmcpRoomInfo | null {
  let j: unknown;
  try {
    j = JSON.parse(data);
  } catch {
    return null;
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const o = j as Record<string, unknown>;
  // "Western Foregate: before the gates of Soriktos \n< w e sw >": the name
  // runs to the first colon on the first line; a hex's name has neither
  const rawName = stripMarkup(str(o.name));
  const firstLine = rawName.split('\n')[0];
  const colon = firstLine.indexOf(':');
  const name = (colon >= 0 ? firstLine.slice(0, colon) : firstLine).trim();
  if (!name) return null;

  const exits: Record<string, string> = {};
  if (o.exits && typeof o.exits === 'object' && !Array.isArray(o.exits)) {
    for (const [word, addr] of Object.entries(o.exits as Record<string, unknown>)) {
      exits[word.toLowerCase()] = str(addr);
    }
  }
  const exitWords = Object.keys(exits);
  const areas = str(o.area)
    .split('\n')
    .map((a) => a.trim())
    .filter(Boolean);

  // A hex: no area tags, no colon in the name, and nothing but the six hex
  // directions for exits (the Underdark and the bat realm look like hexes
  // in other ways, but have area tags or town-style names)
  const hex =
    areas.length === 0 &&
    colon < 0 &&
    exitWords.every((w) => parseDirection(w) !== null) &&
    (HEX_NAME_TERRAIN[name.toLowerCase()] !== undefined || 'adjacent_terrain' in o);

  const adjacent: Partial<Record<Direction, HexTerrainType>> = {};
  const neighbors: Partial<Record<Direction, string>> = {};
  if (hex) {
    const adj = o.adjacent_terrain;
    if (adj && typeof adj === 'object' && !Array.isArray(adj)) {
      for (const [word, code] of Object.entries(adj as Record<string, unknown>)) {
        const dir = parseDirection(word);
        const terrain = ADJACENT_CODE_TERRAIN[str(code)];
        if (dir && terrain) adjacent[dir] = terrain;
      }
    }
    for (const [word, addr] of Object.entries(exits)) {
      const dir = parseDirection(word);
      if (dir && addr) neighbors[dir] = addr;
    }
  }

  return {
    num: str(o.num),
    name,
    title: firstLine.replace(/\s*<[^>]*>\s*$/, '').trim(),
    exitWords,
    exits,
    areas,
    hex,
    terrain: hex ? (HEX_NAME_TERRAIN[name.toLowerCase()] ?? null) : null,
    adjacent,
    neighbors,
  };
}

/** The six hex directions, in the order the mappers walk them */
export const ROOM_INFO_HEX_DIRS = HEX_DIRS;

/**
 * A town room's exits as the room text lists them: directions as TownDirs,
 * everything else as a named exit word ("out", "hole", "path").
 */
export function townExitsOf(info: GmcpRoomInfo): { dirs: TownDir[]; named: string[] } {
  const dirs: TownDir[] = [];
  const named: string[] = [];
  for (const word of info.exitWords) {
    const dir = TOWN_DIR_ALIASES[word];
    if (dir) {
      if (!dirs.includes(dir)) dirs.push(dir);
    } else if (!named.includes(word)) {
      named.push(word);
    }
  }
  return { dirs, named };
}

/**
 * Is `roomName` (a room text's name line) the room the message names? The
 * message joins name and short description with a colon, so a name that
 * itself holds one only shows in the whole first line.
 */
export function roomInfoNames(info: GmcpRoomInfo, roomName: string): boolean {
  return roomName === info.name || info.title.startsWith(`${roomName}:`);
}
