/**
 * Map marker/icon vocabulary shared by the hex map and the town map:
 * the types the Shift+click picker offers and the auto-classification rules
 * (corpus-derived). The drawings are in mapGlyphs.ts.
 *
 * Hex landmarks: DartMUD's hex art annotates cells with landmark text
 * ("O) a jagged cave in the side of a mountain"). Mining 5 years of logs
 * produced a small stable vocabulary — settlements, fortresses, towers,
 * caves/openings, temples, graveyards, camps/pavilions, farms, and
 * boats/landings — which auto-classifies to a distinct icon. Anything
 * else keeps the generic landmark diamond. Users can override any hex
 * from the picker; an explicit choice is never re-classified.
 *
 * Town rooms: classified from the room name, plus the description for
 * bulletin boards.
 */
import type { MarkerGlyph } from './mapGlyphs';

/** Landmark gold: the generic diamond, and picker and tooltip text (icons
 *  have colors of their own, see mapGlyphs.ts) */
export const MARKER_COLOR = '#e8c97a';

// ---------------------------------------------------------------------------
// Hex landmark markers
// ---------------------------------------------------------------------------

export type HexMarkerType =
  | 'town'
  | 'house'
  | 'castle'
  | 'tower'
  | 'lighthouse'
  | 'cave'
  | 'temple'
  | 'ruins'
  | 'grave'
  | 'camp'
  | 'farm'
  | 'mine'
  | 'mountain'
  | 'palm'
  | 'boat'
  | PersonalMark;

/** Marks for the player's own use, offered on both maps */
type PersonalMark = 'portal' | 'danger' | 'treasure' | 'star' | 'flag';

export interface IconOption<T extends MarkerGlyph> {
  type: T;
  label: string;
}

const PERSONAL_MARKS: IconOption<PersonalMark>[] = [
  { type: 'portal', label: 'Portal' },
  { type: 'danger', label: 'Danger' },
  { type: 'treasure', label: 'Treasure' },
  { type: 'star', label: 'Favorite' },
  { type: 'flag', label: 'Flag' },
];

export const HEX_MARKER_TYPES: IconOption<HexMarkerType>[] = [
  { type: 'town', label: 'Town' },
  { type: 'house', label: 'House' },
  { type: 'castle', label: 'Castle' },
  { type: 'tower', label: 'Tower' },
  { type: 'lighthouse', label: 'Lighthouse' },
  { type: 'temple', label: 'Temple' },
  { type: 'ruins', label: 'Ruins' },
  { type: 'grave', label: 'Graveyard' },
  { type: 'cave', label: 'Cave' },
  { type: 'mine', label: 'Mine' },
  { type: 'mountain', label: 'Mountain' },
  { type: 'camp', label: 'Camp' },
  { type: 'farm', label: 'Farm' },
  { type: 'palm', label: 'Oasis/Island' },
  { type: 'boat', label: 'Boat/Dock' },
  ...PERSONAL_MARKS,
];

/** Ordered — first match wins ("a path leading to a fortress" is a castle,
 *  not a path; settlements outrank the buildings that make them up). */
const HEX_MARKER_RULES: [HexMarkerType, RegExp][] = [
  ['town', /\b(?:town|village|city|hamlet)\b/i],
  ['castle', /\b(?:castle|fortress|keep|citadel|palace)\b/i],
  ['lighthouse', /\blighthouse\b/i],
  ['tower', /\b(?:tower|windmill)\b/i],
  ['temple', /\b(?:temple|shrine|abbey|monastery|church|cathedral)\b/i],
  ['grave', /\b(?:graveyard|cemetery|crypt|tombs?|barrow)\b/i],
  [
    'cave',
    /\b(?:caves?|cavern|chasm|crater|cave mouth|dark opening|opening in the (?:hills?|mountains?|rocks?)|cleft in the rocks?|gap in the hills?|hole nestled)\b/i,
  ],
  ['camp', /\b(?:tents?|pavilions?|campfire|encampment|camp)\b/i],
  ['farm', /\b(?:farms?|plantation|orchard|vineyard)\b/i],
  ['boat', /\b(?:rowboat|barge|dhow|ferry|dock|ship|galley|sloop)\b/i],
  ['ruins', /\b(?:ruins?|rubble)\b/i],
  ['palm', /\b(?:oasis|palm trees?|island)\b/i],
  ['mountain', /\bvolcano\b/i],
  ['house', /\b(?:cabin|cottage|shack|house in the woods)\b/i],
];

/**
 * A vessel in a survey's legend ("1) a wooden rowboat christened "the
 * minnow"", "a ferry barge", "a pine rowboat") is no landmark: boats move.
 * Recorded as one, the rowboat the player sails in marked every hex it
 * crossed. A landing is a place ("a ferry landing on the shore of the
 * sea", "a dock"), and stays one.
 */
const VESSEL_RE = /\b(?:rowboat|boat|barge|dhow|ship|galley|sloop|canoe|raft|skiff)\b/i;
const MOORING_RE = /\b(?:landing|dock|pier|wharf|harbou?r|port|shipyard)\b/i;
export function isVesselLandmark(text: string): boolean {
  return VESSEL_RE.test(text) && !MOORING_RE.test(text);
}

/** Classify a landmark description → marker type, or null (generic diamond). */
export function classifyLandmark(text: string): HexMarkerType | null {
  for (const [type, re] of HEX_MARKER_RULES) {
    if (re.test(text)) return type;
  }
  return null;
}

/** Classify a cell from all its landmarks — first classifiable one wins.
 *  (One definition, used by both live re-classification and load.) */
export function classifyLandmarks(texts: string[]): HexMarkerType | null {
  for (const text of texts) {
    const m = classifyLandmark(text);
    if (m) return m;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Town room icons
// ---------------------------------------------------------------------------

export type RoomIconType =
  | 'bank'
  | 'shop'
  | 'market'
  | 'inn'
  | 'food'
  | 'post'
  | 'board'
  | 'temple'
  | 'healer'
  | 'smithy'
  | 'armor'
  | 'weapons'
  | 'clothes'
  | 'jeweler'
  | 'key'
  | 'magic'
  | 'potion'
  | 'library'
  | 'training'
  | 'hall'
  | 'ooc'
  | 'stable'
  | 'pets'
  | 'dock'
  | 'house'
  | 'bed'
  | 'garden'
  | 'water'
  | 'mine'
  | 'jail'
  | 'grave'
  | PersonalMark;

export const ROOM_ICON_TYPES: IconOption<RoomIconType>[] = [
  { type: 'bank', label: 'Bank' },
  { type: 'shop', label: 'Shop' },
  { type: 'market', label: 'Market' },
  { type: 'inn', label: 'Inn/Tavern' },
  { type: 'food', label: 'Food/Kitchen' },
  { type: 'post', label: 'Post Office' },
  { type: 'board', label: 'Bulletin Board' },
  { type: 'temple', label: 'Temple' },
  { type: 'healer', label: 'Healer' },
  { type: 'smithy', label: 'Smithy' },
  { type: 'armor', label: 'Armor' },
  { type: 'weapons', label: 'Weapons' },
  { type: 'clothes', label: 'Clothes' },
  { type: 'jeweler', label: 'Jeweler' },
  { type: 'key', label: 'Locksmith' },
  { type: 'magic', label: 'Magic' },
  { type: 'potion', label: 'Potions/Herbs' },
  { type: 'library', label: 'Library/Study' },
  { type: 'training', label: 'Training' },
  { type: 'hall', label: 'Guild/Town Hall' },
  { type: 'ooc', label: 'OOC Room' },
  { type: 'stable', label: 'Stable' },
  { type: 'pets', label: 'Pets' },
  { type: 'dock', label: 'Dock' },
  { type: 'house', label: 'House' },
  { type: 'bed', label: 'Bedroom' },
  { type: 'garden', label: 'Garden' },
  { type: 'water', label: 'Water' },
  { type: 'mine', label: 'Mine' },
  { type: 'jail', label: 'Jail' },
  { type: 'grave', label: 'Graveyard' },
  ...PERSONAL_MARKS,
];

/** Names of ways and outsides: "Temple Road" is no temple, "Tannery Roof"
 *  no tannery, and an inn's hallway is not where the beer is */
const PASSAGE_RE =
  /\b(?:roads?|streets?|avenue|lane|alley(?:way)?|way|path|intersection|outskirts|outside|under|hallway|corridor|roof)\b/i;

/** Ordered, first match wins: what a shop sells before the plain shop */
const ROOM_ICON_NAME_RULES: [RoomIconType, RegExp][] = [
  ['portal', /\bportal\b/i],
  ['ooc', /\b(?:OOC|chat room)\b/i],
  ['post', /\b(?:post office|messenger|pigeon service)\b/i],
  ['bank', /(?<!\b(?:stream|river|creek|sand|mud|lake)\s?)\bbank\b|\bforeign exchange\b/i],
  ['inn', /\b(?:inn|tavern|taproom|pub|alehouse|common room)\b/i],
  ['temple', /\b(?:temple|church|shrine|chapel|abbey|cathedral|basilica|sanctuary)\b/i],
  ['smithy', /\b(?:smithy|forge|blacksmith|smith's|metalworks|farrier)\b/i],
  ['key', /\b(?:locksmith|keysmith)\b/i],
  ['stable', /\b(?:stables?|stableyard)\b/i],
  ['pets', /\b(?:pet ?shop|kennel)\b/i],
  ['armor', /\b(?:armou?r|armou?ry|armou?rer|barding)\b/i],
  ['weapons', /\b(?:weapons?|weaponsmith|fletcher|bowyer|swordsmith)\b/i],
  ['clothes', /\b(?:tailor|clothier|outfitter|tannery|leathers|fibers|weaver)\b/i],
  ['jeweler', /\b(?:jewell?er|jewell?ery|jewels)\b/i],
  ['potion', /\b(?:alchemist|apothecary|herbalist|laboratory)\b/i],
  ['magic', /\b(?:sorcery|magic shop)\b/i],
  ['healer', /\b(?:healer(?!'s garden)|infirmary|hospital)\b/i],
  ['library', /\b(?:library|study|classroom|bookshop)\b/i],
  ['training', /\b(?:training|gym|gymnasium|practice room|arena|archery range|dojo)\b/i],
  ['food', /\b(?:kitchen(?! garden)|bakery|butcher|messhall|dining (?:room|hall)|restaurant)\b/i],
  [
    'shop',
    /\b(?:shop|store|grocer|trading post|emporium|mercantile|pottery|trinkets|curiosities)\b/i,
  ],
  ['market', /\b(?:market|souk|bazaar|fairground)\b/i],
  ['dock', /\b(?:docks?|pier|wharf|marina|shipyard|boathouse|jetty|ferry landing)\b/i],
  ['jail', /\b(?:jail|prison|dungeon|a cell)\b/i],
  ['treasure', /\b(?:treasure|vault)\b/i],
  ['grave', /\b(?:graveyard|cemetery|crypt|tomb|sepulch(?:er|re)|necropolis|mausoleum)\b/i],
  ['hall', /\b(?:town hall|council chamber)\b/i],
  ['water', /\b(?:fountain|well|hot spring|mountain spring|bathhouse)\b/i],
  ['garden', /\b(?:garden|greenhouse|grove)\b/i],
];

/** Classify a room by name (and description, for bulletin boards). */
export function classifyRoomIcon(name: string, desc: string): RoomIconType | null {
  if (!PASSAGE_RE.test(name)) {
    for (const [type, re] of ROOM_ICON_NAME_RULES) {
      if (re.test(name)) return type;
    }
  }
  if (/\bbulletin board\b/i.test(name) || /\bbulletin board\b/i.test(desc)) return 'board';
  return null;
}

/**
 * The generation of the room rules, saved with a town map. The map keeps an
 * icon without how it got there, so a save from before these rules is
 * brought up to date once (upgradeRoomIcon).
 */
export const ROOM_ICON_RULES = 2;

/** The room rules of v1.31 and before, only to tell their icons from chosen ones */
const OLD_ROOM_RULES: [RoomIconType, RegExp][] = [
  ['bank', /\bbank\b/i],
  ['inn', /\b(?:inn|tavern|taproom|pub|alehouse|common room)\b/i],
  ['temple', /\b(?:temple|church|shrine|chapel|abbey|cathedral|sanctuary)\b/i],
  ['smithy', /\b(?:smithy|forge|blacksmith|smith's)\b/i],
  ['stable', /\bstables?\b/i],
  [
    'shop',
    /\b(?:shop|store|market|bakery|butcher|tailor|outfitter|grocer|apothecary|alchemist|trading post|armou?ry|fletcher|jewell?er|emporium|clothier|tannery|pottery)\b/i,
  ],
];

/** The icon of a room saved under the old rules: classified anew when it is
 *  the one they gave (or none), kept when the player chose it */
export function upgradeRoomIcon(
  icon: RoomIconType | 'none' | null,
  name: string,
  desc: string
): RoomIconType | 'none' | null {
  const old =
    OLD_ROOM_RULES.find(([, re]) => re.test(name))?.[0] ??
    (/\bbulletin board\b/i.test(`${name}\n${desc}`) ? 'board' : null);
  return icon === null || icon === old ? classifyRoomIcon(name, desc) : icon;
}
