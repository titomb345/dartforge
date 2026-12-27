/**
 * What skill or spell a few typed letters mean, for /skill, /apt and the
 * search in the Skills panel: its abbreviation ("2hs", "lg"), its name in any
 * spelling ("lirrins glow"), or the start of a word in it ("multi", "split",
 * "theory") when only one skill has it.
 */

import { CATEGORY_ORDER } from './skillCategories';
import { getSkillByAbbr, SKILL_DATA } from './skillData';
import { getSpellByAbbr, SPELL_DATA } from './spellData';

/** Letters it takes to go by the start of a word */
const MIN_START = 3;

/** "Lirrin's_glow" -> "lirrins glow" */
export const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const joined = (s: string) => plain(s).replace(/ /g, '');

/** What the game lists as a group, besides one skill: "show skills crafts" */
const GAME_GROUP = /^(fighter|mage|magic|thief|craft(s|ing)?|survival|move(ment)?)$/i;

/**
 * "mt <>" -> "mt" and "<>": what a skill's name may be followed by in "show
 * skills" (the skills just above and below it, or sorted up or down). `many`:
 * a group or a pattern ("l*"), which is no nickname, and has no neighbours.
 */
export function splitSkillArg(arg: string): { text: string; order: string; many: boolean } {
  const [, text, order = ''] = /^(.*?)\s*(<>|<|>)?$/.exec(arg.trim())!;
  const many = GAME_GROUP.test(text) || text.includes('*');
  return { text, order: many && order === '<>' ? '>' : order, many };
}

export interface SkillLookup {
  name: string | null;
  /** Several begin like that: these */
  several: string[];
}

/**
 * `owned`: the skills the character has counts for (languages, instruments,
 * anything the lists lack). `first`: a skill's abbreviation or a spell's,
 * where both have one ("s").
 */
export function lookUpSkill(
  text: string,
  owned: Iterable<string>,
  first: 'skill' | 'spell' = 'skill'
): SkillLookup {
  const want = plain(text);
  const found = (name: string): SkillLookup => ({ name, several: [] });
  const none: SkillLookup = { name: null, several: [] };
  if (!want) return none;

  const skill = getSkillByAbbr(want);
  const spell = getSpellByAbbr(want)?.name ?? null;
  const short = first === 'skill' ? (skill ?? spell) : (spell ?? skill);
  if (short) return found(short);

  const names = new Set([...Object.keys(SKILL_DATA), ...Object.keys(SPELL_DATA)]);
  // (An older count may name a spell with spaces: the list's spelling stays)
  const spelled = new Set([...names].map(joined));
  for (const name of owned) if (!spelled.has(joined(name))) names.add(name);
  for (const name of names) if (joined(name) === joined(want)) return found(name);

  // (The game lists whole groups by these: "show skills magic")
  if (want.length < MIN_START || (CATEGORY_ORDER as readonly string[]).includes(want)) return none;
  const starts = [...names].filter((n) => plain(n).startsWith(want));
  const words =
    starts.length > 0 ? starts : [...names].filter((n) => plain(n).includes(` ${want}`));
  if (words.length === 1) return found(words[0]);
  return { name: null, several: words.sort((a, b) => a.localeCompare(b)) };
}
