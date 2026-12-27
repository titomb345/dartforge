/** The Guide's search: "how do I mute someone" finds what tells it, best first */

import { HELP_CATEGORIES, type HelpItem } from './helpContent';

/** Words of a question that say nothing about what is looked for */
const SMALL = new Set(
  'a an and are be can do does for from get have how i in is it me my of on or so that the this to want what when where which who why will with you your'.split(
    ' '
  )
);

/** Every item once: some are told of in two sections */
export const ALL_ITEMS: readonly HelpItem[] = [
  ...new Map(HELP_CATEGORIES.flatMap((c) => c.items).map((i) => [i.title, i])).values(),
];

/** What to look for: lower case, without the small words and a plural's s */
export function guideWords(search: string): string[] {
  const all = search
    .toLowerCase()
    .split(/[\s,.?!"]+/)
    .filter(Boolean);
  const telling = all.filter((w) => !SMALL.has(w));
  return (telling.length > 0 ? telling : all).map((w) =>
    w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w
  );
}

const starts = (text: string, word: string) =>
  text.split(/[^\p{L}\p{N}/$+]+/u).some((w) => w.startsWith(word));

function score(item: HelpItem, words: readonly string[]): { found: number; points: number } {
  const title = item.title.toLowerCase();
  const text = item.description.toLowerCase();
  const also = item.also ?? '';
  const keys = (item.kbd ?? []).map((k) => k.toLowerCase());
  let found = 0;
  let points = 0;
  for (const w of words) {
    const at = starts(title, w)
      ? 12
      : title.includes(w) || keys.includes(w)
        ? 8
        : starts(also, w)
          ? 6
          : starts(text, w)
            ? // (Said early, it is what the item is about)
              4 - Math.min(2, text.indexOf(w) / 200)
            : text.includes(w)
              ? 1
              : 0;
    if (at > 0) found++;
    points += at;
  }
  return { found, points };
}

/** Items with every word; when none has, those with the most of them */
export function searchGuide(search: string, items = ALL_ITEMS): HelpItem[] {
  const words = guideWords(search);
  if (words.length === 0) return [];
  const scored = items.map((item) => ({ item, ...score(item, words) }));
  const most = Math.max(0, ...scored.map((s) => s.found));
  if (most === 0) return [];
  return scored
    .filter((s) => s.found === most)
    .sort((a, b) => b.points - a.points)
    .map((s) => s.item);
}

const SENTENCE = /(?<=[.!?]["”)]?) (?=["“A-Z(])/;
/** The first sentence or two: what points at a thing on the screen says no more */
export function gist(text: string, most = 220): string {
  let out = '';
  for (const sentence of text.split(SENTENCE)) {
    if (out && out.length + sentence.length > most) break;
    out += (out && ' ') + sentence;
  }
  return out;
}

/** A long text in pieces of a few sentences */
export function paragraphs(text: string, about = 260): string[] {
  const out: string[] = [];
  for (const sentence of text.split(SENTENCE)) {
    const last = out[out.length - 1];
    if (last !== undefined && last.length + sentence.length <= about)
      out[out.length - 1] = `${last} ${sentence}`;
    else out.push(sentence);
  }
  return out;
}

/** Where the words are, for one line: from its start, or from a little before the first */
export function around(text: string, words: readonly string[]): string {
  const at = Math.min(
    ...words.map((w) => text.toLowerCase().indexOf(w)).map((n) => (n < 0 ? Infinity : n))
  );
  if (!Number.isFinite(at) || at < 45) return text;
  return `… ${text.slice(text.indexOf(' ', at - 25) + 1)}`;
}

/** The text cut where a word starts with one of the words, with the case of each kept: every second part is a find */
export function cutAtWords(text: string, words: readonly string[]): string[] {
  if (words.length === 0) return [text];
  const any = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return text.split(new RegExp(`(?<![\\p{L}])(${any})`, 'giu'));
}
