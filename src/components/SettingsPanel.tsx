/**
 * Settings: a front page that says how everything is set, a page for each
 * line of it, and a search that shows the settings themselves. The old
 * Appearance panel is its page "Look" (panel id `appearance`, Alt+P).
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useChatContext } from '../contexts/ChatContext';
import { useDataStore } from '../contexts/DataStoreContext';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import type { CompanionServer } from '../hooks/useCompanionServer';
import { useLatestRef } from '../hooks/useLatestRef';
import { cn } from '../lib/cn';
import { invoke, isDesktop } from '../lib/desktop';
import {
  DESKTOP_PAGES,
  PAGE_NAMES,
  saySettings,
  SETTINGS_GROUPS,
  type SettingsPage,
} from '../lib/settingsWords';
import { LinkButton } from './AutomationBody';
import { Bar, fieldClass, headIconClass, TONE } from './AutomationParts';
import { BackupsPage, FolderPage, LogsPage, PhonePage } from './SettingsFiles';
import { hasOwnColors, LookPage, type Look } from './SettingsLook';
import {
  BlockedPage,
  CharactersPage,
  CommandsPage,
  CountersPage,
  ItselfPage,
  KeepPage,
  LoginPage,
  MapPage,
  TextPage,
} from './SettingsPages';
import { SettingsSearch } from './SettingsParts';
import { SoundsPage } from './SettingsSounds';
import { ArrowLeftIcon, ChevronRightIcon, SearchIcon, XIcon } from './icons';
import { MudInput } from './shared';

export const SETTINGS_PANELS = ['settings', 'appearance'] as const;

const GROUPS = SETTINGS_GROUPS.map((g) => ({
  name: g.name,
  pages: (g.pages as readonly (readonly [SettingsPage, string])[]).filter(
    ([id]) => isDesktop || !DESKTOP_PAGES.includes(id)
  ),
})).filter((g) => g.pages.length > 0);

/** Pages for a search: first those whose name is what was asked for */
function bestFirst(words: readonly string[]): SettingsPage[] {
  const rank = (id: SettingsPage) => {
    const name = PAGE_NAMES[id].toLowerCase();
    const whole = name.split(' ').some((n) => words.includes(n) || words.includes(n.slice(0, -1)));
    return whole ? 0 : words.some((w) => name.includes(w)) ? 1 : 2;
  };
  return GROUPS.flatMap((g) => g.pages.map(([id]) => id)).sort((a, b) => rank(a) - rank(b));
}

/** What people look for here that lies elsewhere */
function elsewhere(words: readonly string[]): string {
  const asks = (...any: string[]) => words.some((w) => any.some((a) => w.startsWith(a)));
  if (asks('macro', 'hotkey', 'shortcut', 'numpad', 'key'))
    return ' Macros are in the Automation menu at the top.';
  if (asks('alias', 'trigger', 'timer', 'gag', 'script', 'variable'))
    return ' That is in the Automation menu at the top.';
  return '';
}

export function SettingsPanel({
  companionServer,
  look,
}: {
  companionServer: CompanionServer;
  look: Look;
}) {
  const { activePanel, closePanel, togglePanel } = usePanelContext();
  const isOpen = activePanel === 'settings' || activePanel === 'appearance';
  const start: SettingsPage | null = activePanel === 'appearance' ? 'look' : null;
  const [page, setPage] = useState<SettingsPage | null>(start);
  const [search, setSearch] = useState('');
  // Each opening starts anew; a closed panel keeps its page while it slides away
  const [opened, setOpened] = useState(activePanel);
  if (opened !== activePanel) {
    setOpened(activePanel);
    if (isOpen) {
      setPage(start);
      setSearch('');
    }
  }

  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** The line that led to the page, to come back to */
  const from = useRef<SettingsPage | null>(null);
  // (Without a plural's s: "fonts" is "font")
  const words = useMemo(
    () =>
      search
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)),
    [search]
  );
  const searching = page === null && words.length > 0;

  const open = (to: SettingsPage) => {
    from.current = to;
    setPage(to);
  };
  const lines = () => [
    ...(rootRef.current?.querySelectorAll<HTMLButtonElement>('[data-line]') ?? []),
  ];
  const back = () => setPage(null);

  // The cursor goes where the player is: the search, or the line they came back
  // from. (preventScroll: a panel that still slides in would be scrolled into view)
  useEffect(() => {
    if (!isOpen) return;
    scrollRef.current?.scrollTo?.({ top: 0 });
    if (page !== null) return rootRef.current?.focus({ preventScroll: true });
    const line = lines().find((l) => l.dataset.line === from.current);
    from.current = null;
    if (line) line.focus();
    else searchRef.current?.focus({ preventScroll: true });
  }, [isOpen, page]);

  // (Counted here: Chrome does not always notice that the last hit went, when a
  // style asks for it with :has)
  const [none, setNone] = useState(false);
  useLayoutEffect(() => {
    if (searching) setNone(!scrollRef.current?.querySelector('[data-part]'));
  }, [searching, words]);

  /** True: it did something */
  const onEscape = () => {
    if (page !== null && start === null) back();
    else if (page === null && search) setSearch('');
    else return false;
    return true;
  };
  // What had the cursor can be gone (a sound that was removed): the key then
  // goes to nobody, and would close the panel
  const onEscapeRef = useLatestRef(onEscape);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && e.target === document.body && onEscapeRef.current())
        e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onEscapeRef]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented) return;
    if (e.key === 'Escape') {
      if (onEscape()) e.preventDefault();
      return;
    }
    if (searching && e.key === 'ArrowDown' && e.target === searchRef.current) {
      e.preventDefault();
      scrollRef.current
        ?.querySelector<HTMLElement>('[data-part] :is(input, button, select, textarea)')
        ?.focus();
      return;
    }
    if (page !== null || searching || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    const all = lines();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = at + (e.key === 'ArrowDown' ? 1 : -1);
    e.preventDefault();
    if (to < 0) searchRef.current?.focus();
    else all[Math.min(to, all.length - 1)]?.focus();
  };

  const logs = useLogCount(isOpen);
  const says = useSays(look, logs);
  const searchState = useMemo(
    () => ({ words: searching ? words : [], open: setPage }),
    [searching, words]
  );
  const pages: Record<SettingsPage, React.ReactNode> = {
    characters: <CharactersPage />,
    login: <LoginPage />,
    commands: <CommandsPage />,
    itself: <ItselfPage />,
    blocked: <BlockedPage />,
    look: <LookPage look={look} />,
    text: <TextPage />,
    map: <MapPage />,
    counters: <CountersPage />,
    sounds: <SoundsPage />,
    logs: <LogsPage kept={logs} />,
    keep: <KeepPage />,
    backups: <BackupsPage />,
    folder: <FolderPage />,
    phone: <PhonePage server={companionServer} />,
  };

  return (
    <SettingsSearch.Provider value={searchState}>
      <div
        ref={rootRef}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="w-[400px] h-full bg-bg-primary border-l border-border-subtle flex flex-col overflow-hidden font-sans outline-none"
      >
        <Bar>
          {page !== null && (
            <button
              type="button"
              title="All settings"
              aria-label="All settings"
              onClick={back}
              className={cn(headIconClass, '-ml-1.5 mr-0.5')}
            >
              <ArrowLeftIcon size={13} />
            </button>
          )}
          <span className={cn('flex-1 text-[13px] font-semibold', TONE.text)}>
            {page === null ? 'Settings' : PAGE_NAMES[page]}
          </span>
          <button
            type="button"
            title="Close (Esc)"
            aria-label="Close"
            onClick={closePanel}
            className={headIconClass}
          >
            <XIcon size={13} />
          </button>
        </Bar>
        {page === null && (
          <div className="relative px-3 pt-2.5 shrink-0">
            <span className={cn('absolute left-[21px] top-[18px] pointer-events-none', TONE.dim)}>
              <SearchIcon size={11} />
            </span>
            <MudInput
              ref={searchRef}
              aria-label="Search all settings"
              placeholder="Search all settings"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onFocus={(e) => e.target.select()}
              spellCheck={false}
              className={cn(fieldClass, 'w-full h-[27px] pl-7! pr-7! font-sans! text-[12.5px]!')}
            />
            {search && (
              <button
                type="button"
                title="Clear"
                aria-label="Clear the search"
                onClick={() => {
                  setSearch('');
                  searchRef.current?.focus();
                }}
                className={cn(
                  'absolute right-[19px] top-[17px] cursor-pointer hover:text-white',
                  TONE.dim
                )}
              >
                <XIcon size={11} />
              </button>
            )}
          </div>
        )}
        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto pb-3">
          {page !== null ? (
            pages[page]
          ) : searching ? (
            <div>
              {bestFirst(words).map((id) => (
                <div key={id} className="contents">
                  {pages[id]}
                </div>
              ))}
              {none && (
                <div className={cn('px-3 py-3 flex flex-col items-start gap-1.5', TONE.dim)}>
                  <span className="text-[12.5px]">
                    Nothing found for “{search.trim()}”.{elsewhere(words)}
                  </span>
                  <LinkButton onClick={() => togglePanel('help')}>Ask the Guide</LinkButton>
                </div>
              )}
            </div>
          ) : (
            GROUPS.map((g) => (
              <div key={g.name} className="pt-3">
                <div className={cn('px-3 pb-0.5 text-[12px] font-semibold', TONE.mid)}>
                  {g.name}
                </div>
                {g.pages.map(([id, name]) => (
                  <button
                    key={id}
                    type="button"
                    data-line={id}
                    onClick={() => open(id)}
                    className="flex items-center w-full h-[26px] px-3 text-left cursor-pointer hover:bg-white/5 focus-visible:bg-white/5 focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-[#8f887e]"
                  >
                    <span className={cn('w-[134px] shrink-0 text-[12.5px]', TONE.text)}>
                      {name}
                    </span>
                    <span
                      className={cn('flex-1 min-w-0 truncate text-[12px]', TONE.dim)}
                      title={says[id]}
                    >
                      {says[id]}
                    </span>
                    <span className={cn('shrink-0 pl-1.5', TONE.dim)}>
                      <ChevronRightIcon size={9} />
                    </span>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      </div>
    </SettingsSearch.Provider>
  );
}

function useLogCount(isOpen: boolean): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!isOpen || !isDesktop) return;
    invoke<unknown[]>('list_session_logs')
      .then((logs) => setCount(logs.length))
      .catch(console.error);
  }, [isOpen]);
  return count;
}

function useSays(look: Look, logs: number | null) {
  const settings = useAppSettingsContext();
  const { soundAlerts } = useChatContext();
  const { activeDataDir } = useDataStore();
  const { theme, display } = look;
  return useMemo(
    () =>
      saySettings({
        ...settings,
        fontFamily: display.fontFamily,
        fontSize: display.fontSize,
        ownColors: hasOwnColors(theme),
        soundAlerts,
        logs,
        dataDir: activeDataDir,
      }),
    [settings, display, theme, soundAlerts, logs, activeDataDir]
  );
}
