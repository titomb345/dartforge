/**
 * What is in a hand, for the drawing in the Body panel: a short name, and the
 * kind of thing it is by its last word (its color: itemColors.ts). Anything not
 * known is a bundle: the name beside it says what it is.
 */
export type ItemKind = keyof typeof KINDS | 'bundle';

const KINDS = {
  sword:
    'sword longsword shortsword greatsword broadsword scimitar blade falchion cutlass rapier katana wakizashi saber sabre claymore estoc',
  dagger: 'dagger knife dirk cinquedea stiletto tanto razor sickle',
  shield: 'shield buckler targe',
  tonfa: 'tonfa',
  pole: 'spear staff pole javelin quarterstaff trident halberd pike glaive naginata lance rod',
  wand: 'wand needle needles quill pen stick key hook spoon flute',
  axe: 'axe hatchet pickaxe pick cleaver adze',
  mace: 'hammer mace club maul morningstar flail cudgel mallet',
  shovel: 'shovel spade hoe rake',
  chain: 'chain rope whip lash cord coil',
  bow: 'bow longbow shortbow crossbow',
  book: 'spellbook book tome journal logbook',
  scroll: 'scroll scrolls letter map note parchment paper scrollcase',
  light: 'candle candles torch lantern lamp taper',
  bottle: 'vial vials flask bottle jug jar waterskin canteen',
  cup: 'goblet cup mug bowl chalice stein pitcher bucket',
  pipe: 'pipe',
  bag: 'bag bags sack backpack pack scrip pouch moneybag satchel purse',
  box: 'box chest case crate trunk pyx coffer',
  gem: 'pearl pearls gem gems jewel jewels diamond emerald emeralds sapphire sapphires ruby rubies spinel spinels opal glowstone orb crystal stone',
  fruit: 'banana bananas apple apples peach peaches orange oranges fruit',
  animal: 'hamster cat kitten terrier dog puppy rabbit mouse rat ferret squirrel hedgehog',
} as const;

const KIND_OF = new Map<string, ItemKind>(
  Object.entries(KINDS).flatMap(([kind, words]) =>
    words.split(' ').map((w) => [w, kind as ItemKind] as const)
  )
);

/** Words that belong to the one after them: "heater shield", "war hammer" */
const TWO_WORDS = new Set(
  'heater war great kite tower round long short bastard two-handed hand throwing battle smoking'.split(
    ' '
  )
);

/** The noun of a description and the words before it */
function split(name: string): { before: string[]; noun: string } {
  const plain = name
    .toLowerCase()
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/^(?:an?|the|some)\s+/, '')
    // "a pair of boots", "two handfuls of bananas"
    .replace(
      /^(?:[\w-]+ )*?(?:pairs?|suits?|sets?|bundles?|handfuls?|pinch(?:es)?|pieces?|chunks?|piles?|stacks?|ounces?|spools?) of (?:an? )?/,
      ''
    )
    .split(
      /,| (?:of|with|from|made|containing|filled|covered|inlaid|on|in|that|which|bearing)\b/
    )[0];
  const words = plain.split(/\s+/).filter(Boolean);
  return { before: words.slice(0, -1), noun: words[words.length - 1] ?? name };
}

export function itemKind(name: string): ItemKind {
  return KIND_OF.get(split(name).noun) ?? 'bundle';
}

export function itemLabel(name: string): string {
  const { before, noun } = split(name);
  const last = before[before.length - 1];
  return last && (TWO_WORDS.has(last) || /^\d+$/.test(last)) ? `${last} ${noun}` : noun;
}

/** A description cut around its short name: before, name, after */
export function itemWords(name: string): [string, string, string] {
  const plain = name.replace(/^(?:an?|the|some)\s+/i, '');
  const label = itemLabel(name);
  const at = ` ${plain.toLowerCase().replace(/[^\w'-]/g, ' ')} `.indexOf(` ${label} `);
  if (at < 0) return ['', plain, ''];
  return [plain.slice(0, at), plain.slice(at, at + label.length), plain.slice(at + label.length)];
}
