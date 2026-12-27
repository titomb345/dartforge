import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import type {
  AllocData,
  AllocProfile,
  AllocSlot,
  AllocView,
  AllocTab,
  LimbAllocation,
  MagicAllocation,
  MagicData,
  MagicProfile,
  MagicSlot,
} from '../types/alloc';
import {
  ALLOC_SLOTS,
  EMPTY_LIMB,
  EMPTY_MAGIC,
  MAGIC_POINTS,
  MAGIC_SLOTS,
  POINTS_PER_LIMB,
} from '../types/alloc';
import {
  applyAllocUpdates,
  applyMagicAllocUpdates,
  parseAllocCommand,
  parseMagicAllocCommand,
  updateSlot,
  buildAllocCommand,
  updateMagicSlot,
  buildMagicAllocCommand,
} from '../lib/allocPatterns';
import { setupInUse, type Rows } from '../lib/allocBoard';
import type { AllocParseResult, MagicParseResult } from '../lib/allocPatterns';
import {
  rowsBack,
  sameNumbers,
  useLastSet,
  withoutSet,
  type SavedWith,
  type SetChange,
} from './useLastSet';
import { useAllocDraft, type SlotChange } from './useAllocDraft';
import type { DataStore } from '../contexts/DataStoreContext';

function allocFileName(name: string): string {
  return `alloc-${name.toLowerCase()}.json`;
}

const EMPTY_DATA: AllocData = {
  profiles: [],
  currentProfileIndex: 0,
  detectedLimbs: [],
  liveAllocations: {},
};

const EMPTY_MAGIC_DATA: MagicData = {
  profiles: [],
  currentProfileIndex: 0,
  liveAllocation: { ...EMPTY_MAGIC },
};

/** Magic has one row where combat has limbs */
const MAGIC_ROW = 'magic';
/** A refusal later than this is not of that set */
const REFUSAL_MS = 5000;
/** Limbs set one by one are all out by then */
const SETTLE_MS = 400;

let nextId = 1;
function genId(): string {
  return `alloc-${Date.now()}-${nextId++}`;
}

/** The allocations in use, for the log of setups */
export interface HeldSetups {
  character: string;
  combat: { rows: Rows; name?: string };
  magic: { rows: Rows; name?: string };
}

export interface AllocState {
  // Connection
  activeCharacter: string | null;
  /** What is set, once the character's file is read */
  held: HeldSetups | null;

  // Combat
  data: AllocData;
  view: AllocView;
  setView: (view: AllocView) => void;
  currentProfile: AllocProfile | null;
  setCurrentProfileIndex: (idx: number) => void;
  createProfile: (name?: string) => void;
  createProfileFromLive: (name?: string) => void;
  updateProfileFromLive: (profileId: string, withDraft?: boolean) => void;
  deleteProfile: (id: string) => void;
  duplicateProfile: (id: string) => void;
  renameProfile: (id: string, name: string) => void;
  updateLimbSlot: (profileId: string, limb: string, slot: AllocSlot, value: number) => void;
  setLimbSlotDelta: (profileId: string, limb: string, slot: AllocSlot, delta: number) => void;
  setAllLimbsSlotDelta: (profileId: string, slot: AllocSlot, delta: number) => void;
  handleAllocParse: (result: AllocParseResult) => void;
  applyLimb: (profileId: string, limb: string) => void;
  applyAll: (profileId: string) => Promise<void>;
  /** Changes made in the panel and not sent yet, by limb */
  draft: Record<string, LimbAllocation>;
  /** The profile they were loaded from */
  draftFrom: string | null;
  editDraft: (limbs: string[], slot: AllocSlot, change: SlotChange) => void;
  undoDraft: () => void;
  /** Send the changes (of one limb), and save them to a profile too */
  sendDraft: (limb?: string, saveTo?: string) => void;
  /** A profile's numbers as changes not sent yet */
  loadProfileToLive: (profileId: string) => void;
  /** Something was set since the client started that `putBack` can undo */
  canPutBack: boolean;
  putBack: () => Promise<boolean>;
  setLimbAllocation: (limb: string, alloc: LimbAllocation) => Promise<string | null>;
  /** Reads a command that went out to the game */
  followCommand: (cmd: string) => void;
  /** Commands that waited were dropped */
  commandsDropped: (cmds: readonly string[]) => void;
  /** The game refused the set it answers now */
  setRefused: () => void;
  getData: () => AllocData;

  // Tab toggle
  allocTab: AllocTab;
  setAllocTab: (tab: AllocTab) => void;

  // Magic
  magicData: MagicData;
  magicView: AllocView;
  setMagicView: (view: AllocView) => void;
  /** The bars show the slots at zero too, for the mouse wheel */
  showZeros: boolean;
  setShowZeros: (on: boolean) => void;
  currentMagicProfile: MagicProfile | null;
  setCurrentMagicProfileIndex: (idx: number) => void;
  createMagicProfile: (name?: string) => void;
  createMagicProfileFromLive: (name?: string) => void;
  updateMagicProfileFromLive: (profileId: string) => void;
  deleteMagicProfile: (id: string) => void;
  duplicateMagicProfile: (id: string) => void;
  renameMagicProfile: (id: string, name: string) => void;
  updateMagicProfileSlot: (profileId: string, slot: MagicSlot, value: number) => void;
  setMagicProfileSlotDelta: (profileId: string, slot: MagicSlot, delta: number) => void;
  handleMagicParse: (result: MagicParseResult) => void;
  applyMagic: (profileId: string) => Promise<void>;
  /** Tells the player why something was not set */
  notSet: (e: unknown) => void;
  magicDraft: MagicAllocation | null;
  magicDraftFrom: string | null;
  editMagicDraft: (slot: MagicSlot, change: SlotChange) => void;
  undoMagicDraft: () => void;
  sendMagicDraft: (saveTo?: string) => void;
  loadMagicProfileToLive: (profileId: string) => void;
  canPutMagicBack: boolean;
  putMagicBack: () => Promise<void>;
}

/**
 * Sends a command. `queued`: it waits for an action to end, and `followCommand`
 * gets it when it goes out. `failed`: there is no connection
 */
export type AllocSend = (cmd: string) => Promise<'queued' | 'failed' | 'sent' | void>;

const limbOver = (a: LimbAllocation) =>
  ALLOC_SLOTS.reduce((sum, slot) => sum + a[slot], 0) - POINTS_PER_LIMB;
const magicOver = (a: MagicAllocation) =>
  MAGIC_SLOTS.reduce((sum, slot) => sum + a[slot], 0) - MAGIC_POINTS;

/** Throws when a row has more points than there are: the game would refuse it */
function mustFit(row: string, over: number) {
  if (over > 0) throw new Error(`${row} has ${over} points too many`);
}

/** "Profile 3": the first number no other has */
function freshName(word: string, taken: readonly { name: string }[]): string {
  let n = taken.length + 1;
  const has = (name: string) => taken.some((p) => p.name.toLowerCase() === name.toLowerCase());
  while (has(`${word} ${n}`)) n++;
  return `${word} ${n}`;
}

export function useAllocations(
  sendRef: React.RefObject<AllocSend | null>,
  dataStore: DataStore,
  activeCharacter: string | null,
  /** Tells the player what went wrong */
  complain: (text: string) => void = console.error
): AllocState {
  const [data, setData] = useState<AllocData>({ ...EMPTY_DATA });
  const [view, setView] = useState<AllocView>('live');
  const [allocTab, setAllocTab] = useState<AllocTab>('combat');
  const dataRef = useRef(data);
  dataRef.current = data;
  // Known right away, not only at the next render: a second command in the same
  // line must start from the first one's numbers
  const change = useCallback((to: (prev: AllocData) => AllocData) => {
    dataRef.current = to(dataRef.current);
    setData(dataRef.current);
  }, []);
  const complainRef = useRef(complain);
  complainRef.current = complain;
  /** False: it waits for an action to end. Throws when it cannot be sent.
   *  (Through `during` of a history, so that it is known what the command is part of) */
  const send = useCallback(
    async (cmd: string): Promise<boolean> => {
      const how = sendRef.current ? await sendRef.current(cmd) : 'failed';
      if (how === 'failed') throw new Error('not connected');
      return how !== 'queued';
    },
    [sendRef]
  );
  const loadedRef = useRef(false);
  const dataStoreRef = useRef(dataStore);
  dataStoreRef.current = dataStore;
  const activeCharRef = useRef(activeCharacter);
  activeCharRef.current = activeCharacter;

  // Magic state
  const [magicData, setMagicData] = useState<MagicData>({ ...EMPTY_MAGIC_DATA });
  const [magicView, setMagicView] = useState<AllocView>('live');
  const [showZeros, setShowZeros] = useState(false);
  const magicDataRef = useRef(magicData);
  magicDataRef.current = magicData;
  const changeMagic = useCallback((to: (prev: MagicData) => MagicData) => {
    magicDataRef.current = to(magicDataRef.current);
    setMagicData(magicDataRef.current);
  }, []);
  const magicLoadedRef = useRef(false);
  /** Whose numbers `data` and `magicData` are */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  // Changes made in the panel, until they are sent
  const limbDraft = useAllocDraft(data.liveAllocations, updateSlot, EMPTY_LIMB);
  const magicLiveRows = useMemo(
    () => ({ [MAGIC_ROW]: magicData.liveAllocation }),
    [magicData.liveAllocation]
  );
  const magicRowDraft = useAllocDraft(magicLiveRows, updateMagicSlot, EMPTY_MAGIC);
  // What was set last, to put it back
  const sets = useLastSet<LimbAllocation>(data.liveAllocations);
  const magicSets = useLastSet<MagicAllocation>(magicLiveRows);
  const { forget: forgetSets } = sets;
  const { forget: forgetMagicSets } = magicSets;
  const { undo: undoDraft } = limbDraft;
  const { undo: undoMagicDraft } = magicRowDraft;

  // Load alloc data when character changes
  useEffect(() => {
    setLoadedFor(null);
    if (!dataStore.ready || !activeCharacter) return;
    loadedRef.current = false;
    magicLoadedRef.current = false;
    undoDraft();
    undoMagicDraft();
    forgetSets();
    forgetMagicSets();
    const ds = dataStoreRef.current; // via the ref: a data-dir switch does not reload
    let gone = false;
    (async () => {
      try {
        const filename = allocFileName(activeCharacter);
        const profiles = await ds.get<AllocProfile[]>(filename, 'profiles');
        const currentProfileIndex = await ds.get<number>(filename, 'currentProfileIndex');
        const detectedLimbs = await ds.get<string[]>(filename, 'detectedLimbs');
        const liveAllocations = await ds.get<Record<string, LimbAllocation>>(
          filename,
          'liveAllocations'
        );
        // Load magic data
        const magicProfiles = await ds.get<MagicProfile[]>(filename, 'magicProfiles');
        const magicCurrentIndex = await ds.get<number>(filename, 'magicCurrentProfileIndex');
        const magicLive = await ds.get<MagicAllocation>(filename, 'magicLiveAllocation');
        // Where the panel was left (tab + view), so the client opens showing
        // the same profile that was selected last session.
        const savedTab = await ds.get<AllocTab>(filename, 'panelTab');
        const savedView = await ds.get<AllocView>(filename, 'panelView');
        const savedMagicView = await ds.get<AllocView>(filename, 'panelMagicView');
        const savedZeros = await ds.get<boolean>(filename, 'panelZeros');
        // Another character by now: these must not end up in that one's file
        if (gone) return;
        change(() => ({
          profiles: profiles ?? [],
          currentProfileIndex: currentProfileIndex ?? 0,
          detectedLimbs: detectedLimbs ?? [],
          liveAllocations: liveAllocations ?? {},
        }));
        changeMagic(() => ({
          profiles: magicProfiles ?? [],
          currentProfileIndex: magicCurrentIndex ?? 0,
          liveAllocation: magicLive ?? { ...EMPTY_MAGIC },
        }));
        if (savedTab === 'combat' || savedTab === 'magic') setAllocTab(savedTab);
        if (savedView === 'live' || savedView === 'profiles') setView(savedView);
        if (savedMagicView === 'live' || savedMagicView === 'profiles')
          setMagicView(savedMagicView);
        setShowZeros(savedZeros === true);
        setLoadedFor(activeCharacter);
      } catch (e) {
        if (gone) return;
        console.error('Failed to load alloc data:', e);
        change(() => ({ ...EMPTY_DATA }));
        changeMagic(() => ({ ...EMPTY_MAGIC_DATA }));
      }
      loadedRef.current = true;
      magicLoadedRef.current = true;
    })();
    return () => {
      gone = true;
    };
  }, [
    dataStore.ready,
    activeCharacter,
    undoDraft,
    undoMagicDraft,
    forgetSets,
    forgetMagicSets,
    change,
    changeMagic,
  ]);

  // Persist combat data
  useEffect(() => {
    if (!loadedRef.current) return;
    const charName = activeCharRef.current;
    if (!charName) return;
    const filename = allocFileName(charName);
    const ds = dataStoreRef.current;
    (async () => {
      try {
        await ds.set(filename, 'profiles', data.profiles);
        await ds.set(filename, 'currentProfileIndex', data.currentProfileIndex);
        await ds.set(filename, 'detectedLimbs', data.detectedLimbs);
        await ds.set(filename, 'liveAllocations', data.liveAllocations);
        await ds.save(filename);
      } catch (e) {
        console.error('Failed to save alloc data:', e);
      }
    })();
  }, [data]);

  // Persist panel position (tab + view) so reopening the client lands on
  // the same profile that was on screen when it closed
  useEffect(() => {
    if (!loadedRef.current) return;
    const charName = activeCharRef.current;
    if (!charName) return;
    const filename = allocFileName(charName);
    const ds = dataStoreRef.current;
    (async () => {
      try {
        // set() schedules the store's debounced whole-file write — no
        // explicit save() here, or every tab/view click would flush the
        // entire alloc file to disk immediately.
        await ds.set(filename, 'panelTab', allocTab);
        await ds.set(filename, 'panelView', view);
        await ds.set(filename, 'panelMagicView', magicView);
        await ds.set(filename, 'panelZeros', showZeros);
      } catch (e) {
        console.error('Failed to save alloc panel state:', e);
      }
    })();
  }, [allocTab, view, magicView, showZeros]);

  // Persist magic data
  useEffect(() => {
    if (!magicLoadedRef.current) return;
    const charName = activeCharRef.current;
    if (!charName) return;
    const filename = allocFileName(charName);
    const ds = dataStoreRef.current;
    (async () => {
      try {
        await ds.set(filename, 'magicProfiles', magicData.profiles);
        await ds.set(filename, 'magicCurrentProfileIndex', magicData.currentProfileIndex);
        await ds.set(filename, 'magicLiveAllocation', magicData.liveAllocation);
        await ds.save(filename);
      } catch (e) {
        console.error('Failed to save magic alloc data:', e);
      }
    })();
  }, [magicData]);

  const currentProfile = data.profiles[data.currentProfileIndex] ?? null;

  const setCurrentProfileIndex = useCallback(
    (idx: number) => {
      change((prev) => ({
        ...prev,
        currentProfileIndex: Math.max(0, Math.min(prev.profiles.length - 1, idx)),
      }));
    },
    [change]
  );

  const createProfile = useCallback(
    (name?: string) => {
      change((prev) => {
        const limbNames =
          prev.detectedLimbs.length > 0 ? prev.detectedLimbs : ['right hand', 'left hand'];
        const limbs: Record<string, LimbAllocation> = {};
        for (const limb of limbNames) {
          limbs[limb] = { ...EMPTY_LIMB };
        }
        const profile: AllocProfile = {
          id: genId(),
          name: name ?? freshName('Profile', prev.profiles),

          limbs,
          isActive: false,
        };
        const profiles = [...prev.profiles, profile];
        return { ...prev, profiles, currentProfileIndex: profiles.length - 1 };
      });
      setView('profiles');
    },
    [change]
  );

  /** The numbers the panel shows: the live ones, with the changes not sent */
  const shownLimbs = useCallback(
    (from: AllocData, draft: Record<string, LimbAllocation>): Record<string, LimbAllocation> =>
      Object.fromEntries(
        from.detectedLimbs.map((limb) => [
          limb,
          { ...(draft[limb] ?? from.liveAllocations[limb] ?? EMPTY_LIMB) },
        ])
      ),
    []
  );

  /** Create a new profile from the numbers the panel shows. */
  const createProfileFromLive = useCallback(
    (name?: string) => {
      const draft = limbDraft.get();
      change((prev) => {
        const profile: AllocProfile = {
          id: genId(),
          name: name ?? freshName('Profile', prev.profiles),
          limbs: shownLimbs(prev, draft),
          isActive: false,
        };
        const profiles = [...prev.profiles, profile];
        return { ...prev, profiles, currentProfileIndex: profiles.length - 1 };
      });
    },
    [limbDraft, shownLimbs, change]
  );

  /**
   * The profile in use: the one whose numbers the game holds, however they got
   * there (an alias), or else the one set last, whose numbers were changed since
   */
  const inUseNow = useCallback((): string | null => {
    const { profiles, detectedLimbs, liveAllocations } = dataRef.current;
    const setups = profiles.map((p) => ({ ...p, rows: p.limbs as unknown as Rows }));
    const live = liveAllocations as unknown as Rows;
    const inUse = setupInUse(ALLOC_SLOTS, detectedLimbs, live, setups);
    return (inUse ?? profiles.find((p) => p.isActive))?.id ?? null;
  }, []);

  /** This profile is the one in use (null: none) */
  const setInUse = useCallback(
    (id: string | null) =>
      change((prev) =>
        id !== null && !prev.profiles.some((p) => p.id === id) // deleted since
          ? prev
          : { ...prev, profiles: prev.profiles.map((p) => ({ ...p, isActive: p.id === id })) }
      ),
    [change]
  );

  const writeLimbs = useCallback(
    (id: string, limbs: Readonly<Record<string, LimbAllocation>>) =>
      change((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => (p.id === id ? { ...p, limbs: { ...limbs } } : p)),
      })),
    [change]
  );
  const limbsOf = useCallback(
    (id: string | undefined) => dataRef.current.profiles.find((p) => p.id === id)?.limbs,
    []
  );

  /** Overwrite a profile with the live allocations (`withDraft`: as shown). */
  const updateProfileFromLive = useCallback(
    (profileId: string, withDraft = false) => {
      const draft = withDraft ? limbDraft.get() : {};
      const before = limbsOf(profileId);
      if (!before) return;
      const after = { ...before, ...shownLimbs(dataRef.current, draft) };
      const last = sets.last();
      // What was just set goes into the profile it was changed from: part of that
      // change, so putting it back takes it out again
      if (last && Object.keys(draft).length === 0 && inUseNow() === profileId)
        sets.save(last, { id: profileId, before, after });
      writeLimbs(profileId, after);
    },
    [limbDraft, shownLimbs, limbsOf, writeLimbs, inUseNow, sets]
  );

  const deleteProfile = useCallback(
    (id: string) => {
      change((prev) => {
        const profiles = prev.profiles.filter((p) => p.id !== id);
        const idx = Math.min(prev.currentProfileIndex, Math.max(0, profiles.length - 1));
        return { ...prev, profiles, currentProfileIndex: idx };
      });
    },
    [change]
  );

  const duplicateProfile = useCallback(
    (id: string) => {
      change((prev) => {
        const source = prev.profiles.find((p) => p.id === id);
        if (!source) return prev;
        const copy: AllocProfile = {
          ...source,
          id: genId(),
          name: `${source.name} (copy)`,
          isActive: false,
          limbs: Object.fromEntries(Object.entries(source.limbs).map(([k, v]) => [k, { ...v }])),
        };
        const profiles = [...prev.profiles, copy];
        return { ...prev, profiles, currentProfileIndex: profiles.length - 1 };
      });
    },
    [change]
  );

  const renameProfile = useCallback(
    (id: string, name: string) => {
      change((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => (p.id === id ? { ...p, name } : p)),
      }));
    },
    [change]
  );

  const updateLimbSlot = useCallback(
    (profileId: string, limb: string, slot: AllocSlot, value: number) => {
      change((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => {
          if (p.id !== profileId) return p;
          const limbAlloc = p.limbs[limb] ?? { ...EMPTY_LIMB };
          return {
            ...p,
            limbs: { ...p.limbs, [limb]: updateSlot(limbAlloc, slot, value) },
          };
        }),
      }));
    },
    [change]
  );

  const setLimbSlotDelta = useCallback(
    (profileId: string, limb: string, slot: AllocSlot, delta: number) => {
      change((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => {
          if (p.id !== profileId) return p;
          const limbAlloc = p.limbs[limb] ?? { ...EMPTY_LIMB };
          return {
            ...p,
            limbs: { ...p.limbs, [limb]: updateSlot(limbAlloc, slot, limbAlloc[slot] + delta) },
          };
        }),
      }));
    },
    [change]
  );

  const setAllLimbsSlotDelta = useCallback(
    (profileId: string, slot: AllocSlot, delta: number) => {
      change((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => {
          if (p.id !== profileId) return p;
          const updatedLimbs = { ...p.limbs };
          for (const limb of Object.keys(updatedLimbs)) {
            const limbAlloc = updatedLimbs[limb];
            updatedLimbs[limb] = updateSlot(limbAlloc, slot, limbAlloc[slot] + delta);
          }
          return { ...p, limbs: updatedLimbs };
        }),
      }));
    },
    [change]
  );

  const handleAllocParse = useCallback(
    (result: AllocParseResult) => {
      const newLimbNames = result.limbs.map((l) => l.limb);

      // Build a map of the parsed allocations
      const parsed: Record<string, LimbAllocation> = {};
      for (const l of result.limbs) {
        parsed[l.limb] = { ...l.alloc };
      }

      change((prev) => {
        // When we get 2+ limbs (full "show all" response), use parsed order as canonical.
        // For single-limb updates, append to existing order if not already present.
        let mergedLimbs: string[];
        if (newLimbNames.length >= 2) {
          // Full alloc dump — use the MUD's canonical limb order
          mergedLimbs = newLimbNames;
        } else {
          // Single limb update — preserve existing order, append if new
          const existing = new Set(prev.detectedLimbs);
          mergedLimbs = [...prev.detectedLimbs];
          for (const name of newLimbNames) {
            if (!existing.has(name)) {
              mergedLimbs.push(name);
            }
          }
        }

        // Merge live allocations with parsed values
        const liveAllocations = { ...prev.liveAllocations };
        for (const [limb, alloc] of Object.entries(parsed)) {
          liveAllocations[limb] = alloc;
        }

        const updated: AllocData = { ...prev, detectedLimbs: mergedLimbs, liveAllocations };

        // Ensure all existing profiles have entries for any new limbs
        updated.profiles = prev.profiles.map((p) => {
          const limbs = { ...p.limbs };
          for (const name of mergedLimbs) {
            if (!limbs[name]) {
              limbs[name] = { ...EMPTY_LIMB };
            }
          }
          return { ...p, limbs };
        });

        return updated;
      });
    },
    [change]
  );

  /** The game now holds these numbers on a limb */
  const nowLive = useCallback(
    (limb: string, alloc: LimbAllocation) =>
      change((prev) => ({
        ...prev,
        liveAllocations: { ...prev.liveAllocations, [limb]: { ...alloc } },
      })),
    [change]
  );

  /** Send a limb of a profile. While it waits it shows as a change; true: it is out */
  const sendLimb = useCallback(
    async (
      limb: string,
      alloc: LimbAllocation,
      set: SetChange<LimbAllocation>,
      source: string | null
    ): Promise<boolean> => {
      const isOut = await sets.during(set, buildAllocCommand(limb, alloc), send);
      if (isOut) {
        nowLive(limb, alloc);
        limbDraft.setRow(limb, null);
      } else limbDraft.setRow(limb, { ...alloc }, source);
      return isOut;
    },
    [send, nowLive, limbDraft, sets]
  );

  const notSet = useCallback(
    (e: unknown) =>
      complainRef.current(
        `Allocations: nothing was set (${e instanceof Error ? e.message : String(e)})`
      ),
    []
  );

  const applyLimb = useCallback(
    (profileId: string, limb: string) => {
      const alloc = dataRef.current.profiles.find((p) => p.id === profileId)?.limbs[limb];
      if (!alloc || limbOver(alloc) > 0) return;
      const active = inUseNow();
      sendLimb(limb, alloc, sets.start(active), active).catch(notSet);
    },
    [sendLimb, notSet, sets, inUseNow]
  );

  /** Send every limb of a profile. Throws when that fails */
  const applyAll = useCallback(
    async (profileId: string) => {
      const profile = dataRef.current.profiles.find((p) => p.id === profileId);
      if (!profile) return;
      const { detectedLimbs } = dataRef.current;
      const limbs = detectedLimbs.length > 0 ? detectedLimbs : Object.keys(profile.limbs);
      for (const limb of limbs)
        if (profile.limbs[limb]) mustFit(limb, limbOver(profile.limbs[limb]));
      const set = sets.start(inUseNow(), profileId);
      let isOut = true;
      for (const limb of limbs) {
        const alloc = profile.limbs[limb];
        if (alloc && !(await sendLimb(limb, alloc, set, profileId))) isOut = false;
      }
      if (isOut) setInUse(profileId); // else once it goes out
    },
    [sendLimb, setInUse, sets, inUseNow]
  );

  /** Set again what was set before the last change, and saved with it. False: nothing to put back */
  const putBack = useCallback(async (): Promise<boolean> => {
    if (sets.isWaiting()) throw new Error('the last change is still waiting to go out');
    const last = sets.last();
    const rows = rowsBack(last, dataRef.current.liveAllocations);
    if (!last || rows.length === 0) return false;
    const set = sets.start(inUseNow(), last.active);
    let isOut = true;
    for (const [limb, alloc] of rows)
      if (!(await sendLimb(limb, alloc, set, last.active))) isOut = false;
    for (const saved of last.saved) {
      const now = limbsOf(saved.id);
      const back = now && withoutSet(now, saved);
      if (!now || !back) continue;
      sets.save(set, { id: saved.id, before: now, after: back });
      writeLimbs(saved.id, back);
    }
    if (isOut) setInUse(last.active);
    return true;
  }, [sets, sendLimb, inUseNow, limbsOf, writeLimbs, setInUse]);

  const sendDraft = useCallback(
    (only?: string, saveTo?: string) => {
      const draft = limbDraft.get();
      const { detectedLimbs } = dataRef.current;
      const limbs = detectedLimbs.filter((l) => draft[l] && (only === undefined || l === only));
      const active = inUseNow();
      // With the last of the changes set, the profile they were loaded from is
      // the one in use: the next change is one of its numbers
      const isLast = Object.keys(draft).every((l) => limbs.includes(l));
      const source = isLast ? limbDraft.getFrom() : null;
      const then = (only === undefined && saveTo ? saveTo : source) ?? active;
      const set = sets.start(active, then);
      (async () => {
        for (const limb of limbs) mustFit(limb, limbOver(draft[limb]));
        let isOut = true;
        for (const limb of limbs) {
          const alloc = draft[limb];
          if (!(await sets.during(set, buildAllocCommand(limb, alloc), send))) {
            isOut = false;
            continue;
          }
          nowLive(limb, alloc);
          limbDraft.sent(limb, alloc);
        }
        const before = saveTo && limbsOf(saveTo);
        if (before) {
          // Every limb, not only those sent: the others may differ in the profile.
          // One set alone is saved alone
          const after = {
            ...before,
            ...(only === undefined
              ? shownLimbs(dataRef.current, draft)
              : Object.fromEntries(limbs.map((l) => [l, draft[l]]))),
          };
          sets.save(set, { id: saveTo, before, after });
          writeLimbs(saveTo, after);
        }
        if (isOut) setInUse(then);
      })().catch(notSet);
    },
    [send, limbDraft, shownLimbs, nowLive, notSet, sets, inUseNow, limbsOf, writeLimbs, setInUse]
  );

  /**
   * Set one limb in the game and keep the panel in step with it: the live
   * view and the active profile (the one last applied) both take the new
   * numbers. Returns the name of the profile that was updated, or null when
   * no profile is active.
   */
  const setLimbAllocation = useCallback(
    async (limb: string, alloc: LimbAllocation): Promise<string | null> => {
      const before = dataRef.current.liveAllocations[limb];
      const id = inUseNow();
      const set = sets.outside(id);
      // (Taken as set while it still waits: the next /alloc counts on from it)
      await sets.during(set, buildAllocCommand(limb, alloc), send, before);
      sets.note(set, limb, before, alloc);
      const active = dataRef.current.profiles.find((p) => p.id === id) ?? null;
      if (active) {
        const after = { ...active.limbs, [limb]: { ...alloc } };
        sets.save(set, { id: active.id, before: active.limbs, after });
        writeLimbs(active.id, after);
        setInUse(active.id);
      }
      change((prev) => ({
        ...prev,
        detectedLimbs: prev.detectedLimbs.includes(limb)
          ? prev.detectedLimbs
          : [...prev.detectedLimbs, limb],
        liveAllocations: { ...prev.liveAllocations, [limb]: { ...alloc } },
      }));
      return active?.name ?? null;
    },
    [send, change, sets, inUseNow, writeLimbs, setInUse]
  );

  // The profile whose numbers the game holds is the active one, however they
  // got there (an alias): what is changed next is changed from it
  const inUse = useMemo(() => {
    const setups = data.profiles.map((p) => ({ ...p, rows: p.limbs as unknown as Rows }));
    const live = data.liveAllocations as unknown as Rows;
    return setupInUse(ALLOC_SLOTS, data.detectedLimbs, live, setups);
  }, [data]);
  const inUseId = inUse && !inUse.isActive ? inUse.id : null;
  useEffect(() => {
    if (inUseId === null) return;
    // (While limbs are set one by one another profile can fit for a moment)
    const timer = setTimeout(() => setInUse(inUseId), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [inUseId, setInUse]);

  /** The newest allocation data, including changes not rendered yet. */
  const getData = useCallback(() => dataRef.current, []);

  const loadProfileToLive = useCallback(
    (profileId: string) => {
      const profile = dataRef.current.profiles.find((p) => p.id === profileId);
      if (!profile) return;
      limbDraft.load(
        Object.fromEntries(
          dataRef.current.detectedLimbs.map((l) => [l, { ...(profile.limbs[l] ?? EMPTY_LIMB) }])
        ),
        profileId
      );
      // The game holds these already: what is changed next is changed from them
      if (Object.keys(limbDraft.get()).length === 0) setInUse(profileId);
      setView('live');
    },
    [limbDraft, setInUse]
  );

  /* ------------------------------------------------------------------ */
  /*  Magic allocation callbacks                                         */
  /* ------------------------------------------------------------------ */

  const magicInUseNow = useCallback((): string | null => {
    const { profiles, liveAllocation } = magicDataRef.current;
    const same = profiles.filter((p) => sameNumbers(p.alloc, liveAllocation));
    return (
      (same.find((p) => p.isActive) ?? same[0] ?? profiles.find((p) => p.isActive))?.id ?? null
    );
  }, []);
  const setMagicInUse = useCallback(
    (id: string | null) =>
      changeMagic((prev) =>
        id !== null && !prev.profiles.some((p) => p.id === id)
          ? prev
          : { ...prev, profiles: prev.profiles.map((p) => ({ ...p, isActive: p.id === id })) }
      ),
    [changeMagic]
  );
  const writeMagic = useCallback(
    (id: string, alloc: MagicAllocation) =>
      changeMagic((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => (p.id === id ? { ...p, alloc: { ...alloc } } : p)),
      })),
    [changeMagic]
  );
  const magicOf = useCallback((id: string | undefined) => {
    const profile = magicDataRef.current.profiles.find((p) => p.id === id);
    return profile && { [MAGIC_ROW]: profile.alloc };
  }, []);

  const currentMagicProfile = magicData.profiles[magicData.currentProfileIndex] ?? null;

  const setCurrentMagicProfileIndex = useCallback(
    (idx: number) => {
      changeMagic((prev) => ({
        ...prev,
        currentProfileIndex: Math.max(0, Math.min(prev.profiles.length - 1, idx)),
      }));
    },
    [changeMagic]
  );

  const createMagicProfile = useCallback(
    (name?: string) => {
      changeMagic((prev) => {
        const profile: MagicProfile = {
          id: genId(),
          name: name ?? freshName('Magic', prev.profiles),
          alloc: { ...EMPTY_MAGIC },
          isActive: false,
        };
        const profiles = [...prev.profiles, profile];
        return { ...prev, profiles, currentProfileIndex: profiles.length - 1 };
      });
      setMagicView('profiles');
    },
    [changeMagic]
  );

  const createMagicProfileFromLive = useCallback(
    (name?: string) => {
      const draft = magicRowDraft.get()[MAGIC_ROW];
      changeMagic((prev) => {
        const profile: MagicProfile = {
          id: genId(),
          name: name ?? freshName('Magic', prev.profiles),
          alloc: { ...(draft ?? prev.liveAllocation) },
          isActive: false,
        };
        const profiles = [...prev.profiles, profile];
        return { ...prev, profiles, currentProfileIndex: profiles.length - 1 };
      });
    },
    [magicRowDraft, changeMagic]
  );

  /** Overwrite a magic profile with the numbers the panel shows. */
  const updateMagicProfileFromLive = useCallback(
    (profileId: string) => {
      const draft = magicRowDraft.get()[MAGIC_ROW];
      const before = magicOf(profileId);
      if (!before) return;
      const alloc = { ...(draft ?? magicDataRef.current.liveAllocation) };
      const last = magicSets.last();
      if (last && !draft && magicInUseNow() === profileId)
        magicSets.save(last, { id: profileId, before, after: { [MAGIC_ROW]: alloc } });
      writeMagic(profileId, alloc);
    },
    [magicRowDraft, magicSets, magicOf, magicInUseNow, writeMagic]
  );

  const deleteMagicProfile = useCallback(
    (id: string) => {
      changeMagic((prev) => {
        const profiles = prev.profiles.filter((p) => p.id !== id);
        const idx = Math.min(prev.currentProfileIndex, Math.max(0, profiles.length - 1));
        return { ...prev, profiles, currentProfileIndex: idx };
      });
    },
    [changeMagic]
  );

  const duplicateMagicProfile = useCallback(
    (id: string) => {
      changeMagic((prev) => {
        const source = prev.profiles.find((p) => p.id === id);
        if (!source) return prev;
        const copy: MagicProfile = {
          ...source,
          id: genId(),
          name: `${source.name} (copy)`,
          isActive: false,
          alloc: { ...source.alloc },
        };
        const profiles = [...prev.profiles, copy];
        return { ...prev, profiles, currentProfileIndex: profiles.length - 1 };
      });
    },
    [changeMagic]
  );

  const renameMagicProfile = useCallback(
    (id: string, name: string) => {
      changeMagic((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => (p.id === id ? { ...p, name } : p)),
      }));
    },
    [changeMagic]
  );

  const updateMagicProfileSlot = useCallback(
    (profileId: string, slot: MagicSlot, value: number) => {
      changeMagic((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => {
          if (p.id !== profileId) return p;
          return { ...p, alloc: updateMagicSlot(p.alloc, slot, value) };
        }),
      }));
    },
    [changeMagic]
  );

  const setMagicProfileSlotDelta = useCallback(
    (profileId: string, slot: MagicSlot, delta: number) => {
      changeMagic((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => {
          if (p.id !== profileId) return p;
          return { ...p, alloc: updateMagicSlot(p.alloc, slot, p.alloc[slot] + delta) };
        }),
      }));
    },
    [changeMagic]
  );

  const magicInUse = useMemo(() => {
    const setups = magicData.profiles.map((p) => ({
      ...p,
      rows: { [MAGIC_ROW]: p.alloc } as unknown as Rows,
    }));
    const live = { [MAGIC_ROW]: magicData.liveAllocation } as unknown as Rows;
    return setupInUse(MAGIC_SLOTS, [MAGIC_ROW], live, setups);
  }, [magicData]);
  useEffect(() => {
    if (magicInUse && !magicInUse.isActive) setMagicInUse(magicInUse.id);
  }, [magicInUse, setMagicInUse]);

  const held = useMemo<HeldSetups | null>(() => {
    if (loadedFor === null || loadedFor !== activeCharacter) return null;
    const limbs = data.detectedLimbs.filter((l) => data.liveAllocations[l]);
    return {
      character: loadedFor,
      combat: {
        rows: Object.fromEntries(limbs.map((l) => [l, { ...data.liveAllocations[l] }])),
        name: inUse?.name,
      },
      magic: { rows: { magic: { ...magicData.liveAllocation } }, name: magicInUse?.name },
    };
  }, [loadedFor, activeCharacter, data, magicData.liveAllocation, inUse, magicInUse]);

  const handleMagicParse = useCallback(
    (result: MagicParseResult) => {
      changeMagic((prev) => ({
        ...prev,
        liveAllocation: { ...result.alloc },
      }));
    },
    [changeMagic]
  );

  /** The sets that went out just now, and what each limb held before */
  const outRef = useRef<
    {
      limb: string;
      before: LimbAllocation;
      after: LimbAllocation;
      set: SetChange<LimbAllocation>;
      at: number;
    }[]
  >([]);
  const setRefused = useCallback(() => {
    const since = Date.now() - REFUSAL_MS;
    outRef.current = outRef.current.filter((s) => s.at > since);
    // (The last first: while it refuses, it refuses all, and says nothing of
    // those it did before)
    const out = outRef.current.pop();
    if (!out) return;
    const { limb, before, after, set } = out;
    handleAllocParse({ limbs: [{ limb, alloc: before, null: 0 }] });
    const isFirst = sameNumbers(set.before[limb], before);
    if (sets.refused(set, limb, before) === 'all') {
      // Nothing of it was done: the profiles are as before it, too
      for (const saved of set.saved) {
        const now = limbsOf(saved.id);
        const back = now && withoutSet(now, saved);
        if (back) writeLimbs(saved.id, back);
      }
      setInUse(set.active);
      return;
    }
    set.saved = set.saved.map((saved): SavedWith<LimbAllocation> => {
      const now = limbsOf(saved.id);
      const to = isFirst ? saved.before[limb] : before;
      if (!now || !to || !sameNumbers(saved.after[limb], after) || !sameNumbers(now[limb], after))
        return saved;
      writeLimbs(saved.id, { ...now, [limb]: to });
      return { ...saved, after: { ...saved.after, [limb]: to } };
    });
  }, [handleAllocParse, sets, limbsOf, writeLimbs, setInUse]);

  /** The commands that set allocations, as they go out to the game, whoever sent them */
  const followCommand = useCallback(
    (cmd: string) => {
      const combat = parseAllocCommand(cmd);
      if (combat) {
        const { limb } = combat;
        const { detectedLimbs, liveAllocations } = dataRef.current;
        const out = sets.goesOut(cmd);
        // (The game refuses a limb the character does not have)
        if (detectedLimbs.length > 0 && !detectedLimbs.includes(limb)) return;
        const set = out.change ?? sets.outside(inUseNow());
        const base = out.before ?? liveAllocations[limb] ?? EMPTY_LIMB;
        const alloc = applyAllocUpdates(base, combat.updates, combat.reset);
        outRef.current = [
          ...outRef.current.slice(-20),
          { limb, before: base, after: alloc, set, at: Date.now() },
        ];
        sets.note(set, limb, liveAllocations[limb], alloc);
        handleAllocParse({ limbs: [{ limb, alloc, null: 0 }] });
        if (set.then !== undefined) setInUse(set.then);
      }
      const magic = parseMagicAllocCommand(cmd);
      if (magic) {
        const set = magicSets.goesOut(cmd).change ?? magicSets.outside(magicInUseNow());
        const base = magicDataRef.current.liveAllocation;
        const alloc = applyMagicAllocUpdates(base, magic.updates, magic.reset);
        magicSets.note(set, MAGIC_ROW, base, alloc);
        handleMagicParse({ alloc, arcane: 0 });
        if (set.then !== undefined) setMagicInUse(set.then);
      }
    },
    [
      handleAllocParse,
      handleMagicParse,
      sets,
      magicSets,
      inUseNow,
      magicInUseNow,
      setInUse,
      setMagicInUse,
    ]
  );
  const { dropped: dropSets } = sets;
  const { dropped: dropMagicSets } = magicSets;
  const commandsDropped = useCallback(
    (cmds: readonly string[]) => {
      dropSets(cmds);
      dropMagicSets(cmds);
    },
    [dropSets, dropMagicSets]
  );

  /** Send magic allocations. While they wait they show as a change */
  const sendMagic = useCallback(
    async (alloc: MagicAllocation, set: SetChange<MagicAllocation>, source: string | null) => {
      const isOut = await magicSets.during(set, buildMagicAllocCommand(alloc), send);
      if (isOut) {
        changeMagic((prev) => ({ ...prev, liveAllocation: { ...alloc } }));
        magicRowDraft.setRow(MAGIC_ROW, null);
        if (set.then !== undefined) setMagicInUse(set.then);
      } else magicRowDraft.setRow(MAGIC_ROW, { ...alloc }, source);
    },
    [send, magicSets, changeMagic, magicRowDraft, setMagicInUse]
  );

  const applyMagic = useCallback(
    async (profileId: string) => {
      const profile = magicDataRef.current.profiles.find((p) => p.id === profileId);
      if (!profile) return;
      mustFit(profile.name, magicOver(profile.alloc));
      await sendMagic(profile.alloc, magicSets.start(magicInUseNow(), profileId), profileId);
    },
    [sendMagic, magicSets, magicInUseNow]
  );

  const putMagicBack = useCallback(async () => {
    if (magicSets.isWaiting()) throw new Error('the last change is still waiting to go out');
    const last = magicSets.last();
    const rows = rowsBack(last, { [MAGIC_ROW]: magicDataRef.current.liveAllocation });
    if (!last || rows.length === 0) return;
    const set = magicSets.start(magicInUseNow(), last.active);
    await sendMagic(rows[0][1], set, last.active);
    for (const saved of last.saved) {
      const now = magicOf(saved.id);
      const back = now && withoutSet(now, saved);
      if (!now || !back) continue;
      magicSets.save(set, { id: saved.id, before: now, after: back });
      writeMagic(saved.id, back[MAGIC_ROW]);
    }
  }, [magicSets, sendMagic, magicInUseNow, magicOf, writeMagic]);

  const editMagicDraft = useCallback(
    (slot: MagicSlot, change: SlotChange) => magicRowDraft.edit([MAGIC_ROW], slot, change),
    [magicRowDraft]
  );

  const sendMagicDraft = useCallback(
    (saveTo?: string) => {
      const alloc = magicRowDraft.get()[MAGIC_ROW];
      if (!alloc) return;
      (async () => {
        mustFit('magic', magicOver(alloc));
        const active = magicInUseNow();
        const then = saveTo ?? magicRowDraft.getFrom() ?? active;
        const set = magicSets.start(active, then);
        if (await magicSets.during(set, buildMagicAllocCommand(alloc), send)) {
          changeMagic((prev) => ({ ...prev, liveAllocation: { ...alloc } }));
          magicRowDraft.sent(MAGIC_ROW, alloc);
          setMagicInUse(then);
        }
        const before = magicOf(saveTo);
        if (!saveTo || !before) return;
        magicSets.save(set, { id: saveTo, before, after: { [MAGIC_ROW]: alloc } });
        writeMagic(saveTo, alloc);
      })().catch(notSet);
    },
    [
      send,
      changeMagic,
      magicRowDraft,
      notSet,
      magicSets,
      magicInUseNow,
      setMagicInUse,
      magicOf,
      writeMagic,
    ]
  );

  const loadMagicProfileToLive = useCallback(
    (profileId: string) => {
      const profile = magicDataRef.current.profiles.find((p) => p.id === profileId);
      if (!profile) return;
      magicRowDraft.load({ [MAGIC_ROW]: { ...profile.alloc } }, profileId);
      if (!magicRowDraft.get()[MAGIC_ROW]) setMagicInUse(profileId);
      setMagicView('live');
    },
    [magicRowDraft, setMagicInUse]
  );

  return useMemo(
    () => ({
      // Connection
      activeCharacter,
      held,

      // Combat
      data,
      view,
      setView,
      currentProfile,
      setCurrentProfileIndex,
      createProfile,
      createProfileFromLive,
      updateProfileFromLive,
      deleteProfile,
      duplicateProfile,
      renameProfile,
      updateLimbSlot,
      setLimbSlotDelta,
      setAllLimbsSlotDelta,
      handleAllocParse,
      applyLimb,
      applyAll,
      draft: limbDraft.draft,
      draftFrom: limbDraft.from,
      editDraft: limbDraft.edit,
      undoDraft,
      sendDraft,
      loadProfileToLive,
      canPutBack: sets.canPutBack,
      putBack,
      setLimbAllocation,
      followCommand,
      commandsDropped,
      setRefused,
      notSet,
      getData,

      // Tab
      allocTab,
      setAllocTab,

      // Magic
      magicData,
      magicView,
      setMagicView,
      showZeros,
      setShowZeros,
      currentMagicProfile,
      setCurrentMagicProfileIndex,
      createMagicProfile,
      createMagicProfileFromLive,
      updateMagicProfileFromLive,
      deleteMagicProfile,
      duplicateMagicProfile,
      renameMagicProfile,
      updateMagicProfileSlot,
      setMagicProfileSlotDelta,
      handleMagicParse,
      applyMagic,
      magicDraft: magicRowDraft.draft[MAGIC_ROW] ?? null,
      magicDraftFrom: magicRowDraft.from,
      editMagicDraft,
      undoMagicDraft,
      sendMagicDraft,
      loadMagicProfileToLive,
      canPutMagicBack: magicSets.canPutBack,
      putMagicBack,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callbacks are stable (useCallback); only state/derived values trigger recomputation
    [
      activeCharacter,
      held,
      data,
      view,
      allocTab,
      currentProfile,
      magicData,
      magicView,
      showZeros,
      currentMagicProfile,
      limbDraft,
      magicRowDraft,
      sets,
      magicSets,
    ]
  );
}
