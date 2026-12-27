/**
 * Macros (with the number pad), variables and the shared script: one slide-out
 * for the three, with a tab each, in the look of the aliases' one. What is
 * being edited is kept whatever else is looked at; only leaving a macro asks.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAliasContext } from '../contexts/AliasContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { useTimerContext } from '../contexts/TimerContext';
import { useTriggerContext } from '../contexts/TriggerContext';
import { useVariableContext } from '../contexts/VariableContext';
import { AutomationAppContext, type AutomationApp } from '../hooks/useAutomationTools';
import { useLatestRef } from '../hooks/useLatestRef';
import { flatBody } from '../lib/automationList';
import { newId } from '../lib/automationItems';
import { cn } from '../lib/cn';
import { useCloseGuard } from '../lib/closeGuard';
import { APP_KEYS, macroTitle } from '../lib/macroKeys';
import { charDisplayName } from '../lib/panelUtils';
import { scriptMistake } from '../lib/scriptEngine';
import { variableNameError } from '../lib/variableEngine';
import { sourcesOf, whoUsesVariable } from '../lib/whoUses';
import type { QuickButton } from '../types';
import { formatHotkey, hotkeyParts, type Macro } from '../types/macro';
import type { Variable, VariableScope } from '../types/variable';
import { GroupHead, More, rowClass } from './AutomationList';
import {
  Bar,
  chipClass,
  Dot,
  Found,
  headIconClass,
  LINE,
  SmallSwitch,
  TONE,
} from './AutomationParts';
import {
  isMacroChanged,
  Keys,
  macroDraftOf,
  MacroEditor,
  whyNotMacro,
  type MacroDraft,
} from './MacroEditor';
import { MenuDeleteItem, menuClass, menuItemClass, menuLineClass } from './MenuButton';
import { NumberPad } from './NumberPad';
import { PopoverMenu } from './PopoverMenu';
import { SharedScript } from './SharedScript';
import { NewVariable, VariableHead, VariableRow, type VariableEdit } from './VariableList';
import { ArrowLeftIcon, PlusIcon, SearchIcon, XIcon } from './icons';

export const TOOLS_PANELS = ['macros', 'variables', 'scripts'] as const;
type Tab = (typeof TOOLS_PANELS)[number];
const NAMES: Record<Tab, string> = {
  macros: 'Macros',
  variables: 'Variables',
  scripts: 'Shared script',
};

type Gone = { macro: Macro; at: number } | { variable: Variable; scope: VariableScope };
type Menu = { id: string; x: number; y: number };

interface ToolsPanelProps extends AutomationApp {
  macros: Macro[];
  onMacros: (macros: Macro[]) => void;
  buttons: QuickButton[];
  onSaveScript: (text: string) => void;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function ToolsPanel(props: ToolsPanelProps) {
  const { reads, globalScript, playSound } = props;
  const app = useMemo(() => ({ reads, globalScript, playSound }), [reads, globalScript, playSound]);
  return (
    <AutomationAppContext.Provider value={app}>
      <Panel {...props} />
    </AutomationAppContext.Provider>
  );
}

function Panel({ macros, onMacros, buttons, globalScript, onSaveScript }: ToolsPanelProps) {
  const { activePanel, togglePanel, closePanel } = usePanelContext();
  const { panelFontSize, commandSeparator, numpadMappings } = useAppSettingsContext();
  const { activeCharacter } = useSkillTrackerContext();
  const character = activeCharacter ? charDisplayName(activeCharacter) : null;
  const vars = useVariableContext();

  // The tab is the panel that was opened; the last one while it slides away
  const open = TOOLS_PANELS.find((t) => t === activePanel);
  const lastRef = useRef<Tab>(open ?? 'macros');
  if (open) lastRef.current = open;
  const tab = lastRef.current;
  const isOpen = open !== undefined;
  const go = (to: Tab) => {
    if (to !== lastRef.current) togglePanel(to);
  };

  const [draft, setDraft] = useState<MacroDraft | null>(null);
  /** Asked about unsaved changes; what waits for the answer */
  const [ask, setAsk] = useState<(() => void) | null>(null);
  const [edit, setEdit] = useState<VariableEdit | null>(null);
  const editRef = useLatestRef(edit);
  const [script, setScript] = useState<string | null>(null);
  const [search, setSearch] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set(['keys']));
  const [menu, setMenu] = useState<Menu | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [gone, setGone] = useState<Gone | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCursor(null);
    setSure(null);
    // (A new one that was begun is there again on coming back)
    setEdit((e) => (e && e.id === null && (e.name.trim() || e.value.trim()) ? e : null));
  }, [tab, isOpen]);
  // (Those of another character are not in the list any more)
  useEffect(() => {
    setGone(null);
    setEdit(null);
  }, [activeCharacter]);

  // ── What is there ────────────────────────────────────────────────────

  const { merged: aliases } = useAliasContext();
  const { merged: triggers } = useTriggerContext();
  const { merged: timers } = useTimerContext();
  const sources = useMemo(
    () =>
      sourcesOf({
        aliases,
        triggers,
        timers,
        macros,
        buttons,
        numpad: numpadMappings,
        shared: globalScript,
      }),
    [aliases, triggers, timers, macros, buttons, numpadMappings, globalScript]
  );
  const { characterVariables, globalVariables } = vars;
  const usersOf = useMemo(
    () =>
      new Map(
        [...Object.values(characterVariables), ...Object.values(globalVariables)].map((v) => [
          v.name,
          whoUsesVariable(v.name, sources),
        ])
      ),
    [characterVariables, globalVariables, sources]
  );

  const wanted = search?.trim().toLowerCase() ?? '';
  const has = useCallback(
    (...texts: string[]) => texts.some((t) => t.toLowerCase().includes(wanted)),
    [wanted]
  );
  const shownMacros = useMemo(
    () => macros.filter((m) => has(m.name, formatHotkey(m.hotkey), m.body)),
    [macros, has]
  );
  const groups = useMemo(() => {
    const list = (map: Record<string, Variable>) =>
      Object.values(map)
        .filter((v) => has(v.name, v.value, ...(usersOf.get(v.name) ?? []).map((u) => u.name)))
        .sort((a, b) => a.name.localeCompare(b.name));
    return [
      { scope: 'character' as const, items: list(characterVariables) },
      { scope: 'global' as const, items: list(globalVariables) },
    ];
  }, [characterVariables, globalVariables, usersOf, has]);
  const hits = {
    macros: shownMacros.length,
    variables: groups[0].items.length + groups[1].items.length,
  };
  const ids =
    tab === 'macros'
      ? shownMacros.map((m) => m.id)
      : tab === 'variables'
        ? groups.flatMap((g) => (wanted || !folded.has(g.scope) ? g.items.map((v) => v.id) : []))
        : [];
  const fold = (key: string) =>
    setFolded((f) => new Set(f.has(key) ? [...f].filter((k) => k !== key) : [...f, key]));

  // ── Macros ───────────────────────────────────────────────────────────

  const leave = (then: () => void) => {
    if (draft && isMacroChanged(draft)) setAsk(() => then);
    else then();
  };
  const show = (next: MacroDraft | null) => {
    setAsk(null);
    setDraft(next);
  };
  // Closed with an unsaved macro it would look saved, and its keys do nothing
  useCloseGuard(isOpen && draft !== null && isMacroChanged(draft), (to, close) => {
    if (TOOLS_PANELS.some((t) => t === to)) return true;
    if (ask) {
      setAsk(null); // closed once more: it stays as it is, for the next time
      return true;
    }
    go('macros');
    setAsk(() => () => {
      show(null);
      close();
    });
    return false;
  });
  const editMacro = (id: string) => {
    const macro = macros.find((m) => m.id === id);
    if (macro) show(macroDraftOf(macro));
    setCursor(id);
  };
  const newMacro = (from?: MacroDraft['macro']) =>
    show(
      macroDraftOf(
        {
          name: '',
          body: '',
          bodyMode: 'commands',
          ...from,
          id: newId(),
          hotkey: null,
          enabled: true,
        },
        true
      )
    );
  const saveMacro = () => {
    if (!draft || whyNotMacro(draft, macros)) return;
    const then = ask;
    const at = macros.findIndex((m) => m.id === draft.macro.id);
    const now = at >= 0 ? macros[at].enabled : draft.macro.enabled;
    const saved = { ...draft.macro, name: draft.macro.name.trim(), enabled: now } as Macro;
    onMacros(at >= 0 ? macros.map((m, n) => (n === at ? saved : m)) : [...macros, saved]);
    setCursor(saved.id);
    show(null);
    then?.();
  };
  const switchMacro = (id: string, on?: boolean) =>
    onMacros(macros.map((m) => (m.id === id ? { ...m, enabled: on ?? !m.enabled } : m)));

  // ── Variables ────────────────────────────────────────────────────────

  const listOf = (scope: VariableScope) =>
    Object.values(scope === 'character' ? characterVariables : globalVariables);
  const problem = ({ id, name, scope }: VariableEdit): string | null => {
    const bad = variableNameError(name);
    if (bad) return bad;
    if (scope === 'character' && !activeCharacter) return 'Log in first: it is for one character';
    const twin = listOf(scope).some((v) => v.id !== id && same(v.name, name.trim()));
    return twin ? `There is a $${name.trim()} already` : null;
  };
  const saveVariable = () => {
    const now = editRef.current;
    if (!now) return;
    if (problem(now)) {
      // (Left with a name that cannot be: it keeps the one it had)
      if (now.id) setEdit(null);
      return;
    }
    const change = { name: now.name.trim(), value: now.value.trim() };
    if (now.id) {
      const was = listOf(now.scope).find((v) => v.id === now.id);
      if (was && now.name === now.was?.name) change.name = was.name;
      if (was && now.value === now.was?.value) change.value = was.value;
      if (was && (was.name !== change.name || was.value !== change.value))
        vars.updateVariable(now.id, change, now.scope);
      setCursor(now.id);
    } else setCursor(vars.createVariable(change, now.scope));
    editRef.current = null;
    setEdit(null);
  };
  const moveVariable = (v: Variable, from: VariableScope) => {
    const to = from === 'character' ? 'global' : 'character';
    vars.deleteVariable(v.id, from);
    vars.createVariable(v, to, v.enabled);
  };
  const scopeOf = (id: string): VariableScope =>
    id in characterVariables ? 'character' : 'global';
  const variable = (id: string) => characterVariables[id] ?? globalVariables[id];

  // ── Both ─────────────────────────────────────────────────────────────

  const add = () => {
    setSure(null);
    if (tab === 'macros') return leave(() => newMacro());
    const scope = activeCharacter ? 'character' : 'global';
    setEdit({ id: null, name: '', value: '', scope, part: 'name' });
  };
  const drop = (id: string) => {
    const at = macros.findIndex((m) => m.id === id);
    if (at >= 0) {
      setGone({ macro: macros[at], at });
      onMacros(macros.filter((m) => m.id !== id));
      if (draft?.macro.id === id) show(null);
    } else if (variable(id)) {
      setGone({ variable: variable(id), scope: scopeOf(id) });
      vars.deleteVariable(id, scopeOf(id));
    }
    setSure(null);
    setCursor(ids[ids.indexOf(id) + 1] ?? ids[ids.indexOf(id) - 1] ?? null);
  };
  const undo = () => {
    if (!gone) return;
    if ('macro' in gone) {
      onMacros([...macros.slice(0, gone.at), gone.macro, ...macros.slice(gone.at)]);
      setCursor(gone.macro.id);
    } else setCursor(vars.createVariable(gone.variable, gone.scope, gone.variable.enabled));
    setGone(null);
  };
  const goneHere = gone && 'macro' in gone === (tab === 'macros') && tab !== 'scripts';
  const editVariable = (v: Variable, scope: VariableScope, part: VariableEdit['part']) => {
    const { id, name, value } = v;
    setEdit({ id, name, value, scope, part, was: { name, value } });
  };
  const openRow = (id: string) => {
    if (tab === 'macros') return editMacro(id);
    const v = variable(id);
    if (v) editVariable(v, scopeOf(id), 'value');
  };
  const switchRow = (id: string) =>
    tab === 'macros' ? switchMacro(id) : vars.toggleVariable(id, scopeOf(id));
  const nameOf = (id: string) => {
    const macro = macros.find((m) => m.id === id);
    return macro ? `“${macroTitle(macro)}”` : `$${variable(id)?.name ?? ''}`;
  };

  const editing = tab === 'macros' && draft !== null;
  const listShown = tab !== 'scripts' && !editing;
  useEffect(() => {
    if (isOpen && listShown && !edit && document.activeElement?.tagName !== 'INPUT')
      listRef.current?.focus({ preventScroll: true });
  }, [isOpen, listShown, tab, edit]);
  useEffect(() => {
    if (!cursor) return;
    const rows = listRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [];
    [...rows].find((r) => r.dataset.row === cursor)?.scrollIntoView({ block: 'nearest' });
  }, [cursor, listShown]);

  const openSearch = () => {
    if (tab === 'scripts') return;
    setSearch((s) => s ?? '');
    requestAnimationFrame(() => searchRef.current?.select());
  };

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
      else if (sure) setSure(null);
      else if (editing) leave(() => show(null));
      else if (edit) setEdit(null);
      else if (search !== null && listShown) setSearch(null);
      else return; // closes the panel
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
    if (goneHere && !typing && (e.ctrlKey || e.metaKey) && e.key === 'z') {
      take();
      undo();
      return;
    }
    if ((typing && !inSearch) || e.ctrlKey || e.metaKey || e.altKey) return;
    const spot = cursor ? ids.indexOf(cursor) : -1;
    const far = inSearch ? undefined : ids.length;
    const steps = { ArrowDown: 1, ArrowUp: -1, PageDown: 12, PageUp: -12 };
    const step = { ...steps, End: far, Home: far && -far }[e.key];
    if (step !== undefined && ids.length > 0) {
      take();
      setCursor(ids[Math.min(Math.max(spot + step, 0), ids.length - 1)]);
      return;
    }
    if (at.tagName === 'BUTTON') return;
    const row = cursor && spot >= 0 ? cursor : inSearch ? ids[0] : undefined;
    if (!row) return;
    if (e.key === 'Enter') {
      take();
      openRow(row);
    } else if (e.key === ' ' && !inSearch) {
      take();
      switchRow(row);
    } else if (e.key === 'Delete' && !inSearch) {
      take();
      setSure(row);
    }
  };

  // ── Shown ────────────────────────────────────────────────────────────

  const icon = (title: string, what: React.ReactNode, act: () => void, more?: object) => (
    <button type="button" onClick={act} title={title} className={headIconClass} {...more}>
      {what}
    </button>
  );
  const close = icon('Close', <XIcon size={12} />, closePanel);
  const dirty: Record<Tab, boolean> = {
    macros: draft !== null && isMacroChanged(draft),
    variables: false,
    scripts: script !== null,
  };
  const tabs = (
    <span role="tablist" className={cn('flex gap-0.5', search === null && '-ml-1.5')}>
      {TOOLS_PANELS.map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          aria-selected={t === tab}
          onClick={() => go(t)}
          title={dirty[t] && t !== tab ? 'With changes not saved yet' : undefined}
          className={cn(
            'relative rounded text-[13px] leading-5 px-2 py-[3px] cursor-pointer transition-colors whitespace-nowrap',
            t === tab
              ? 'bg-[#2f2b27] text-[#e8e2d8] font-semibold'
              : 'text-[#8a847a] hover:text-white'
          )}
        >
          {NAMES[t]}
          {search !== null && t !== 'scripts' && (
            <span className={cn('text-[11px] ml-1 font-normal', TONE.dim)}>{hits[t]}</span>
          )}
          {dirty[t] && t !== tab && (
            <i className="absolute right-0.5 top-0.5 w-1.5 h-1.5 rounded-full bg-[#f5b041]" />
          )}
        </button>
      ))}
    </span>
  );

  let bar: React.ReactNode;
  if (editing) {
    const live = macros.find((m) => m.id === draft.macro.id);
    const on = (live ?? draft.macro).enabled;
    bar = (
      <Bar>
        <button
          type="button"
          onClick={() => leave(() => show(null))}
          title="Back to the list (Esc)"
          className={cn(headIconClass, '-ml-1.5')}
        >
          <ArrowLeftIcon size={12} />
        </button>
        <span className={cn('text-[13px] ml-1 whitespace-nowrap', TONE.dim)}>
          {draft.isNew ? 'New macro' : 'Macro'}
        </span>
        <b className={cn('text-[13px] ml-1.5 truncate flex-1 min-w-0', TONE.text)}>
          {live ? macroTitle(live) : ''}
        </b>
        <span className="flex items-center gap-1.5 mx-1.5">
          <span className={cn('text-[12px]', TONE.mid)}>{on ? 'On' : 'Off'}</span>
          <SmallSwitch
            checked={on}
            title={on ? 'Turn it off, at once' : 'Turn it on, at once'}
            onChange={(next) =>
              live
                ? switchMacro(live.id, next)
                : setDraft({ ...draft, macro: { ...draft.macro, enabled: next } })
            }
          />
        </span>
        {close}
      </Bar>
    );
  } else if (search !== null && listShown)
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
          placeholder="Name, keys, value"
          spellCheck={false}
          className="flex-1 min-w-0 mx-1.5 bg-transparent font-mono text-[11.5px] text-[#e8e2d8] placeholder:text-[#8a847a] focus:outline-none"
        />
        {tabs}
        {icon('End the search (Esc)', <XIcon size={12} />, () => setSearch(null))}
      </Bar>
    );
  else
    bar = (
      <Bar>
        {tabs}
        <span className="flex-1" />
        {tab !== 'scripts' &&
          icon('Search (/)', <SearchIcon size={12} />, openSearch, {
            'data-help-id': `${tab}-search`,
          })}
        {tab !== 'scripts' &&
          icon(tab === 'macros' ? 'New macro' : 'New variable', <PlusIcon size={12} />, add)}
        {close}
      </Bar>
    );

  const empty = (text: React.ReactNode, make?: string) => (
    <div className={cn('px-3 py-2.5 text-[12px] leading-[17px] font-sans', TONE.dim)}>
      {text}
      {make && (
        <button type="button" onClick={add} className={cn(chipClass, 'mt-2 block')}>
          {make}
        </button>
      )}
    </div>
  );

  const macroList = (
    <>
      {macros.length === 0 &&
        empty('No macros yet. A macro does something when you press a key, like F1.', 'Make one')}
      {macros.length > 0 && shownMacros.length === 0 && empty(`No macro has “${search}” in it.`)}
      {shownMacros.map((m) => {
        const wrong = m.bodyMode === 'script' ? scriptMistake(m.body) : null;
        return (
          <div
            key={m.id}
            data-row={m.id}
            onClick={() => editMacro(m.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ id: m.id, x: e.clientX, y: e.clientY });
            }}
            title={`${formatHotkey(m.hotkey)}: ${m.bodyMode === 'script' ? 'a script' : m.body}`}
            className={cn(
              rowClass,
              'h-[2.2em]! bg-bg-primary hover:bg-[#1d1b19]',
              cursor === m.id && 'outline-1 -outline-offset-1 outline-[#6b645b]'
            )}
          >
            <Dot
              on={m.enabled}
              title={m.enabled ? 'On. Click to turn it off' : 'Off. Click to turn it on'}
              onClick={() => switchMacro(m.id)}
            />
            <span className="w-[112px] shrink-0 overflow-hidden">
              <Keys keys={hotkeyParts(m.hotkey)} off={!m.enabled} />
            </span>
            {m.name && (
              <span className={cn('w-[84px] shrink-0 truncate', m.enabled ? TONE.text : TONE.off)}>
                <Found text={m.name} search={wanted} />
              </span>
            )}
            <span
              className={cn(
                'flex-1 min-w-0 truncate',
                !m.enabled ? TONE.off : m.name ? TONE.dim : TONE.text
              )}
            >
              {m.bodyMode === 'script' ? (
                'script'
              ) : (
                <Found text={flatBody(m.body, commandSeparator)} search={wanted} />
              )}
            </span>
            {wrong && (
              <span className={cn('shrink-0', TONE.bad)} title={wrong}>
                error
              </span>
            )}
            <More title="More" onOpen={(x, y) => setMenu({ id: m.id, x, y })} />
          </div>
        );
      })}
      {!wanted && (
        <div className={cn('mt-2 border-t', LINE)}>
          <div className="px-3 pt-2.5 pb-1.5 flex font-sans text-[12px]">
            <b className={cn('flex-1 font-semibold', TONE.mid)}>Number pad</b>
            <span className={TONE.dim}>click a key to change it</span>
          </div>
          <NumberPad />
          <GroupHead
            label="Keys DartForge uses itself"
            state={folded.has('keys') ? String(APP_KEYS.length) : ''}
            on={null}
            off={false}
            folded={folded.has('keys')}
            onFold={() => fold('keys')}
          />
          {!folded.has('keys') &&
            APP_KEYS.map(({ keys, does }) => (
              <div
                key={does}
                className="flex items-center gap-2 min-h-[2em] pl-7 pr-2.5 py-0.5 font-sans text-[12px]"
              >
                <span className="flex gap-2.5 shrink-0 min-w-[112px]">
                  {keys.map((k) => (
                    <Keys key={k.join()} keys={k} />
                  ))}
                </span>
                <span className={TONE.mid}>{does}</span>
              </div>
            ))}
        </div>
      )}
    </>
  );

  const variableList = (
    <>
      {edit && edit.id === null && (
        <NewVariable
          edit={edit}
          character={character}
          problem={problem(edit)}
          onEdit={setEdit}
          onSave={saveVariable}
        />
      )}
      {listOf('character').length + listOf('global').length === 0 &&
        !edit &&
        empty(
          <>
            No variables yet. A variable holds a word your commands can use: with $foe set to
            goblin, “kill $foe” sends “kill goblin”.
          </>,
          'Make one'
        )}
      {wanted && hits.variables === 0 && empty(`No variable has “${search}” in it.`)}
      {groups.map(({ scope, items }) => {
        if (items.length === 0) return null;
        const shut = !wanted && folded.has(scope);
        return (
          <div key={scope} className="pt-1">
            <VariableHead
              label={scope === 'character' ? (character ?? '') : 'Everyone'}
              count={items.length}
              folded={shut}
              onFold={() => fold(scope)}
            />
            {!shut &&
              items.map((v) => (
                <VariableRow
                  key={v.id}
                  variable={v}
                  scope={scope}
                  users={usersOf.get(v.name) ?? []}
                  search={wanted}
                  cursor={cursor === v.id}
                  hidden={
                    scope === 'global' &&
                    listOf('character').some((own) => own.enabled && same(own.name, v.name))
                  }
                  edit={edit?.id === v.id ? edit : null}
                  onEdit={setEdit}
                  onSave={saveVariable}
                  onMenu={(x, y) => setMenu({ id: v.id, x, y })}
                />
              ))}
          </div>
        );
      })}
      {hits.variables > 0 && !wanted && (
        <div className={cn('px-3 pt-3 font-sans text-[12px]', TONE.dim)}>
          Click a value to change it. In the game:{' '}
          <span className={cn('font-mono text-[11.5px]', TONE.mid)}>/var foe goblin</span>
        </div>
      )}
    </>
  );

  const menuMacro = menu ? macros.find((m) => m.id === menu.id) : undefined;
  const menuVar = menu && !menuMacro ? variable(menu.id) : undefined;
  const act = (what: () => void) => () => {
    setMenu(null);
    what();
  };
  const menuOn = (menuMacro ?? menuVar)?.enabled;
  const menuScope = menuVar ? scopeOf(menuVar.id) : 'global';
  const other = menuScope === 'character' ? 'global' : 'character';
  const twin = menuVar && listOf(other).some((v) => same(v.name, menuVar.name));

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={cn(
        'h-full bg-bg-primary border-l font-sans flex flex-col overflow-hidden focus:outline-none',
        tab === 'scripts' ? 'w-[500px]' : 'w-[400px]',
        LINE
      )}
    >
      {bar}
      {tab === 'scripts' ? (
        <SharedScript
          script={globalScript}
          draft={script}
          sources={sources}
          onDraft={setScript}
          onSave={(text) => {
            onSaveScript(text);
            setScript(null);
          }}
        />
      ) : editing ? (
        <MacroEditor
          key={draft.macro.id}
          draft={draft}
          macros={macros}
          onDraft={setDraft}
          asking={ask !== null}
          onSave={saveMacro}
          onDelete={() => drop(draft.macro.id)}
          onCopy={() => leave(() => newMacro(draft.macro))}
          onBack={() => leave(() => show(null))}
          onThrowAway={() => ask?.()}
          onKeep={() => setAsk(null)}
        />
      ) : (
        <div
          ref={listRef}
          tabIndex={0}
          role="listbox"
          aria-label={NAMES[tab]}
          className="flex-1 min-h-0 overflow-y-auto pt-[3px] pb-2 focus:outline-none"
          style={{ fontSize: panelFontSize + 0.5 }}
        >
          {tab === 'macros' ? macroList : variableList}
        </div>
      )}
      {listShown && (sure || goneHere) && (
        <div className={cn('flex items-center gap-2 px-3 py-1.5 border-t shrink-0', LINE)}>
          <span className={cn('flex-1 min-w-0 truncate text-[12px]', TONE.mid)}>
            {sure
              ? `Delete ${nameOf(sure)}?`
              : `Deleted ${'macro' in gone! ? `“${macroTitle(gone.macro)}”` : `$${gone!.variable.name}`}`}
          </span>
          {sure ? (
            <>
              <button
                key="yes"
                type="button"
                autoFocus
                onClick={() => drop(sure)}
                className={cn(chipClass, 'border-[#ff7b72]! text-[#ff7b72]!')}
              >
                Delete
              </button>
              <button type="button" onClick={() => setSure(null)} className={chipClass}>
                Keep
              </button>
            </>
          ) : (
            <>
              <button key="undo" type="button" onClick={undo} className={chipClass}>
                Undo
              </button>
              {icon('Fine as it is', <XIcon size={9} />, () => setGone(null))}
            </>
          )}
        </div>
      )}
      {menu && (menuMacro || menuVar) && (
        <PopoverMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} className={menuClass}>
          <button onClick={act(() => openRow(menu.id))} className={menuItemClass}>
            {menuMacro ? 'Edit' : 'Change the value'}
          </button>
          {menuMacro && (
            <button onClick={act(() => newMacro(menuMacro))} className={menuItemClass}>
              Make a copy
            </button>
          )}
          {menuVar && (
            <button
              onClick={act(() => editVariable(menuVar, menuScope, 'name'))}
              className={menuItemClass}
            >
              Rename
            </button>
          )}
          <button onClick={act(() => switchRow(menu.id))} className={menuItemClass}>
            Turn {menuOn ? 'off' : 'on'}
          </button>
          {menuVar && (character || menuScope === 'character') && (
            <button
              disabled={twin}
              title={twin ? 'There is one of this name already' : undefined}
              onClick={act(() => moveVariable(menuVar, menuScope))}
              className={cn(menuItemClass, 'disabled:opacity-50 disabled:cursor-default')}
            >
              {menuScope === 'character' ? 'Use it for everyone' : `Keep it only for ${character}`}
            </button>
          )}
          <div className={menuLineClass} />
          <MenuDeleteItem label="Delete" onDelete={act(() => drop(menu.id))} />
        </PopoverMenu>
      )}
    </div>
  );
}
