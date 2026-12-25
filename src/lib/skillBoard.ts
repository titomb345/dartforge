/** What the Skills panel lists: its views, their sections, and the order in them */

import type { CharacterSkillFile, SkillCategory, SkillRecord } from '../types/skills';
import { charDisplayName } from './panelUtils';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  getSkillCategory,
  getSkillSubcategory,
  SUBCATEGORY_ORDER,
} from './skillCategories';
import { lookUpSkill } from './skillLookup';
import { getImprovesToNextTier } from './skillTiers';

/** A group of skills (magic holds the spells too), all of one's own, or what
 *  improved lately */
export type SkillView = 'lately' | 'all' | Exclude<SkillCategory, 'spells'>;
export type SkillSort = 'name' | 'count' | 'next';

export interface SkillRow {
  record: SkillRecord;
  /** The name as the panel shows it */
  name: string;
  /** Whose it is, when not the character's own (the key in the file) */
  pet?: string;
}

export interface SkillSection {
  id: string;
  label: string;
  rows: SkillRow[];
}

const GROUPS = CATEGORY_ORDER.filter((c): c is Exclude<SkillCategory, 'spells'> => c !== 'spells');

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long ago a skill improved, in days begun since (the last: how far back
 *  the Lately view goes) */
const LATELY: [label: string, days: number][] = [
  ['Today', 0],
  ['Yesterday', 1],
  ['Last 7 days', 7],
  ['Last 30 days', 30],
];

export function skillRow(record: SkillRecord, pet?: string): SkillRow {
  const { skill } = record;
  const name = getSkillCategory(skill).includes('spells') ? skill.replace(/ /g, '_') : skill;
  return pet === undefined ? { record, name } : { record, name, pet };
}

/** Closest to the next rank first; the last rank has no next */
const toNext = (r: SkillRow) => getImprovesToNextTier(r.record.count) || Infinity;

export function sortRows(rows: readonly SkillRow[], sort: SkillSort): SkillRow[] {
  const byName = (a: SkillRow, b: SkillRow) => a.name.localeCompare(b.name);
  return [...rows].sort((a, b) => {
    if (sort === 'count') return b.record.count - a.record.count || byName(a, b);
    if (sort === 'next') {
      const [na, nb] = [toNext(a), toNext(b)];
      if (na !== nb) return na < nb ? -1 : 1;
    }
    return byName(a, b);
  });
}

const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);

/** The skills improved in the last 30 days, newest first, by when */
function latelySections(data: CharacterSkillFile, now: number): SkillSection[] {
  const today = midnight(now);
  const found = new Map<string, SkillRow[]>();
  const rows = Object.values(data.skills)
    .filter((r) => r.count > 0)
    .sort((a, b) => b.lastImproveAt.localeCompare(a.lastImproveAt));
  for (const record of rows) {
    // (Rounded: a day the clocks change is not 24 hours long)
    const ago = Math.round((today - midnight(Date.parse(record.lastImproveAt))) / DAY_MS);
    const label = LATELY.find(([, days]) => ago <= days)?.[0];
    if (label) found.set(label, [...(found.get(label) ?? []), skillRow(record)]);
  }
  return [...found].map(([label, list]) => ({ id: `lately:${label}`, label, rows: list }));
}

const inCategory = (data: CharacterSkillFile, category: SkillCategory) =>
  Object.values(data.skills)
    .filter((r) => getSkillCategory(r.skill).includes(category))
    .map((r) => skillRow(r));

/** The groups with something in them, and how many skills each holds */
export function skillGroups(data: CharacterSkillFile): Map<SkillView, number> {
  const groups = new Map<SkillView, number>();
  for (const id of GROUPS) {
    const count =
      id === 'pets'
        ? Object.values(data.pets).reduce((sum, p) => sum + Object.keys(p).length, 0)
        : inCategory(data, id).length + (id === 'magic' ? inCategory(data, 'spells').length : 0);
    if (count > 0) groups.set(id, count);
  }
  return groups;
}

/** The sections of a view; those with nothing in them are left out */
export function skillSections(
  data: CharacterSkillFile,
  view: SkillView,
  sort: SkillSort,
  now: number,
  splitCombat = true
): SkillSection[] {
  if (view === 'lately') return latelySections(data, now);
  const section = (id: string, label: string, rows: SkillRow[]): SkillSection[] =>
    rows.length > 0 ? [{ id, label, rows: sortRows(rows, sort) }] : [];

  // (Not in "all": they are not the character's own)
  if (view === 'pets') {
    return Object.keys(data.pets)
      .sort((a, b) => a.localeCompare(b))
      .flatMap((pet) =>
        section(
          `pet:${pet}`,
          charDisplayName(pet),
          Object.values(data.pets[pet]).map((r) => skillRow(r, pet))
        )
      );
  }
  const shown = CATEGORY_ORDER.filter(
    (c) => c !== 'pets' && (view === 'all' || c === view || (c === 'spells' && view === 'magic'))
  );
  return shown.flatMap((c) => {
    // (Among languages the "language#" goes without saying)
    const rows = inCategory(data, c).map((r) =>
      c === 'language' ? { ...r, name: r.name.replace(/^language#/, '') } : r
    );
    const parts = splitCombat ? SUBCATEGORY_ORDER[c] : undefined;
    if (!parts) return section(c, CATEGORY_LABELS[c], rows);
    return parts.flatMap((part) =>
      section(
        `${c}:${part}`,
        part === 'General' ? CATEGORY_LABELS[c] : part,
        rows.filter((r) => getSkillSubcategory(r.record.skill, c) === part)
      )
    );
  });
}

/** Every skill whose name holds `text`, the character's own first; the one it
 *  is short for ("2hs", "lg") before all */
export function findSkills(data: CharacterSkillFile, text: string, sort: SkillSort): SkillRow[] {
  const plain = (s: string) => s.toLowerCase().replace(/[_ ]+/g, ' ').trim();
  const want = plain(text);
  const { name } = lookUpSkill(text, Object.keys(data.skills));
  const meant = (r: SkillRow) => name !== null && plain(r.record.skill) === plain(name);
  const match = (rows: SkillRow[]) => {
    const rest = rows.filter((r) => !meant(r) && plain(r.record.skill).includes(want));
    return [...rows.filter(meant), ...sortRows(rest, sort)];
  };
  return [
    ...match(Object.values(data.skills).map((r) => skillRow(r))),
    ...match(
      Object.entries(data.pets).flatMap(([pet, skills]) =>
        Object.values(skills).map((r) => skillRow(r, pet))
      )
    ),
  ];
}
