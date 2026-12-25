/**
 * The game's GMCP Char.Skills.List message: every skill the character knows
 * and its rank, sent at login (https://dartmud.com/docs/gmcp; live since
 * Dec 24 2026).
 *
 *   { "skills": [ { "group": "fighter", "rank": "A Master",
 *                   "name": "dodge" }, ... ] }
 *
 * The skill tracker counts improvements, and a rank covers a range of
 * counts, so the list corrects a count only when it lies outside its skill's
 * rank, and adds the skills the tracker has never seen.
 */

import type { CharacterSkillFile, SkillRecord, SkillTier } from '../types/skills';
import { getTierByName, getTierForCount } from './skillTiers';

export interface ListedSkill {
  name: string;
  rank: string;
}

/** The character's name in a Char.Base message's data */
export function parseCharName(data: string): string | null {
  try {
    const name = (JSON.parse(data) as { name?: unknown } | null)?.name;
    return typeof name === 'string' && name ? name : null;
  } catch {
    return null;
  }
}

/** An own improvement in a Char.Improve message's data */
export interface GmcpImprove {
  skill: string;
  /** The rank after it, in the words of `show skills` (sent since Dec 24 2026) */
  rank: string | null;
}

/**
 * Read a Char.Improve message's data:
 *
 *   { "who": "Mazorn", "is_pet": 0, "skill": "parry", "rank": "Mythic",
 *     "group": "fighter" }
 *
 * The game sends one for every improvement, beside its "* You think your
 * ... *" line. A pet's has not been seen yet, so those are
 * left to the text.
 */
export function parseImprove(data: string, ownName: string | null): GmcpImprove | null {
  let raw: Record<string, unknown> | null;
  try {
    raw = JSON.parse(data) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  if (!raw || raw.is_pet || typeof raw.skill !== 'string' || !raw.skill) return null;
  if (ownName && typeof raw.who === 'string' && raw.who.toLowerCase() !== ownName.toLowerCase()) {
    return null;
  }
  return {
    skill: raw.skill.toLowerCase(),
    rank: typeof raw.rank === 'string' && raw.rank ? raw.rank : null,
  };
}

/** Read a Char.Skills.List message's data (the JSON as sent) */
export function parseSkillList(data: string): ListedSkill[] {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return [];
  }
  const skills = (raw as { skills?: unknown } | null)?.skills;
  if (!Array.isArray(skills)) return [];
  const out: ListedSkill[] = [];
  for (const s of skills as (Record<string, unknown> | null)[]) {
    if (s && typeof s.name === 'string' && s.name && typeof s.rank === 'string') {
      out.push({ name: s.name.toLowerCase(), rank: s.rank });
    }
  }
  return out;
}

/** The count nearest to `count` that the tier allows */
const countInTier = (count: number, tier: SkillTier) =>
  Math.min(Math.max(count, tier.min), tier.max);

/** The character's skills brought in line with the game's list (the same
 *  object when nothing differs) */
export function applySkillList(
  skills: CharacterSkillFile['skills'],
  list: readonly ListedSkill[]
): CharacterSkillFile['skills'] {
  const changed: Record<string, SkillRecord> = {};
  for (const { name, rank } of list) {
    const tier = getTierByName(rank);
    if (!tier) continue;
    const known = skills[name];
    if (!known) {
      // (When it improved is not known)
      if (tier.min > 0) changed[name] = { skill: name, count: tier.min, lastImproveAt: '' };
    } else if (getTierForCount(known.count) !== tier) {
      changed[name] = { ...known, count: countInTier(known.count, tier) };
    }
  }
  return Object.keys(changed).length > 0 ? { ...skills, ...changed } : skills;
}

/** Corrections named one by one; past that they are counted */
const MAX_NOTES = 4;

/** What to tell the player after applySkillList moved counts from `before` to
 *  `after` (skills it added are not news) */
export function correctionNotes(
  before: CharacterSkillFile['skills'],
  after: CharacterSkillFile['skills']
): string[] {
  const moved = Object.values(after).filter(
    ({ skill, count }) => before[skill] && before[skill].count !== count
  );
  const shown = moved.length > MAX_NOTES ? moved.slice(0, MAX_NOTES - 1) : moved;
  const notes = shown.map(
    ({ skill, count }) =>
      `[${skill}: the game says ${getTierForCount(count).name}, count corrected ${before[skill].count} → ${count}]`
  );
  if (moved.length > shown.length) {
    notes.push(`[${moved.length - shown.length} more counts corrected to the game's ranks]`);
  }
  return notes;
}
