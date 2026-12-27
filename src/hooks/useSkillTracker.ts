import { useState, useCallback, useEffect, useRef } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { CharacterSkillFile, SkillMatchResult, SkillRecord } from '../types/skills';
import type { AnnounceMode } from '../types';
import { getTierForCount, getTierByName, getImprovesToNextTier } from '../lib/skillTiers';
import { applySkillList, correctionNotes, type ListedSkill } from '../lib/gmcpSkills';
import { matchSkillLine } from '../lib/skillPatterns';
import { smartWrite } from '../lib/terminalUtils';
import { migrateCharacterFile } from '../lib/settingsMigrations';
import type { OutputProcessor } from '../lib/outputProcessor';
import type { DataStore } from '../contexts/DataStoreContext';

const SETTINGS_FILE = 'settings.json';
const ACTIVE_CHAR_KEY = 'activeCharacter';
const INLINE_IMPROVES_KEY = 'showInlineImproves';
const SHOW_SKILL_TIMEOUT_MS = 15_000;
/** After an improvement the game names the rank itself (GMCP Char.Improve,
 *  within a second): ask with `show skills` only when it hasn't by then */
const RANK_WAIT_MS = 2000;
/** Of several improvements at once, each names the rank after itself: only
 *  the last one is held against the count, when they are all in */
const RANK_CHECK_MS = 500;

const EMPTY_SKILL_FILE: CharacterSkillFile = { skills: {}, pets: {} };

/** skills-<name>.json */
function skillFileName(name: string): string {
  return `skills-${name.toLowerCase()}.json`;
}

export function useSkillTracker(
  sendCommandRef: React.RefObject<((cmd: string) => Promise<void>) | null>,
  processorRef: React.RefObject<OutputProcessor | null>,
  terminalRef: React.RefObject<XTerm | null>,
  dataStore: DataStore,
  writeToTermRef: React.RefObject<(text: string) => void> | undefined
) {
  const echoLine = useCallback(
    (line: string) => {
      if (writeToTermRef?.current) writeToTermRef.current(line);
      else if (terminalRef.current) smartWrite(terminalRef.current, line);
    },
    [writeToTermRef, terminalRef]
  );

  const [activeCharacter, setActiveCharacterState] = useState<string | null>(null);
  const activeCharacterRef = useRef<string | null>(null);
  const [skillData, setSkillData] = useState<CharacterSkillFile>({ ...EMPTY_SKILL_FILE });
  /** What `skillData` is or is about to be: two improvements in one read
   *  must each see the count the other left */
  const skillDataRef = useRef<CharacterSkillFile>(skillData);
  const changeSkills = useCallback((change: (prev: CharacterSkillFile) => CharacterSkillFile) => {
    skillDataRef.current = change(skillDataRef.current);
    setSkillData(skillDataRef.current);
  }, []);
  const lastImproveRef = useRef<{
    who: 'self' | string;
    skill: string;
    /** What was counted before it, when anything was */
    before: SkillRecord | undefined;
  } | null>(null);
  /** What came in while a character's file was read */
  const heldRef = useRef<SkillMatchResult[]>([]);
  const handleMatchRef = useRef<(match: SkillMatchResult) => void>(() => {});

  /** Improved skills whose rank is still to come */
  const rankWaitsRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const waits = rankWaitsRef.current;
    return () => waits.forEach(clearTimeout);
  }, []);

  /** Bring counts in line with the game's ranks, and say which ones moved */
  const correctCounts = useCallback(
    (list: readonly ListedSkill[]) => {
      const { skills } = skillDataRef.current;
      const next = applySkillList(skills, list);
      if (next === skills) return;
      for (const note of correctionNotes(skills, next)) echoLine(`\x1b[33m${note}\x1b[0m\r\n`);
      changeSkills((prev) => ({ ...prev, skills: next }));
    },
    [changeSkills, echoLine]
  );
  const correctCountsRef = useRef(correctCounts);
  correctCountsRef.current = correctCounts;

  /** Ranks the game named, by skill, until they are checked */
  const namedRanksRef = useRef(new Map<string, string>());
  const rankCheckRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(rankCheckRef.current), []);
  const checkRank = useCallback((skill: string, rank: string) => {
    namedRanksRef.current.set(skill, rank);
    clearTimeout(rankCheckRef.current);
    rankCheckRef.current = setTimeout(() => {
      const list = [...namedRanksRef.current].map(([name, rank]) => ({ name, rank }));
      namedRanksRef.current.clear();
      // (A skill never counted stays out: only the login's list adds)
      correctCountsRef.current(list.filter((s) => skillDataRef.current.skills[s.name]));
    }, RANK_CHECK_MS);
  }, []);

  // Inline improve toggle
  const [showInlineImproves, setShowInlineImproves] = useState(false);
  const showInlineImprovesRef = useRef(false);

  // Announce mode refs (set by caller via setAnnounceRefs)
  const announceModeRef = useRef<AnnounceMode>('off');
  const announcePetModeRef = useRef<AnnounceMode>('off');

  // Keep a stable ref to dataStore for use in callbacks
  const dataStoreRef = useRef(dataStore);
  dataStoreRef.current = dataStore;

  // Track whether initial load is done (to avoid persisting defaults)
  const loadedRef = useRef(false);

  // Load last active character + inline preference from settings on mount
  useEffect(() => {
    if (!dataStore.ready) return;
    // Via the ref: re-running on a data-dir switch would make the character
    // last saved in the new dir the active one, mid-session
    const ds = dataStoreRef.current;
    (async () => {
      try {
        const saved = await ds.get<string>(SETTINGS_FILE, ACTIVE_CHAR_KEY);
        if (saved) {
          await loadCharacterSkills(saved);
        }
        const inlinePref = await ds.get<boolean>(SETTINGS_FILE, INLINE_IMPROVES_KEY);
        if (inlinePref != null) {
          showInlineImprovesRef.current = inlinePref;
          setShowInlineImproves(inlinePref);
        }
      } catch (e) {
        console.error('Failed to load settings:', e);
      }
      loadedRef.current = true;
    })();
  }, [dataStore.ready]);

  /** The file the skill data on screen came from: saves go back to it, so
   *  one character's counts are never written to another's file while a
   *  load is pending */
  const loadedFileRef = useRef<string | null>(null);
  /** Only the latest load lands (a character switch can start one mid-load) */
  const loadSeqRef = useRef(0);
  const loadingRef = useRef(false);
  /** The game's skill list, until its character's file is loaded */
  const gameListRef = useRef<{ character: string; list: ListedSkill[] } | null>(null);

  /** Bring the counts in line with the waiting list, if it is this character's */
  const applyGameListRef = useRef(() => {
    const waiting = gameListRef.current;
    if (!waiting || loadingRef.current) return;
    if (loadedFileRef.current !== skillFileName(waiting.character)) return;
    gameListRef.current = null;
    correctCountsRef.current(waiting.list);
  });

  /** The game listed `character`'s skills (null: whoever is playing) */
  const receiveSkillList = useCallback((character: string | null, list: ListedSkill[]) => {
    const name = character?.toLowerCase() ?? activeCharacterRef.current;
    if (!name || list.length === 0) return;
    gameListRef.current = { character: name, list };
    applyGameListRef.current();
  }, []);

  async function loadCharacterSkills(name: string) {
    const lower = name.toLowerCase();
    activeCharacterRef.current = lower;
    setActiveCharacterState(lower);
    const filename = skillFileName(lower);
    const seq = ++loadSeqRef.current;
    loadingRef.current = true;
    clearTimeout(rankCheckRef.current); // (they are the other character's)
    namedRanksRef.current.clear();
    try {
      const ds = dataStoreRef.current;
      // Migrate character file if needed (e.g., spell renames)
      await migrateCharacterFile(ds, filename);
      const skills = await ds.get<CharacterSkillFile['skills']>(filename, 'skills');
      const pets = await ds.get<CharacterSkillFile['pets']>(filename, 'pets');
      if (seq !== loadSeqRef.current) return;
      loadedFileRef.current = filename;
      skillDataRef.current = { skills: skills ?? {}, pets: pets ?? {} };
      setSkillData(skillDataRef.current);
    } catch (e) {
      console.error('Failed to load skill data for', lower, e);
      if (seq !== loadSeqRef.current) return;
      loadedFileRef.current = filename;
      skillDataRef.current = { ...EMPTY_SKILL_FILE };
      setSkillData(skillDataRef.current);
    }
    loadingRef.current = false;
    for (const match of heldRef.current.splice(0)) handleMatchRef.current(match);
    applyGameListRef.current();
  }

  async function saveSkillData(filename: string, data: CharacterSkillFile) {
    try {
      const ds = dataStoreRef.current;
      await ds.set(filename, 'skills', data.skills);
      await ds.set(filename, 'pets', data.pets);
      await ds.save(filename);
    } catch (e) {
      console.error('Failed to save skill data:', e);
    }
  }

  // Persist skill data whenever it changes (after initial load)
  useEffect(() => {
    if (!loadedRef.current) return;
    const filename = loadedFileRef.current;
    if (!filename) return;
    saveSkillData(filename, skillData);
  }, [skillData]);

  const setActiveCharacter = useCallback(async (name: string) => {
    const lower = name.toLowerCase();
    // Persist to settings
    try {
      const ds = dataStoreRef.current;
      await ds.set(SETTINGS_FILE, ACTIVE_CHAR_KEY, lower);
      await ds.save(SETTINGS_FILE);
    } catch (e) {
      console.error('Failed to save active character:', e);
    }
    await loadCharacterSkills(lower);
  }, []);

  /** The connection is gone: a login prompt must not get these questions */
  const dropRankChecks = useCallback(() => {
    rankWaitsRef.current.forEach(clearTimeout);
    rankWaitsRef.current.clear();
  }, []);

  const toggleInlineImproves = useCallback(async (value: boolean) => {
    showInlineImprovesRef.current = value;
    setShowInlineImproves(value);
    try {
      const ds = dataStoreRef.current;
      await ds.set(SETTINGS_FILE, INLINE_IMPROVES_KEY, value);
      await ds.save(SETTINGS_FILE);
    } catch (e) {
      console.error('Failed to save inline improve setting:', e);
    }
  }, []);

  /** Send an OOC announcement for a skill improvement. */
  const announceImprove = useCallback(
    (mode: AnnounceMode, skill: string, count: number, petName?: string) => {
      if (mode === 'off' || !sendCommandRef.current) return;
      const prefix = petName ? `${petName}'s ` : '';
      let msg: string;
      if (mode === 'brief') {
        msg = 'ooc +';
      } else if (mode === 'verbose') {
        msg = `ooc ${prefix}${skill}+ (${count})`;
      } else {
        msg = `ooc ${prefix}${skill}+`;
      }
      sendCommandRef.current(msg).catch(console.error);
    },
    [sendCommandRef]
  );

  const handleSkillMatch = useCallback(
    (match: SkillMatchResult) => {
      if (loadingRef.current) {
        heldRef.current.push(match);
        return;
      }
      const charName = activeCharacterRef.current;
      if (!charName && match.type !== 'mistake') return;

      if (match.type === 'self-improve') {
        // Read current count from ref for inline display
        const before = skillDataRef.current.skills[match.skill];
        const prevCount = before?.count ?? 0;
        const newCount = prevCount + 1;

        // Set ref outside updater
        lastImproveRef.current = { who: 'self', skill: match.skill, before };

        // Write inline outside updater (executes once)
        if (showInlineImprovesRef.current) {
          const tier = getTierForCount(newCount);
          const toNext = getImprovesToNextTier(newCount);
          const nextInfo = toNext > 0 ? ` | ${toNext} to next` : '';
          const line = `\x1b[36m[${match.skill} +1 \u2192 ${newCount} (${tier.abbr})${nextInfo}]\x1b[0m\r\n`;
          echoLine(line);
        }

        // Announce via OOC if enabled
        announceImprove(announceModeRef.current, match.skill, newCount);

        // Check the count against the rank, asking for it if it doesn't come
        const expectedSkill = match.skill;
        const waits = rankWaitsRef.current;
        clearTimeout(waits.get(expectedSkill));
        waits.set(
          expectedSkill,
          setTimeout(() => {
            waits.delete(expectedSkill);
            if (activeCharacterRef.current !== charName) return;
            sendCommandRef.current?.(`show skills ${expectedSkill}`).catch(console.error);
            processorRef.current?.registerTempMatcher((line: string) => {
              const result = matchSkillLine(line);
              if (result && result.type === 'shown-skill' && result.skill === expectedSkill) {
                return result;
              }
              return null;
            }, SHOW_SKILL_TIMEOUT_MS);
          }, RANK_WAIT_MS)
        );

        // Pure state update
        const now = new Date().toISOString();
        changeSkills((prev) => {
          const existing = prev.skills[match.skill];
          const pc = existing?.count ?? 0;
          const nc = pc + 1;
          const record: SkillRecord = { skill: match.skill, count: nc, lastImproveAt: now };
          return { ...prev, skills: { ...prev.skills, [match.skill]: record } };
        });
      } else if (match.type === 'pet-improve') {
        const petSkills = skillDataRef.current.pets[match.pet] ?? {};
        const before = petSkills[match.skill];
        const prevCount = before?.count ?? 0;
        const newCount = prevCount + 1;

        lastImproveRef.current = { who: match.pet, skill: match.skill, before };

        if (showInlineImprovesRef.current) {
          const tier = getTierForCount(newCount);
          const toNext = getImprovesToNextTier(newCount);
          const nextInfo = toNext > 0 ? ` | ${toNext} to next` : '';
          const line = `\x1b[35m[${match.pet}: ${match.skill} +1 \u2192 ${newCount} (${tier.abbr})${nextInfo}]\x1b[0m\r\n`;
          echoLine(line);
        }

        // Announce pet improve via OOC if enabled
        announceImprove(announcePetModeRef.current, match.skill, newCount, match.pet);

        const now = new Date().toISOString();
        changeSkills((prev) => {
          const ps = prev.pets[match.pet] ?? {};
          const existing = ps[match.skill];
          const pc = existing?.count ?? 0;
          const nc = pc + 1;
          const record: SkillRecord = { skill: match.skill, count: nc, lastImproveAt: now };
          return {
            ...prev,
            pets: { ...prev.pets, [match.pet]: { ...ps, [match.skill]: record } },
          };
        });
      } else if (match.type === 'mistake') {
        // Read and clear ref OUTSIDE updater (critical for StrictMode)
        const last = lastImproveRef.current;
        if (!last) return;
        lastImproveRef.current = null;

        const { who, skill, before } = last;
        const owned = (data: CharacterSkillFile) =>
          (who === 'self' ? data.skills : data.pets[who]) ?? {};
        const now = owned(skillDataRef.current)[skill];
        if (!now) return;
        // One less than now, which can have been corrected since. A skill
        // that was new with it goes again
        const count = Math.max(0, now.count - 1);

        // Write inline correction outside updater
        if (showInlineImprovesRef.current) {
          const label = who === 'self' ? skill : `${who}: ${skill}`;
          const line = `\x1b[33m[${label} -1 (mistake) \u2192 ${count} (${getTierForCount(count).abbr})]\x1b[0m\r\n`;
          echoLine(line);
        }

        changeSkills((prev) => {
          const { [skill]: _, ...rest } = owned(prev);
          const next =
            !before && count === 0
              ? rest
              : {
                  ...rest,
                  [skill]: {
                    ...now,
                    count,
                    lastImproveAt: before?.lastImproveAt ?? now.lastImproveAt,
                  },
                };
          if (who === 'self') return { ...prev, skills: next };
          const { [who]: _pet, ...pets } = prev.pets;
          return {
            ...prev,
            pets: Object.keys(next).length > 0 ? { ...pets, [who]: next } : pets,
          };
        });
      } else if (match.type === 'shown-skill') {
        if (getTierByName(match.level)) {
          clearTimeout(rankWaitsRef.current.get(match.skill));
          rankWaitsRef.current.delete(match.skill);
          checkRank(match.skill, match.level);
        }
      }
    },
    [sendCommandRef, processorRef, echoLine, announceImprove, changeSkills, checkRank]
  );
  handleMatchRef.current = handleSkillMatch;

  const addSkill = useCallback(
    (skill: string, count = 0) => {
      const lower = skill.toLowerCase();
      const clamped = Math.max(0, Math.round(count));
      changeSkills((prev) => {
        if (prev.skills[lower]) return prev;
        const record: SkillRecord = {
          skill: lower,
          count: clamped,
          lastImproveAt: '', // (not known)
        };
        return { ...prev, skills: { ...prev.skills, [lower]: record } };
      });
    },
    [changeSkills]
  );

  const updateSkillCount = useCallback(
    (skill: string, newCount: number, petName?: string) => {
      const clamped = Math.max(0, Math.round(newCount));
      changeSkills((prev) => {
        if (petName !== undefined) {
          const own = prev.pets[petName];
          if (!own?.[skill]) return prev;
          const record = { ...own[skill], count: clamped };
          return { ...prev, pets: { ...prev.pets, [petName]: { ...own, [skill]: record } } };
        }
        const existing = prev.skills[skill];
        if (!existing) return prev;
        return {
          ...prev,
          skills: { ...prev.skills, [skill]: { ...existing, count: clamped } },
        };
      });
    },
    [changeSkills]
  );

  const deleteSkill = useCallback(
    (skill: string, petName?: string) => {
      changeSkills((prev) => {
        if (petName) {
          const petSkills = prev.pets[petName];
          if (!petSkills?.[skill]) return prev;
          const { [skill]: _, ...rest } = petSkills;
          const newPets = { ...prev.pets };
          if (Object.keys(rest).length === 0) {
            delete newPets[petName];
          } else {
            newPets[petName] = rest;
          }
          return { ...prev, pets: newPets };
        }
        if (!prev.skills[skill]) return prev;
        const { [skill]: _, ...rest } = prev.skills;
        return { ...prev, skills: rest };
      });
    },
    [changeSkills]
  );

  return {
    activeCharacter,
    skillData,
    setActiveCharacter,
    dropRankChecks,
    handleSkillMatch,
    receiveSkillList,
    showInlineImproves,
    toggleInlineImproves,
    addSkill,
    updateSkillCount,
    deleteSkill,
    announceModeRef,
    announcePetModeRef,
  };
}
