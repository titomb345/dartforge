import { useState, useCallback, useEffect, useRef } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { CharacterSkillFile, SkillMatchResult, SkillRecord } from '../types/skills';
import type { AnnounceMode, MudServer } from '../types';
import { getTierForCount, getTierByName, getImprovesToNextTier } from '../lib/skillTiers';
import { recordsName } from '../lib/mudServer';
import { matchSkillLine } from '../lib/skillPatterns';
import { smartWrite } from '../lib/terminalUtils';
import { migrateCharacterFile } from '../lib/settingsMigrations';
import type { OutputProcessor } from '../lib/outputProcessor';
import type { DataStore } from '../contexts/DataStoreContext';

const SETTINGS_FILE = 'settings.json';
const ACTIVE_CHAR_KEY = 'activeCharacter';
const INLINE_IMPROVES_KEY = 'showInlineImproves';
const SHOW_SKILL_TIMEOUT_MS = 15_000;

const EMPTY_SKILL_FILE: CharacterSkillFile = { skills: {}, pets: {} };

/** skills-<name>.json on live, skills-<name>.beta.json on beta */
function skillFileName(name: string, server: MudServer): string {
  return `skills-${recordsName(name.toLowerCase(), server)}.json`;
}

export function useSkillTracker(
  sendCommandRef: React.RefObject<((cmd: string) => Promise<void>) | null>,
  processorRef: React.RefObject<OutputProcessor | null>,
  terminalRef: React.RefObject<XTerm | null>,
  dataStore: DataStore,
  writeToTermRef: React.RefObject<(text: string) => void> | undefined,
  /** The server the session is on: beta counts are kept in their own file */
  server: MudServer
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
  const skillDataRef = useRef<CharacterSkillFile>(skillData);
  skillDataRef.current = skillData;
  const lastImproveRef = useRef<{ who: 'self' | string; skill: string; prevCount: number } | null>(
    null
  );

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

  // The server the session is on, read when a character's file is picked
  const serverRef = useRef(server);
  serverRef.current = server;
  /** The file the skill data on screen came from: saves go back to it, so
   *  counts read from the live file are never written to the beta one, or
   *  the other way round, while a reload for the other server is pending */
  const loadedFileRef = useRef<string | null>(null);
  /** Only the latest load lands (a server change can start one mid-load) */
  const loadSeqRef = useRef(0);

  async function loadCharacterSkills(name: string) {
    const lower = name.toLowerCase();
    activeCharacterRef.current = lower;
    setActiveCharacterState(lower);
    const server = serverRef.current;
    const filename = skillFileName(lower, server);
    const seq = ++loadSeqRef.current;
    try {
      const ds = dataStoreRef.current;
      // Migrate character file if needed (e.g., spell renames)
      await migrateCharacterFile(ds, filename);
      let skills = await ds.get<CharacterSkillFile['skills']>(filename, 'skills');
      let pets = await ds.get<CharacterSkillFile['pets']>(filename, 'pets');
      // First time on beta: start from the live counts, since the beta
      // character is a copy of the live one. Saving writes the copy to the
      // beta file; the live file is only read.
      if (server === 'beta' && skills == null) {
        const liveFile = skillFileName(lower, 'live');
        await migrateCharacterFile(ds, liveFile);
        skills = await ds.get<CharacterSkillFile['skills']>(liveFile, 'skills');
        pets = await ds.get<CharacterSkillFile['pets']>(liveFile, 'pets');
      }
      if (seq !== loadSeqRef.current) return;
      loadedFileRef.current = filename;
      setSkillData({ skills: skills ?? {}, pets: pets ?? {} });
    } catch (e) {
      console.error('Failed to load skill data for', lower, e);
      if (seq !== loadSeqRef.current) return;
      loadedFileRef.current = filename;
      setSkillData({ ...EMPTY_SKILL_FILE });
    }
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

  // Connecting to the other server swaps the active character's counts for
  // that server's file
  const prevServerRef = useRef(server);
  useEffect(() => {
    if (prevServerRef.current === server) return;
    prevServerRef.current = server;
    const name = activeCharacterRef.current;
    if (name) void loadCharacterSkills(name);
  }, [server]);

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
      const charName = activeCharacterRef.current;
      if (!charName && match.type !== 'mistake') return;

      if (match.type === 'self-improve') {
        // Read current count from ref for inline display
        const prevCount = skillDataRef.current.skills[match.skill]?.count ?? 0;
        const newCount = prevCount + 1;

        // Set ref outside updater
        lastImproveRef.current = { who: 'self', skill: match.skill, prevCount };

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

        // Send verification command outside updater
        if (sendCommandRef.current) {
          sendCommandRef.current(`show skills ${match.skill}`).catch(console.error);
        }
        if (processorRef.current) {
          const expectedSkill = match.skill;
          processorRef.current.registerTempMatcher((line: string) => {
            const result = matchSkillLine(line);
            if (result && result.type === 'shown-skill' && result.skill === expectedSkill) {
              return result;
            }
            return null;
          }, SHOW_SKILL_TIMEOUT_MS);
        }

        // Pure state update
        const now = new Date().toISOString();
        setSkillData((prev) => {
          const existing = prev.skills[match.skill];
          const pc = existing?.count ?? 0;
          const nc = pc + 1;
          const record: SkillRecord = { skill: match.skill, count: nc, lastImproveAt: now };
          return { ...prev, skills: { ...prev.skills, [match.skill]: record } };
        });
      } else if (match.type === 'pet-improve') {
        const petSkills = skillDataRef.current.pets[match.pet] ?? {};
        const prevCount = petSkills[match.skill]?.count ?? 0;
        const newCount = prevCount + 1;

        lastImproveRef.current = { who: match.pet, skill: match.skill, prevCount };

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
        setSkillData((prev) => {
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

        // Write inline correction outside updater
        if (showInlineImprovesRef.current) {
          const tier = getTierForCount(last.prevCount);
          const label = last.who === 'self' ? last.skill : `${last.who}: ${last.skill}`;
          const line = `\x1b[33m[${label} -1 (mistake) \u2192 ${last.prevCount} (${tier.abbr})]\x1b[0m\r\n`;
          echoLine(line);
        }

        // Pure state update using captured `last`
        setSkillData((prev) => {
          if (last.who === 'self') {
            const existing = prev.skills[last.skill];
            if (!existing) return prev;
            return {
              ...prev,
              skills: { ...prev.skills, [last.skill]: { ...existing, count: last.prevCount } },
            };
          } else {
            const petSkills = prev.pets[last.who];
            if (!petSkills?.[last.skill]) return prev;
            return {
              ...prev,
              pets: {
                ...prev.pets,
                [last.who]: {
                  ...petSkills,
                  [last.skill]: { ...petSkills[last.skill], count: last.prevCount },
                },
              },
            };
          }
        });
      } else if (match.type === 'shown-skill') {
        // Pure — no side effects needed
        setSkillData((prev) => {
          const existing = prev.skills[match.skill];
          if (!existing) return prev;

          const expectedTier = getTierForCount(existing.count);
          const reportedTier = getTierByName(match.level);
          if (!reportedTier) return prev;

          if (expectedTier.level !== reportedTier.level) {
            console.log(
              `Skill mismatch: ${match.skill} expected ${expectedTier.name} (${existing.count}) but MUD reports ${reportedTier.name}. Resetting to ${reportedTier.min}.`
            );
            return {
              ...prev,
              skills: { ...prev.skills, [match.skill]: { ...existing, count: reportedTier.min } },
            };
          }
          return prev;
        });
      }
    },
    [sendCommandRef, processorRef, echoLine, announceImprove]
  );

  const addSkill = useCallback((skill: string, count = 0) => {
    const lower = skill.toLowerCase();
    const clamped = Math.max(0, Math.round(count));
    setSkillData((prev) => {
      if (prev.skills[lower]) return prev;
      const record: SkillRecord = {
        skill: lower,
        count: clamped,
        lastImproveAt: new Date().toISOString(),
      };
      return { ...prev, skills: { ...prev.skills, [lower]: record } };
    });
  }, []);

  const updateSkillCount = useCallback((skill: string, newCount: number) => {
    const clamped = Math.max(0, Math.round(newCount));
    setSkillData((prev) => {
      const existing = prev.skills[skill];
      if (!existing) return prev;
      return {
        ...prev,
        skills: { ...prev.skills, [skill]: { ...existing, count: clamped } },
      };
    });
  }, []);

  const deleteSkill = useCallback((skill: string, petName?: string) => {
    setSkillData((prev) => {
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
  }, []);

  return {
    activeCharacter,
    skillData,
    setActiveCharacter,
    handleSkillMatch,
    showInlineImproves,
    toggleInlineImproves,
    addSkill,
    updateSkillCount,
    deleteSkill,
    announceModeRef,
    announcePetModeRef,
  };
}
