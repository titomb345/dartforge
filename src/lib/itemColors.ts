/**
 * The color of a thing, for the drawing of it: the game's own where it has
 * drawn the thing in one, else by the words that describe it ("a suit of amber
 * Starplate armor" is amber). The dyes are the ones that can be made in the
 * game. Names in lists only ever show the game's own colors (ItemName).
 */
import { mudColorToCss } from './ansiColorExtract';
import { itemWords } from './heldItems';
import { canonItem, type ItemPaint } from './loadout';

const DYES: Record<string, string> = {
  red: '#d04545',
  'dark red': '#a02f2f',
  crimson: '#c4304a',
  scarlet: '#e2452f',
  burgundy: '#94304a',
  russet: '#a9562f',
  orange: '#e0822f',
  'light orange': '#f0aa5c',
  'dark orange': '#c06a1c',
  peach: '#f2b08c',
  coral: '#f07f6a',
  amber: '#f0a832',
  yellow: '#e6d046',
  cream: '#efe6c0',
  beige: '#d6c7a1',
  tan: '#c8a878',
  brown: '#a0744e',
  olive: '#98a04a',
  green: '#4fae55',
  'light green': '#8fdc8f',
  'dark green': '#3a8a48',
  'forest green': '#3f8f56',
  viridian: '#40a07c',
  teal: '#35a8a0',
  blue: '#5588ee',
  'light blue': '#8ec4f5',
  'dark blue': '#4a6cc8',
  'midnight blue': '#5566b8',
  'blue-grey': '#8296ad',
  azure: '#4fa8ee',
  indigo: '#7470dd',
  violet: '#a070ec',
  purple: '#aa66dd',
  mauve: '#c49ad0',
  lavender: '#b8a4ea',
  magenta: '#e055c0',
  pink: '#f58ab8',
  white: '#f2f2ee',
  'silver-white': '#dfe5ea',
  grey: '#9a9da2',
  gray: '#9a9da2',
  'dark grey': '#7d8086',
  black: '#83868f',
  blackened: '#83868f',
  opalescent: '#cfe6ea',
  octarine: '#b8e05a',
};

const METALS_AND_GEMS: Record<string, string> = {
  mythril: '#a9d2ee',
  silver: '#ccd5de',
  silvered: '#ccd5de',
  silversilk: '#ccd5de',
  shadowsilk: '#8683a6',
  gold: '#eec244',
  golden: '#eec244',
  electrum: '#e4dc9c',
  steel: '#a4afba',
  iron: '#939aa3',
  metal: '#a4afba',
  zinc: '#a9b4bb',
  pewter: '#9ba1a5',
  bronze: '#c98f4c',
  copper: '#d8804f',
  brass: '#d6b050',
  latten: '#d6b050',
  diamond: '#dff3fa',
  crystal: '#c0e8f0',
  crystalline: '#c0e8f0',
  quartz: '#e6dde2',
  pearl: '#efe9dd',
  opal: '#cfe6ea',
  moonstone: '#d3def0',
  emerald: '#3fc47c',
  malachite: '#3db383',
  jade: '#5fbf8a',
  peridot: '#b0d858',
  moldavite: '#7fae52',
  turquoise: '#45ccc4',
  aquamarine: '#80dcdc',
  sapphire: '#4c7cf0',
  azurite: '#4574dc',
  'lapis lazuli': '#4c70d8',
  amethyst: '#ac74e4',
  ametrine: '#c89ac0',
  ruby: '#e23a58',
  garnet: '#b83a48',
  spinel: '#e0506e',
  carnelian: '#e0663c',
  jacinth: '#e87842',
  sunstone: '#f0a050',
  topaz: '#f0c04c',
  citrine: '#ecd050',
  cairngorm: '#a87c58',
  tourmaline: '#e070a0',
  bloodstone: '#4e8a64',
  onyx: '#83868f',
  ebony: '#83868f',
};

const PLAIN: Record<string, string> = {
  bone: '#d8cfb4',
  ivory: '#e8e0c8',
  glass: '#a9cdd2',
  leather: '#b08a63',
  suede: '#b08a63',
  wooden: '#b08a5c',
  wood: '#b08a5c',
  oak: '#b08a5c',
  cedar: '#b87c58',
  pine: '#c4a26c',
  stone: '#9b9b94',
};

const KINDS = [DYES, METALS_AND_GEMS, PLAIN];
const COLOR = new Map(
  KINDS.flatMap((colors, kind) => Object.entries(colors).map(([w, c]) => [w, [c, kind]] as const))
);
// The longest first: "midnight blue" before "blue"
const WORDS = new RegExp(
  `\\b(?:${[...COLOR.keys()].sort((a, b) => b.length - a.length).join('|')})\\b`,
  'gi'
);

interface Word {
  at: number;
  end: number;
  color: string;
  kind: number;
  /** Part of "silver-trimmed": the trim's color, not the thing's */
  aside: boolean;
}

function colorWords(text: string): Word[] {
  const words: Word[] = [];
  for (const m of text.matchAll(WORDS)) {
    const at = m.index ?? 0;
    const end = at + m[0].length;
    const [color, kind] = COLOR.get(m[0].toLowerCase())!;
    const before = words[words.length - 1];
    // "purple diamond", "black steel": the dye's color holds for both
    const dyed = before?.kind === 0 && kind > 0 && text.slice(before.end, at) === ' ';
    const aside = /^-(?!lacquered|enameled|dyed|colored|tinted)/.test(text.slice(end));
    words.push({ at, end, color: dyed ? before.color : color, kind, aside });
  }
  return words;
}

/** The word that says what color the thing is: the last dye, else metal, else leather */
function mainWord(words: Word[], thingEnd: number): Word | undefined {
  const near = words.filter((w) => w.end <= thingEnd && !w.aside).reverse();
  return near.find((w) => w.kind === 0) ?? near.find((w) => w.kind === 1) ?? near[0];
}

type Paints = Readonly<Record<string, ItemPaint>>;
type Theme = Record<string, string>;

/** The color of the thing itself; null: nothing says one */
export function itemColor(name: string, paints: Paints, theme: Theme): string | null {
  for (const { color } of paints[canonItem(name)] ?? []) {
    const css = mudColorToCss(color, theme);
    if (css) return css;
  }
  const [before, label, after] = itemWords(name);
  const thing = mainWord(colorWords(before + label), before.length + label.length);
  return (thing ?? colorWords(after)[0])?.color ?? null;
}
