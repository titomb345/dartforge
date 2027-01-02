/**
 * Aliases, triggers and timers: one slide-out for the three, with a tab each.
 * The list is all there is until one is opened; then its editor takes the
 * list's place. What is being edited is kept, a draft for each tab, whatever
 * else is looked at: only leaving the editor itself asks about it.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAliasContext } from '../contexts/AliasContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { useTimerContext } from '../contexts/TimerContext';
import { useTriggerContext } from '../contexts/TriggerContext';
import { useAutomationRuns } from '../hooks/useAutomationRuns';
import { AutomationAppContext, type AutomationApp } from '../hooks/useAutomationTools';
import { useLatestRef } from '../hooks/useLatestRef';
import { draftOf, isChanged, toSave, whyNot, type Draft } from '../lib/automationDraft';
import {
  groupKey,
  groupSwitch,
  newAlias,
  newTimer,
  newTrigger,
  switched,
  type AutoItem,
  type AutoKind,
  type ItemScope,
  type ItemStore,
} from '../lib/automationItems';
import { clashes, groupsOf, itemTitle, matchesSearch, type ItemGroup } from '../lib/automationList';
import { useCloseGuard } from '../lib/closeGuard';
import { cn } from '../lib/cn';
import { charDisplayName } from '../lib/panelUtils';
import {
  BuiltinGags,
  BuiltinPage,
  BuiltinTimers,
  foundGags,
  foundTimers,
  useBuiltinSwitch,
  type Builtin,
} from './AutomationBuiltins';
import { AutomationEditor } from './AutomationEditor';
import { AutomationGroups, stopKey, WentOff, type RowActions, type Stop } from './AutomationList';
import {
  Bar,
  chipClass,
  headIconClass,
  KIND_WORDS,
  KINDS,
  LINE,
  SmallSwitch,
  TONE,
} from './AutomationParts';
import {
  ArrowLeftIcon,
  CheckIcon,
  GearIcon,
  PlusIcon,
  PulseIcon,
  SearchIcon,
  XIcon,
} from './icons';
import { MenuButton, menuClass, MenuDeleteItem, menuItemClass, menuLineClass } from './MenuButton';
import { PopoverMenu } from './PopoverMenu';

/** A built-in group's place in the list of folded ones (no group of yours can be called this) */
const BUILTIN = '\0built in';
const ofWhom = ({ merged, character, global }: ItemStore<AutoItem>, whose: Whose): AutoItem[] =>
  whose === 'all' ? merged : Object.values(whose === 'character' ? character : global);
const NONE: ReadonlyMap<string, number> = new Map();
const MAKE = { alias: newAlias, trigger: newTrigger, timer: newTimer };

type Whose = 'all' | ItemScope;
type Page = { runs: true } | { builtin: Builtin } | null;
type Menu = { x: number; y: number } & (
  | { row: string }
  | { group: ItemGroup }
  | { move: string[] }
);

export function AutomationPanel({ reads, globalScript, playSound }: AutomationApp) {
  const app = useMemo(() => ({ reads, globalScript, playSound }), [reads, globalScript, playSound]);
  return (
    <AutomationAppContext.Provider value={app}>
      <Panel />
    </AutomationAppContext.Provider>
  );
}

function Panel() {
  const { activePanel, togglePanel, closePanel } = usePanelContext();
  const aliasStore = useAliasContext();
  const triggerStore = useTriggerContext();
  const timerStore = useTimerContext();
  const settings = useAppSettingsContext();
  const { commandSeparator, panelFontSize } = settings;
  const { activeCharacter } = useSkillTrackerContext();
  const character = charDisplayName(activeCharacter ?? '');

  // The tab is the panel that was opened; the last one while it slides away
  const open = KINDS.find((k) => KIND_WORDS[k].panel === activePanel);
  const lastRef = useRef<AutoKind>(open ?? 'alias');
  if (open) lastRef.current = open;
  const kind = lastRef.current;
  const isOpen = open !== undefined;
  const runs = useAutomationRuns(isOpen);

  const stores = useMemo(
    () =>
      ({ alias: aliasStore, trigger: triggerStore, timer: timerStore }) as unknown as Record<
        AutoKind,
        ItemStore<AutoItem>
      >,
    [aliasStore, triggerStore, timerStore]
  );
  const storesRef = useLatestRef(stores);
  const store = stores[kind];

  const [drafts, setDrafts] = useState<Partial<Record<AutoKind, Draft>>>({});
  const draftsRef = useLatestRef(drafts);
  const draft = drafts[kind];
  const [page, setPage] = useState<Page>(null);
  const [parts, setParts] = useState({ line: false, name: false });
  /** Asked about unsaved changes; `then`: what waits for the answer */
  const [ask, setAsk] = useState<{ kind: AutoKind; then: () => void } | null>(null);

  const [search, setSearch] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [wantedWhose, setWhose] = useState<Whose>('all');
  const whose = wantedWhose === 'character' && !activeCharacter ? 'all' : wantedWhose;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [cursors, setCursors] = useState<Partial<Record<AutoKind, string>>>({});
  const cursor = cursors[kind] ?? null;
  const [menu, setMenu] = useState<Menu | null>(null);
  /** Another tab has a group of the name just switched */
  const [offer, setOffer] = useState<{ key: string; on: boolean; kinds: AutoKind[] } | null>(null);

  /** What was deleted last, until something else is done */
  const [gone, setGone] = useState<{
    kind: AutoKind;
    items: { item: AutoItem; scope: ItemScope }[];
  } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const scrolls = useRef<Partial<Record<AutoKind, number>>>({});

  // What lies over the list does not go along to another tab, or into the next time
  useEffect(() => {
    if (!isOpen) setPage(null);
    setChosen(new Set());
    setOffer(null);
  }, [kind, isOpen]);
  const go = (to: AutoKind) => {
    if (to !== lastRef.current) togglePanel(KIND_WORDS[to].panel);
  };
  const setCursor = (at: string | null) => setCursors((c) => ({ ...c, [kind]: at ?? undefined }));

  // ── Editing ──────────────────────────────────────────────────────────

  /** `then`, once there is nothing unsaved left in the editor of `k` */
  const leave = (k: AutoKind, then: () => void) => {
    const now = draftsRef.current[k];
    if (now && isChanged(now)) setAsk({ kind: k, then });
    else then();
  };
  const show = (k: AutoKind, next: Draft | undefined) => {
    setDrafts((d) => ({ ...d, [k]: next }));
    setAsk(null);
    setPage(null);
    setOffer(null);
    setChosen(new Set());
  };
  // Closed with something unsaved it would look saved, and does nothing
  const unsaved = [kind, ...KINDS].find((k) => {
    const now = drafts[k];
    return now !== undefined && isChanged(now);
  });
  useCloseGuard(isOpen && unsaved !== undefined, (to, close) => {
    if (!unsaved || KINDS.some((k) => KIND_WORDS[k].panel === to)) return true;
    if (ask) {
      setAsk(null); // closed once more: it stays as it is, for the next time
      return true;
    }
    go(unsaved);
    setPage(null);
    setAsk({
      kind: unsaved,
      then: () => {
        show(unsaved, undefined);
        close();
      },
    });
    return false;
  });
  const scopeOf = (k: AutoKind, id: string): ItemScope =>
    id in storesRef.current[k].character ? 'character' : 'global';
  const find = (k: AutoKind, id: string) => storesRef.current[k].merged.find((i) => i.id === id);

  const edit = (k: AutoKind, id: string) => {
    const item = find(k, id);
    if (!item) return;
    go(k);
    setPage(null);
    if (draftsRef.current[k]?.item.id === id) return;
    leave(k, () => {
      setCursors((c) => ({ ...c, [k]: id }));
      show(k, draftOf(item, scopeOf(k, id), false, activeCharacter));
    });
  };
  const make = (k: AutoKind, change: Partial<AutoItem> = {}, scope?: ItemScope) => {
    go(k);
    setPage(null);
    // (A timer is mostly one character's; the rest is for everyone unless only theirs are shown)
    const own = whose === 'character' || (k === 'timer' && whose === 'all');
    const to = scope ?? (own && activeCharacter ? 'character' : 'global');
    leave(k, () => show(k, draftOf({ ...MAKE[k](), ...change } as AutoItem, to, true)));
  };
  const copy = (k: AutoKind, id: string) => {
    const item = find(k, id);
    if (!item) return;
    const name = item.name && `${item.name} (copy)`;
    const createdAt = new Date().toISOString();
    const change = { id: '', name, createdAt, enabled: true, offWithGroup: undefined };
    make(k, { ...item, ...change }, scopeOf(k, id));
  };
  const save = (k: AutoKind): boolean => {
    const now = draftsRef.current[k];
    if (!now || whyNot(k, now, activeCharacter)) return false;
    const item = toSave(k, now, now.isNew ? undefined : find(k, now.item.id));
    storesRef.current[k].put(item, now.scope);
    runs.mended(item.id);
    setCursors((c) => ({ ...c, [k]: item.id }));
    unfold(k, groupKey(item.group));
    show(k, undefined);
    return true;
  };
  const back = () => leave(kind, () => show(kind, undefined));
  // Another character's own, with nothing changed: there is nothing to keep it open for
  useEffect(() => {
    setGone(null);
    const left = KINDS.filter((k) => {
      const d = draftsRef.current[k];
      return d?.owner && d.owner !== activeCharacter && !isChanged(d);
    });
    if (left.length > 0)
      setDrafts((d) => ({ ...d, ...Object.fromEntries(left.map((k) => [k, undefined])) }));
  }, [activeCharacter, draftsRef]);

  // A line right-clicked on the game screen
  const { triggerPrefill, setTriggerPrefill } = triggerStore;
  const makeRef = useLatestRef(make);
  useEffect(() => {
    if (!triggerPrefill) return;
    setTriggerPrefill(null);
    makeRef.current('trigger', { pattern: triggerPrefill.pattern });
  }, [triggerPrefill, setTriggerPrefill, makeRef]);

  // ── The list ─────────────────────────────────────────────────────────

  const [foldedList, setFoldedList] = {
    alias: [settings.collapsedAliasGroups, settings.updateCollapsedAliasGroups] as const,
    trigger: [settings.collapsedTriggerGroups, settings.updateCollapsedTriggerGroups] as const,
    timer: [settings.collapsedTimerGroups, settings.updateCollapsedTimerGroups] as const,
  }[kind];
  const folded = useMemo(() => new Set(foldedList.map((g) => g.toLowerCase())), [foldedList]);
  const fold = (key: string) => {
    setOffer(null);
    setFoldedList(folded.has(key) ? [...folded].filter((g) => g !== key) : [...folded, key]);
  };
  const unfold = (k: AutoKind, key: string) => {
    if (k === kind && folded.has(key)) setFoldedList([...folded].filter((g) => g !== key));
  };

  const wanted = search?.trim() ?? '';
  const shownOf = useCallback(
    (k: AutoKind) => {
      const items = ofWhom(stores[k], whose);
      return wanted ? items.filter((i) => matchesSearch(i, wanted)) : items;
    },
    [stores, whose, wanted]
  );
  const shown = useMemo(() => shownOf(kind), [shownOf, kind]);
  const groups = useMemo(() => groupsOf(kind, shown), [kind, shown]);
  const allGroups = useMemo(() => groupsOf(kind, store.merged).map((g) => g.label), [kind, store]);
  const sameWords = useMemo(() => clashes(aliasStore.merged), [aliasStore.merged]);
  const { gaggedNpcs } = settings;
  const builtins = whose !== 'character';
  const hits = useMemo(() => {
    if (!wanted) return null;
    return {
      alias: shownOf('alias').length,
      trigger: shownOf('trigger').length + (builtins ? foundGags(wanted, gaggedNpcs).length : 0),
      timer: shownOf('timer').length + (builtins ? foundTimers(wanted) : 0),
    };
  }, [wanted, shownOf, gaggedNpcs, builtins]);

  /** Everything the arrow keys stop at, from the top */
  const stops = useMemo(
    () =>
      groups.flatMap((g): Stop[] => [
        // (A search opens all of them, so there is nothing to do on one)
        ...(wanted ? [] : [{ group: g.key }]),
        ...(wanted || !folded.has(g.key) ? g.items.map((i) => ({ id: i.id })) : []),
      ]),
    [groups, folded, wanted]
  );
  const picked = [...chosen].filter((id) => shown.some((i) => i.id === id));

  const listShown = !draft && !page;
  useLayoutEffect(() => {
    if (listShown && listRef.current) listRef.current.scrollTop = scrolls.current[kind] ?? 0;
  }, [listShown, kind]);
  // The one just edited, or walked to with the arrow keys, is in sight
  useEffect(() => {
    if (!listShown || !cursor || !isOpen) return;
    const rows = listRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [];
    [...rows].find((r) => r.dataset.row === cursor)?.scrollIntoView({ block: 'nearest' });
  }, [listShown, cursor, isOpen]);
  // Escape and the rest are heard here also when what had the focus is gone
  const place = `${kind} ${draft?.item.id} ${draft?.isNew} ${page && JSON.stringify(page)}`;
  useEffect(() => {
    if (isOpen && document.activeElement === document.body)
      rootRef.current?.focus({ preventScroll: true });
  }, [place, ask, isOpen]);
  // The keys belong to the list again once the editor is gone
  const hadPage = useRef(false);
  useEffect(() => {
    if (listShown && hadPage.current && isOpen) listRef.current?.focus({ preventScroll: true });
    hadPage.current = !listShown;
  }, [listShown, isOpen]);

  const toggle = (k: AutoKind, ids: string[], on?: boolean) =>
    storesRef.current[k].change(ids, (i) => switched(i, on ?? !i.enabled));

  const switchGroup = (group: ItemGroup, on: boolean) => {
    const members = (k: AutoKind) =>
      ofWhom(stores[k], whose).filter((i) => groupKey(i.group) === group.key);
    const mine = members(kind);
    store.change(
      mine.map((i) => i.id),
      groupSwitch(mine, on)
    );
    const others = KINDS.filter(
      (k) => k !== kind && members(k).some((i) => i.enabled !== on) && group.key !== 'general'
    );
    setOffer(others.length > 0 ? { key: group.key, on, kinds: others } : null);
  };
  const takeOffer = () => {
    if (!offer) return;
    for (const k of offer.kinds) {
      const members = ofWhom(stores[k], whose).filter((i) => groupKey(i.group) === offer.key);
      stores[k].change(
        members.map((i) => i.id),
        groupSwitch(members, offer.on)
      );
    }
    setOffer(null);
  };

  /** Deletes, and keeps them for "Undo" */
  const drop = (ids: string[]) => {
    const items = store.merged.filter((i) => ids.includes(i.id));
    if (items.length === 0) return;
    setGone({ kind, items: items.map((item) => ({ item, scope: scopeOf(kind, item.id) })) });
    store.remove(ids);
    // (An open draft of one of them would bring it back as if it were new)
    if (draftsRef.current[kind] && ids.includes(draftsRef.current[kind]!.item.id))
      setDrafts((d) => ({ ...d, [kind]: undefined }));
  };
  const undo = () => {
    if (!gone) return;
    for (const { item, scope } of gone.items) stores[gone.kind].put(item, scope);
    setCursors((c) => ({ ...c, [gone.kind]: gone.items[0].item.id }));
    setGone(null);
  };

  const choose = (id: string, range: boolean) => {
    const ids = stops.flatMap((s) => ('id' in s ? [s.id] : []));
    const from = cursor ? ids.indexOf(cursor) : -1;
    const to = ids.indexOf(id);
    if (range && from >= 0 && to >= 0) {
      const [a, b] = from < to ? [from, to] : [to, from];
      setChosen(new Set([...chosen, ...ids.slice(a, b + 1)]));
      return;
    }
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
    setCursor(id);
  };
  const actionsNow: RowActions = {
    open: (id) => (chosen.size > 0 ? choose(id, false) : edit(kind, id)),
    toggle: (id) => toggle(kind, [id]),
    choose,
    menu: (id, x, y) => setMenu({ row: id, x, y }),
  };
  const actionsRef = useLatestRef(actionsNow);
  // (The rows are memoized: these stay the same)
  const actions = useMemo<RowActions>(
    () => ({
      open: (id) => actionsRef.current.open(id),
      toggle: (id) => actionsRef.current.toggle(id),
      choose: (id, range) => actionsRef.current.choose(id, range),
      menu: (id, x, y) => actionsRef.current.menu(id, x, y),
    }),
    [actionsRef]
  );

  const openSearch = () => {
    setPage(null);
    setSearch((s) => s ?? '');
    requestAnimationFrame(() => searchRef.current?.select());
  };

  // ── Keys ─────────────────────────────────────────────────────────────

  const onKeyDown = (e: React.KeyboardEvent) => {
    const finding = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f';
    // (The game screen has a search on that key too)
    if (finding) e.stopPropagation();
    if (e.defaultPrevented || document.querySelector('[data-popover-menu]')) return;
    const at = e.target as HTMLElement;
    if (!rootRef.current?.contains(at)) return; // the large window
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName) || at.isContentEditable;
    const take = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === 'Escape') {
      if (ask) setAsk(null);
      else if (chosen.size > 0) setChosen(new Set());
      else if (page) setPage(null);
      else if (draft) back();
      else if (search !== null) {
        setSearch(null);
        listRef.current?.focus({ preventScroll: true });
      } else return; // closes the panel
      take();
      return;
    }
    if (!listShown) return;
    if (finding || (e.key === '/' && !typing)) {
      take();
      openSearch();
      return;
    }
    const inSearch = at === searchRef.current;
    if (gone?.kind === kind && !typing && (e.ctrlKey || e.metaKey) && e.key === 'z') {
      take();
      undo();
      return;
    }
    if ((typing && !inSearch) || e.ctrlKey || e.metaKey || e.altKey) return;
    const spot = stops.findIndex((s) => stopKey(s) === cursor);
    const stop = stops[spot];
    const far = inSearch ? undefined : stops.length;
    const steps = { ArrowDown: 1, ArrowUp: -1, PageDown: 12, PageUp: -12 };
    const step = { ...steps, End: far, Home: far && -far }[e.key];
    if (step !== undefined && stops.length > 0) {
      take();
      const next = Math.min(Math.max(spot + step, 0), stops.length - 1);
      setCursor(stopKey(stops[next]));
      return;
    }
    const first = stops.find((s) => 'id' in s);
    if (e.key === 'Delete' && !inSearch && (picked.length > 0 || (stop && 'id' in stop))) {
      // The same button as with the mouse: it asks first, and the key again deletes
      take();
      if (picked.length === 0 && stop && 'id' in stop) setChosen(new Set([stop.id]));
      requestAnimationFrame(() =>
        rootRef.current?.querySelector<HTMLElement>('[data-delete] button')?.click()
      );
      return;
    }
    if (e.key === 'Enter') {
      const which = stop ?? (inSearch ? first : undefined);
      if (!which || (at.tagName === 'BUTTON' && at !== listRef.current)) return;
      take();
      if ('id' in which) edit(kind, which.id);
      else fold(which.group);
      return;
    }
    if (inSearch || !stop || at.tagName === 'BUTTON') return;
    if (e.key === ' ') {
      take();
      if ('id' in stop) toggle(kind, [stop.id]);
      else {
        const group = groups.find((g) => g.key === stop.group);
        if (group) switchGroup(group, !group.items.some((i) => i.enabled));
      }
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && 'group' in stop) {
      take();
      if (folded.has(stop.group) === (e.key === 'ArrowRight')) fold(stop.group);
    }
  };

  // ── Shown ────────────────────────────────────────────────────────────

  const words = KIND_WORDS[kind];
  const live = draft && !draft.isNew ? store.merged.find((i) => i.id === draft.item.id) : undefined;
  const close = (
    <button type="button" onClick={closePanel} title="Close" className={headIconClass}>
      <XIcon size={12} />
    </button>
  );
  const pulse = (
    <button
      type="button"
      onClick={() => setPage({ runs: true })}
      title="Just went off: what ran, and a way to stop it"
      data-help-id={`${words.panel}-runs`}
      className={cn(headIconClass, runs.paused && 'text-[#f5b041]!')}
    >
      <PulseIcon size={12} />
    </button>
  );
  const tabs = (counts: Record<AutoKind, number> | null) => (
    <span role="tablist" className={cn('flex gap-0.5', !counts && '-ml-1.5')}>
      {KINDS.map((k) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={k === kind}
          onClick={() => {
            setPage(null);
            setChosen(new Set());
            setOffer(null);
            go(k);
          }}
          className={cn(
            'relative rounded text-[13px] leading-5 py-[3px] cursor-pointer transition-colors whitespace-nowrap',
            counts ? 'px-1.5' : 'px-2',
            k === kind
              ? 'bg-[#2f2b27] text-[#e8e2d8] font-semibold'
              : 'text-[#8a847a] hover:text-white'
          )}
          title={
            drafts[k] && isChanged(drafts[k]!) && k !== kind
              ? 'With changes not saved yet'
              : undefined
          }
        >
          {KIND_WORDS[k].many}
          {counts && (
            <span className={cn('text-[11px] ml-1 font-normal', TONE.dim)}>{counts[k]}</span>
          )}
          {drafts[k] && k !== kind && isChanged(drafts[k]!) && (
            <i className="absolute right-0.5 top-0.5 w-1.5 h-1.5 rounded-full bg-[#f5b041]" />
          )}
        </button>
      ))}
    </span>
  );

  let bar: React.ReactNode;
  if (page && 'runs' in page)
    bar = (
      <Bar>
        <BackButton onClick={() => setPage(null)} />
        <b className={cn('text-[13px] ml-1 flex-1', TONE.text)}>Just went off</b>
        <button
          type="button"
          onClick={() => (runs.paused ? runs.startAll() : runs.stopAll())}
          className={chipClass}
        >
          {runs.paused ? 'Start them again' : 'Stop all triggers and timers'}
        </button>
        {close}
      </Bar>
    );
  else if (page) bar = <BuiltinBar id={page.builtin} onBack={() => setPage(null)} close={close} />;
  else if (draft)
    bar = (
      <Bar>
        <BackButton onClick={back} />
        <span className={cn('text-[13px] ml-1 whitespace-nowrap', TONE.dim)}>
          {draft.isNew
            ? `New ${words.one}`
            : words.one.charAt(0).toUpperCase() + words.one.slice(1)}
        </span>
        <b className={cn('text-[13px] ml-1.5 truncate flex-1 min-w-0', TONE.text)}>
          {draft.isNew ? '' : itemTitle(kind, live ?? draft.item)}
        </b>
        <OnSwitch
          on={(live ?? draft.item).enabled}
          onChange={(on) => {
            if (live) toggle(kind, [live.id], on);
            else
              setDrafts((d) => ({
                ...d,
                [kind]: { ...draft, item: { ...draft.item, enabled: on } },
              }));
          }}
        />
        {pulse}
        {close}
      </Bar>
    );
  else if (picked.length > 0)
    bar = (
      <Bar>
        <b className={cn('text-[13px] flex-1 whitespace-nowrap', TONE.text)}>
          {picked.length} chosen
        </b>
        <span className="flex gap-1.5 mr-1">
          <button
            type="button"
            className={chipClass}
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              setMenu({ move: picked, x: box.left, y: box.bottom });
            }}
          >
            Move to…
          </button>
          <button type="button" className={chipClass} onClick={() => toggle(kind, picked, true)}>
            On
          </button>
          <button type="button" className={chipClass} onClick={() => toggle(kind, picked, false)}>
            Off
          </button>
          <span
            key={picked.length}
            data-delete=""
            className="rounded border border-[#ff7b72] overflow-hidden text-[11.5px] font-mono leading-[13px]"
          >
            <MenuDeleteItem
              label="Delete"
              again="Sure?"
              onDelete={() => {
                drop(picked);
                setChosen(new Set());
              }}
            />
          </span>
        </span>
        <button
          type="button"
          onClick={() => setChosen(new Set())}
          title="Choose none (Esc)"
          className={headIconClass}
        >
          <XIcon size={12} />
        </button>
      </Bar>
    );
  else if (search !== null)
    bar = (
      <Bar>
        <span className={cn('shrink-0', TONE.dim)}>
          <SearchIcon size={12} />
        </span>
        <input
          ref={searchRef}
          autoFocus
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setCursor(null);
          }}
          aria-label="Search"
          placeholder="Name, words, commands"
          spellCheck={false}
          className="flex-1 min-w-0 mx-1.5 bg-transparent font-mono text-[11.5px] text-[#e8e2d8] placeholder:text-[#8a847a] focus:outline-none"
        />
        {hits && tabs(hits)}
        <button
          type="button"
          onClick={() => setSearch(null)}
          title="End the search (Esc)"
          className={headIconClass}
        >
          <XIcon size={12} />
        </button>
      </Bar>
    );
  else
    bar = (
      <Bar>
        {tabs(null)}
        <span className="flex-1" />
        {pulse}
        <button
          type="button"
          onClick={openSearch}
          title="Search all three (/)"
          data-help-id={`${words.panel}-search`}
          className={headIconClass}
        >
          <SearchIcon size={12} />
        </button>
        <button
          type="button"
          onClick={() => make(kind)}
          title={`New ${words.one}`}
          className={headIconClass}
        >
          <PlusIcon size={12} />
        </button>
        <MenuButton icon={<GearIcon size={12} />} title="Options">
          {(done) => (
            <>
              {(
                [
                  ['all', activeCharacter ? `Everyone's and ${character}'s` : 'All of them'],
                  ['global', "Only everyone's"],
                  ...(activeCharacter ? [['character', `Only ${character}'s`]] : []),
                ] as [Whose, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => {
                    setWhose(value);
                    done();
                  }}
                  className={menuItemClass}
                >
                  <span className="w-3 shrink-0">{whose === value && <CheckIcon size={9} />}</span>
                  {label}
                </button>
              ))}
              <div className={menuLineClass} />
              <button
                onClick={() => {
                  setFoldedList([...new Set([...groups.map((g) => g.key), BUILTIN])]);
                  done();
                }}
                className={menuItemClass}
              >
                <span className="w-3 shrink-0" />
                Fold all groups
              </button>
              <button
                onClick={() => {
                  setFoldedList([]);
                  done();
                }}
                className={menuItemClass}
              >
                <span className="w-3 shrink-0" />
                Open all groups
              </button>
              {kind === 'alias' && (
                <>
                  <div className={menuLineClass} />
                  <button
                    onClick={() => aliasStore.setEnableSpeedwalk(!aliasStore.enableSpeedwalk)}
                    className={menuItemClass}
                    title="3n2e walks north three times, then east twice"
                  >
                    <span className="w-3 shrink-0">
                      {aliasStore.enableSpeedwalk && <CheckIcon size={9} />}
                    </span>
                    Speedwalk (3n2e)
                  </button>
                </>
              )}
            </>
          )}
        </MenuButton>
        {close}
      </Bar>
    );

  const nothing =
    shown.length > 0 ? null : wanted ? (
      hits![kind] === 0 && (
        <Empty>
          Nothing here has “{wanted}” in it.
          {KINDS.some((k) => hits![k] > 0) && ' The numbers above say which tab does.'}
        </Empty>
      )
    ) : whose === 'character' ? (
      <Empty>
        {character} has no {words.many.toLowerCase()} of their own. In the editor, under “
        {kind === 'timer' ? 'Group' : 'Name, group'}”, you can say that one is only for {character}.
      </Empty>
    ) : (
      <Empty>
        No {words.many.toLowerCase()} yet. {WHAT[kind]}
        <button type="button" onClick={() => make(kind)} className={cn(chipClass, 'mt-2 block')}>
          Make one
        </button>
      </Empty>
    );

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={cn(
        'w-[400px] h-full bg-bg-primary border-l font-sans flex flex-col overflow-hidden focus:outline-none',
        LINE
      )}
    >
      {bar}
      {runs.paused && !(page && 'runs' in page) && (
        <div
          className={cn(
            'flex items-center gap-2 px-3 py-1.5 border-b text-[12px] bg-[#f5b041]/10 shrink-0',
            LINE,
            TONE.warn
          )}
        >
          <span className="flex-1">All triggers and timers are stopped</span>
          <button type="button" onClick={() => runs.startAll()} className={chipClass}>
            Start them again
          </button>
        </div>
      )}
      {page && 'runs' in page ? (
        <div
          className="flex-1 min-h-0 overflow-y-auto pt-1.5"
          style={{ fontSize: panelFontSize + 0.5 }}
        >
          <WentOff
            find={(run) => stores[run.kind].merged.find((i) => i.id === run.id)}
            separator={commandSeparator}
            onOpen={edit}
            onToggle={(k, id) => toggle(k, [id])}
          />
        </div>
      ) : page ? (
        <BuiltinPage id={page.builtin} />
      ) : draft ? (
        <AutomationEditor
          key={`${kind} ${draft.item.id} ${draft.item.createdAt}`}
          kind={kind}
          draft={draft}
          onDraft={(next) => setDrafts((d) => ({ ...d, [kind]: next }))}
          groups={allGroups}
          open={parts}
          onOpen={setParts}
          onSave={() => {
            const then = ask?.kind === kind ? ask.then : null;
            if (save(kind)) then?.();
          }}
          onDelete={() => {
            show(kind, undefined);
            drop([draft.item.id]);
          }}
          onBack={back}
          onCopy={() => copy(kind, draft.item.id)}
          asking={ask?.kind === kind}
          onThrowAway={() => ask?.then()}
          onKeep={() => setAsk(null)}
        />
      ) : (
        <div
          ref={listRef}
          role="listbox"
          aria-label={words.many}
          aria-multiselectable
          tabIndex={0}
          onScroll={(e) => (scrolls.current[kind] = e.currentTarget.scrollTop)}
          className="flex-1 min-h-0 overflow-y-auto pt-[3px] pb-2 focus:outline-none"
          style={{ fontSize: panelFontSize + 0.5 }}
        >
          {nothing}
          <div className={cn(runs.paused && kind !== 'alias' && 'opacity-55')}>
            <AutomationGroups
              kind={kind}
              groups={groups}
              folded={folded}
              owned={store.character}
              character={character}
              sameWords={kind === 'alias' ? sameWords : NONE}
              separator={commandSeparator}
              search={wanted}
              chosen={chosen}
              cursor={cursor}
              active={isOpen}
              actions={actions}
              onFold={fold}
              onSwitchGroup={switchGroup}
              onGroupMenu={({ key, label }, x, y) => {
                // (All of it, not only what a search or "Only everyone's" shows)
                const items = store.merged.filter((i) => groupKey(i.group) === key);
                setMenu({ group: { key, label, items }, x, y });
              }}
              afterGroup={(key) =>
                offer?.key === key && (
                  <div className="flex items-center gap-2 pl-7 pr-2.5 py-1 font-sans text-[12px]">
                    <span className={cn('flex-1', TONE.mid)}>
                      {offer.kinds.map((k) => KIND_WORDS[k].many).join(' and ')}{' '}
                      {offer.kinds.length > 1 ? 'have' : 'has'} a group of this name too
                    </span>
                    <button type="button" onClick={takeOffer} className={chipClass}>
                      Turn {offer.on ? 'on' : 'off'} too
                    </button>
                    <button
                      type="button"
                      onClick={() => setOffer(null)}
                      title="No"
                      className={headIconClass}
                    >
                      <XIcon size={9} />
                    </button>
                  </div>
                )
              }
            />
          </div>
          {kind === 'trigger' && builtins && (
            <BuiltinGags
              search={wanted}
              folded={folded.has(BUILTIN)}
              onFold={() => fold(BUILTIN)}
              onOpen={(builtin) => setPage({ builtin })}
            />
          )}
          {kind === 'timer' && builtins && (
            <BuiltinTimers
              search={wanted}
              folded={folded.has(BUILTIN)}
              onFold={() => fold(BUILTIN)}
              onOpen={(builtin) => setPage({ builtin })}
            />
          )}
        </div>
      )}
      {gone && listShown && gone.kind === kind && (
        <div className={cn('flex items-center gap-2 px-3 py-1.5 border-t shrink-0', LINE)}>
          <span className={cn('flex-1 min-w-0 truncate text-[12px]', TONE.mid)}>
            Deleted{' '}
            {gone.items.length === 1
              ? `“${itemTitle(kind, gone.items[0].item)}”`
              : `${gone.items.length} ${words.many.toLowerCase()}`}
          </span>
          <button type="button" onClick={undo} className={chipClass}>
            Undo
          </button>
          <button
            type="button"
            onClick={() => setGone(null)}
            title="Fine as it is"
            className={headIconClass}
          >
            <XIcon size={9} />
          </button>
        </div>
      )}
      {menu && (
        <ItemMenu
          key={'row' in menu ? menu.row : 'group' in menu ? `g ${menu.group.key}` : 'move'}
          menu={menu}
          kind={kind}
          store={store}
          groups={allGroups}
          character={activeCharacter ? character : null}
          onClose={() => setMenu(null)}
          onEdit={(id) => edit(kind, id)}
          onCopy={(id) => copy(kind, id)}
          onNew={(group) => make(kind, { group })}
          onDelete={drop}
          onMoved={(key) => unfold(kind, key)}
          onChoose={(ids) => {
            unfold(kind, groupKey(find(kind, ids[0])?.group));
            setChosen(new Set(ids));
          }}
        />
      )}
    </div>
  );
}

const WHAT: Record<AutoKind, string> = {
  alias: 'An alias is a short word you type that sends something longer.',
  trigger: 'A trigger does something by itself when a line comes in from the game.',
  timer: 'A timer does something again and again.',
};

const Empty = ({ children }: { children: React.ReactNode }) => (
  <div className={cn('px-3 py-2.5 text-[12px] leading-[17px]', TONE.dim)}>{children}</div>
);

const BackButton = ({ onClick }: { onClick: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    title="Back to the list (Esc)"
    className={cn(headIconClass, '-ml-1.5')}
  >
    <ArrowLeftIcon size={12} />
  </button>
);

function OnSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <span className="flex items-center gap-1.5 mx-1.5">
      <span className={cn('text-[12px]', TONE.mid)}>{on ? 'On' : 'Off'}</span>
      <SmallSwitch
        checked={on}
        onChange={onChange}
        title={on ? 'Turn it off, at once' : 'Turn it on, at once'}
      />
    </span>
  );
}

function BuiltinBar({
  id,
  onBack,
  close,
}: {
  id: Builtin;
  onBack: () => void;
  close: React.ReactNode;
}) {
  const { name, on, set } = useBuiltinSwitch(id);
  return (
    <Bar>
      <BackButton onClick={onBack} />
      <span className={cn('text-[13px] ml-1', TONE.dim)}>Built in</span>
      <b className={cn('text-[13px] ml-1.5 truncate flex-1', TONE.text)}>{name}</b>
      {on !== null && <OnSwitch on={on} onChange={set} />}
      {close}
    </Bar>
  );
}

/** The menu of a row or a group, and the list of groups to move to */
function ItemMenu({
  menu,
  kind,
  store,
  groups,
  character,
  onClose,
  onEdit,
  onCopy,
  onNew,
  onDelete,
  onMoved,
  onChoose,
}: {
  menu: Menu;
  kind: AutoKind;
  store: ItemStore<AutoItem>;
  groups: string[];
  character: string | null;
  onClose: () => void;
  onEdit: (id: string) => void;
  onCopy: (id: string) => void;
  onNew: (group: string) => void;
  onDelete: (ids: string[]) => void;
  onMoved: (key: string) => void;
  onChoose: (ids: string[]) => void;
}) {
  const [moving, setMoving] = useState<string[] | null>('move' in menu ? menu.move : null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const act = (what: () => void) => () => {
    what();
    onClose();
  };
  const move = (ids: string[], group: string) => {
    const to = group.trim();
    if (!to) return;
    store.change(ids, (i) => ({ ...i, group: to, updatedAt: new Date().toISOString() }));
    onMoved(groupKey(to));
    onClose();
  };
  const give = (ids: string[], scope: ItemScope) => {
    for (const id of ids) {
      const item = store.merged.find((i) => i.id === id);
      if (item) store.put(item, scope);
    }
  };
  const typeName = (label: string, done: (name: string) => void) => (
    <input
      autoFocus
      onFocus={(e) => e.target.select()}
      value={name}
      onChange={(e) => setName(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') done(name);
      }}
      aria-label={label}
      placeholder={label}
      className="mx-2 my-1 w-[150px] h-6 px-1.5 rounded border border-[#4a443e] bg-[#141414] text-[11.5px] text-[#e8e2d8] placeholder:text-[#8a847a] focus:outline-none focus:border-[#8f887e]"
    />
  );

  const item = 'row' in menu ? store.merged.find((i) => i.id === menu.row) : undefined;
  const group = 'group' in menu ? menu.group : null;
  if (!item && !group && !moving) return null;
  const ids = group ? group.items.map((i) => i.id) : item ? [item.id] : [];
  const allOwn = ids.every((id) => id in store.character);
  const noneOwn = ids.every((id) => !(id in store.character));
  const whole = group ? 'all of it' : 'it';

  return (
    <PopoverMenu x={menu.x} y={menu.y} onClose={onClose} className={menuClass}>
      {moving ? (
        <>
          {groups.map((g) => (
            <button key={g} onClick={() => move(moving, g)} className={menuItemClass}>
              <span className="truncate">{g}</span>
            </button>
          ))}
          <div className={menuLineClass} />
          {typeName('New group', (to) => move(moving, to))}
        </>
      ) : (
        <>
          {item && (
            <>
              <button onClick={act(() => onEdit(item.id))} className={menuItemClass}>
                Edit
              </button>
              <button onClick={act(() => onCopy(item.id))} className={menuItemClass}>
                Make a copy
              </button>
              <button
                onClick={act(() => store.change([item.id], (i) => switched(i, !i.enabled)))}
                className={menuItemClass}
              >
                Turn {item.enabled ? 'off' : 'on'}
              </button>
              <button onClick={() => setMoving(ids)} className={menuItemClass}>
                Move to group…
              </button>
            </>
          )}
          {group && (
            <>
              <button onClick={act(() => onNew(group.label))} className={menuItemClass}>
                New {KIND_WORDS[kind].one} in it
              </button>
              <button
                onClick={act(() => store.change(ids, groupSwitch(group.items, true, true)))}
                className={menuItemClass}
              >
                Turn on every one of them
              </button>
              <button onClick={act(() => onChoose(ids))} className={menuItemClass}>
                Choose all of them
              </button>
              {renaming ? (
                <>
                  {typeName('New name', (to) => move(ids, to))}
                  {groupKey(name) !== group.key &&
                    groups.some((g) => groupKey(g) === groupKey(name)) && (
                      <div className={cn('px-2 pb-1 leading-[15px]', TONE.warn)}>
                        There is one already. They become one group
                      </div>
                    )}
                </>
              ) : (
                <button
                  onClick={() => {
                    setName(group.label);
                    setRenaming(true);
                  }}
                  className={menuItemClass}
                >
                  Rename…
                </button>
              )}
            </>
          )}
          {(character || !noneOwn) && <div className={menuLineClass} />}
          {character && !allOwn && (
            <button onClick={act(() => give(ids, 'character'))} className={menuItemClass}>
              Keep {whole} only for {character}
            </button>
          )}
          {!noneOwn && (
            <button onClick={act(() => give(ids, 'global'))} className={menuItemClass}>
              Use {whole} for all characters
            </button>
          )}
          {item && (
            <>
              <div className={menuLineClass} />
              <MenuDeleteItem label="Delete" onDelete={act(() => onDelete(ids))} />
            </>
          )}
        </>
      )}
    </PopoverMenu>
  );
}
