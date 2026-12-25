/** The window with the session logs: the list by day, one log's text, and a search over all */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import { invoke } from '../lib/desktop';
import {
  groupLogs,
  LOG_FILTERS,
  logEntries,
  passes,
  readLog,
  readLogLine,
  sayClock,
  sayCounts,
  sayLength,
  sayShortDay,
  sayStart,
  searchPattern,
  type LogEntry,
  type LogFacts,
  type LogFile,
  type LogFilter,
  type LogLine,
} from '../lib/logView';
import { LinkButton } from './AutomationBody';
import { chipClass, fieldClass, headIconClass, LINE, Pick, TONE } from './AutomationParts';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { KIND_COLORS, LogText, Marked, type LogTextHandle } from './LogText';
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  SearchIcon,
  XIcon,
} from './icons';
import { MudInput } from './shared';

const WHOLE_LOG = 1_000_000;
const MAX_FINDS = 500;
/** The search starts by itself from this many letters on, after a rest */
const MIN_LETTERS = 3;
const REST_MS = 400;

interface Finds {
  search: string;
  regex: boolean;
  matches: { filename: string; line_number: number; line: string }[];
  total: number;
}

export function SessionLogs({ onClose }: { onClose: () => void }) {
  const [now] = useState(() => new Date());
  const [logs, setLogs] = useState<LogEntry[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [lines, setLines] = useState<LogLine[] | null>(null);
  const [filter, setFilter] = useState<LogFilter>('all');
  const [search, setSearch] = useState('');
  const [regex, setRegex] = useState(false);
  const [finds, setFinds] = useState<Finds | null>(null);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  /** The finds cover the log; false: they wait behind it */
  const [listing, setListing] = useState(false);
  const [target, setTarget] = useState<number | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<LogTextHandle>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const loading = useRef(0);

  const groups = useMemo(() => groupLogs(logs ?? [], now), [logs, now]);
  const entry = logs?.find((l) => l.filename === selected);

  const openLog = useCallback(async (filename: string, at: number | null = null) => {
    const turn = ++loading.current;
    setBad(null);
    setSelected(filename);
    setListing(false);
    setLines(null);
    setTarget(at);
    try {
      const page = await invoke<{ lines: string[] }>('read_session_log', {
        filename,
        offset: 0,
        limit: WHOLE_LOG,
      });
      if (turn !== loading.current) return;
      setLines(readLog(page.lines));
    } catch (e) {
      if (turn === loading.current) setBad(String(e));
    }
  }, []);

  // The list at once, with who played and how long as soon as that is known
  useEffect(() => {
    let gone = false;
    (async () => {
      const files = await invoke<LogFile[]>('list_session_logs');
      if (gone) return;
      const quick = logEntries(files, []);
      setLogs(quick);
      if (quick[0]) {
        setOpen(new Set([groupLogs(quick, new Date())[0].name]));
        void openLog(quick[0].filename);
      }
      const facts = await invoke<LogFacts[]>('describe_session_logs');
      if (!gone)
        setLogs(
          (l) =>
            l && logEntries(files, facts).filter((e) => l.some((x) => x.filename === e.filename))
        );
    })().catch((e) => !gone && setBad(String(e)));
    searchRef.current?.focus();
    return () => {
      gone = true;
    };
  }, [openLog]);

  // ── The search ───────────────────────────────────────────────────────

  const asked = useRef(0);
  const running = useRef(false);
  const waiting = useRef<(() => void) | null>(null);
  const find = useCallback(async (text: string, asRegex: boolean) => {
    const wanted = text.trim();
    if (!wanted) return;
    const turn = ++asked.current;
    const go = async () => {
      running.current = true;
      setBusy(true);
      setBad(null);
      try {
        const got = await invoke<{ matches: Finds['matches']; total_matches: number }>(
          'search_session_logs',
          { query: wanted, isRegex: asRegex, contextLines: 0, maxResults: MAX_FINDS }
        );
        if (turn === asked.current) {
          setFinds({
            search: wanted,
            regex: asRegex,
            matches: got.matches,
            total: got.total_matches,
          });
          setListing(true);
        }
      } catch (e) {
        if (turn === asked.current)
          setBad(asRegex ? 'That is no pattern the search can read' : String(e));
      } finally {
        running.current = false;
        const next = waiting.current;
        waiting.current = null;
        if (next) next();
        else setBusy(false);
      }
    };
    // (It reads every log: one at a time, and only the last that was asked for)
    if (running.current) waiting.current = go;
    else await go();
  }, []);
  const endSearch = () => {
    asked.current++;
    waiting.current = null;
    setSearch('');
    setFinds(null);
    setListing(false);
    setTarget(null);
    setBad(null);
  };
  useEffect(() => {
    if (search.trim().length < MIN_LETTERS) return;
    const id = setTimeout(() => void find(search, regex), REST_MS);
    return () => clearTimeout(id);
  }, [search, regex, find]);

  const pattern = useMemo(() => (finds ? searchPattern(finds.search, finds.regex) : null), [finds]);
  const found = useMemo(() => {
    const byLog = new Map<string, LogLine[]>();
    for (const m of finds?.matches ?? []) {
      const line = readLogLine(m.line, m.line_number);
      if (!line || !passes(line, filter)) continue;
      byLog.set(m.filename, [...(byLog.get(m.filename) ?? []), line]);
    }
    return [...byLog];
  }, [finds, filter]);

  // ── The log ──────────────────────────────────────────────────────────

  const shown = useMemo(() => lines?.filter((l) => passes(l, filter)) ?? [], [lines, filter]);
  const counts = useMemo(() => sayCounts(lines ?? []), [lines]);
  const here = useMemo(
    () => (pattern ? shown.filter((l) => l.text.search(pattern) >= 0).map((l) => l.at) : []),
    [shown, pattern]
  );
  const step = (by: 1 | -1) => {
    if (here.length === 0) return;
    const at = target === null ? -1 : here.indexOf(target);
    const next = here[(at + by + here.length) % here.length];
    setTarget(next);
    textRef.current?.goTo(next);
  };
  useEffect(() => {
    if (!listing && target !== null) textRef.current?.goTo(target);
    // Only when a log comes up, not with each step through its finds
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, listing]);

  const remove = async (filename: string) => {
    try {
      await invoke('delete_session_log', { filename });
      setLogs((l) => l?.filter((x) => x.filename !== filename) ?? null);
      if (selected === filename) {
        setSelected(null);
        setLines(null);
      }
    } catch (e) {
      setBad(String(e));
    }
  };
  const copy = async () => {
    const text = shown
      .map((l) => `[${l.stamp}] ${l.kind === 'typed' ? '> ' : ''}${l.text}`)
      .join('\n');
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // ── Keys ─────────────────────────────────────────────────────────────

  const onKeyDown = (e: React.KeyboardEvent) => {
    // (Handled here: not for the app too)
    const mine = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === 'Escape') {
      mine();
      if (search || finds) {
        endSearch();
        searchRef.current?.focus();
      } else onClose();
    } else if (e.ctrlKey && e.code === 'KeyF') {
      mine();
      searchRef.current?.focus();
      searchRef.current?.select();
    } else if (e.key === 'F3') {
      mine();
      step(e.shiftKey ? -1 : 1);
    }
  };
  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const seen = groups.filter((g) => open.has(g.name)).flatMap((g) => g.logs);
    const at = seen.findIndex((l) => l.filename === selected);
    const next = seen[at + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) void openLog(next.filename);
  };
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const text = 'text-[12.5px]';
  return (
    <div
      className="fixed inset-0 z-[9000] flex items-center justify-center font-sans"
      onKeyDown={onKeyDown}
    >
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div
        role="dialog"
        aria-label="Session logs"
        className="relative flex flex-col w-[94vw] h-[88vh] max-w-[1300px] rounded-md overflow-hidden border border-[#3a3530] bg-bg-primary shadow-2xl"
      >
        <div className={cn('flex items-center gap-3 h-11 shrink-0 pl-4 pr-2.5 border-b', LINE)}>
          <span className={cn('text-[13px] font-semibold whitespace-nowrap', TONE.text)}>
            Session logs
          </span>
          <span className="relative flex-1 max-w-[440px]">
            <span className={cn('absolute left-2.5 top-[8px] pointer-events-none', TONE.dim)}>
              <SearchIcon size={11} />
            </span>
            <MudInput
              ref={searchRef}
              aria-label="Search all logs"
              placeholder={
                logs ? `Search all ${logs.length.toLocaleString('en-US')}` : 'Search all'
              }
              value={search}
              onChange={(e) => (e.target.value ? setSearch(e.target.value) : endSearch())}
              onKeyDown={(e) => e.key === 'Enter' && void find(search, regex)}
              spellCheck={false}
              className={cn(fieldClass, 'w-full h-[27px] pl-7! pr-14! font-sans! text-[12.5px]!')}
            />
            <span className="absolute right-1.5 top-[4px] flex items-center gap-0.5">
              <button
                type="button"
                aria-pressed={regex}
                title="Search for a pattern (a regular expression), like “tells you.*box”"
                onClick={() => setRegex((r) => !r)}
                className={cn(
                  'h-[19px] px-1 rounded font-mono text-[11px] cursor-pointer',
                  regex ? 'bg-[#3a3530] text-white' : cn(TONE.dim, 'hover:text-white')
                )}
              >
                .*
              </button>
              {search && (
                <button
                  type="button"
                  aria-label="End the search"
                  title="End the search (Esc)"
                  onClick={endSearch}
                  className={cn('px-1 cursor-pointer hover:text-white', TONE.dim)}
                >
                  <XIcon size={11} />
                </button>
              )}
            </span>
          </span>
          <span className="flex-1" />
          <Pick label="Which lines" options={LOG_FILTERS} value={filter} onChange={setFilter} />
          <button
            type="button"
            title="Close (Esc)"
            aria-label="Close"
            onClick={onClose}
            className={headIconClass}
          >
            <XIcon size={13} />
          </button>
        </div>
        <div className="flex flex-1 min-h-0">
          <div
            ref={listRef}
            role="listbox"
            aria-label="Session logs"
            tabIndex={0}
            onKeyDown={onListKey}
            className={cn('w-[232px] shrink-0 overflow-y-auto border-r py-1.5 outline-none', LINE)}
          >
            {logs?.length === 0 && (
              <div className={cn('px-4 py-3 leading-[18px]', text, TONE.dim)}>
                None yet. Settings, Session logs, turns them on.
              </div>
            )}
            {groups.map((g) => {
              const isOpen = open.has(g.name);
              return (
                <div key={g.name} role="group" aria-label={g.name}>
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-expanded={isOpen}
                    onClick={() =>
                      setOpen(
                        new Set(isOpen ? [...open].filter((n) => n !== g.name) : [...open, g.name])
                      )
                    }
                    className={cn(
                      'flex items-center w-full h-[26px] pl-2.5 pr-3 cursor-pointer hover:bg-white/5',
                      text,
                      TONE.mid
                    )}
                  >
                    <span className={cn('w-[14px]', TONE.dim)}>
                      {isOpen ? <ChevronDownIcon size={9} /> : <ChevronRightIcon size={9} />}
                    </span>
                    <span className="flex-1 text-left font-semibold">{g.name}</span>
                    <span className={TONE.dim}>{g.logs.length}</span>
                  </button>
                  {isOpen &&
                    g.logs.map((l) => {
                      const on = l.filename === selected && !listing;
                      return (
                        <div
                          key={l.filename}
                          role="option"
                          aria-selected={on}
                          onClick={() => void openLog(l.filename)}
                          className={cn(
                            'group flex items-center h-[24px] pl-6 pr-3 cursor-pointer whitespace-nowrap',
                            text,
                            on ? 'bg-[#3a3530]' : 'hover:bg-white/5'
                          )}
                        >
                          <span className={cn('w-[68px]', g.oneDay ? TONE.text : TONE.mid)}>
                            {g.oneDay ? sayClock(l.start) : sayShortDay(l.start)}
                          </span>
                          <span
                            className={cn('w-[52px]', TONE.dim)}
                            title={`${sayStart(l.start, now)} to ${sayClock(l.end)}`}
                          >
                            {sayLength(l.end.getTime() - l.start.getTime())}
                          </span>
                          <span className={cn('flex-1 min-w-0 truncate text-right', TONE.own)}>
                            {l.character}
                          </span>
                          <span onClick={(e) => e.stopPropagation()} className="flex pl-0.5">
                            <ConfirmDeleteButton
                              title="Delete this log"
                              onDelete={() => void remove(l.filename)}
                            />
                          </span>
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>
          <div className="flex-1 min-w-0 flex flex-col">
            <div className={cn('flex items-center gap-2 h-8 shrink-0 px-3 border-b', text, LINE)}>
              {listing && finds ? (
                <span className={cn('flex-1', TONE.dim)}>
                  <span className={TONE.text}>
                    {finds.total === 0
                      ? 'Nothing found'
                      : `${finds.total.toLocaleString('en-US')} found`}
                  </span>
                  {finds.total > finds.matches.length &&
                    `, the newest ${finds.matches.length} are here`}
                </span>
              ) : entry ? (
                <>
                  {finds && (
                    <button
                      type="button"
                      title="Back to all that was found"
                      aria-label="Back to all that was found"
                      onClick={() => setListing(true)}
                      className={cn(headIconClass, '-ml-1')}
                    >
                      <ArrowLeftIcon size={12} />
                    </button>
                  )}
                  <span className={cn('whitespace-nowrap', TONE.text)}>
                    {sayStart(entry.start, now)}
                  </span>
                  <span className={cn('flex-1 min-w-0 truncate', TONE.dim)}>
                    {[sayLength(entry.end.getTime() - entry.start.getTime()), counts]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                  {pattern && lines && (
                    <span className={cn('flex items-center whitespace-nowrap', TONE.mid)}>
                      {here.length === 0
                        ? 'not in this one'
                        : target !== null && here.includes(target)
                          ? `${here.indexOf(target) + 1} of ${here.length}`
                          : `${here.length} here`}
                      <button
                        type="button"
                        aria-label="The one before"
                        title="The one before (Shift+F3)"
                        onClick={() => step(-1)}
                        className={cn(headIconClass, 'ml-1')}
                      >
                        <ChevronUpIcon size={10} />
                      </button>
                      <button
                        type="button"
                        aria-label="The next one"
                        title="The next one (F3)"
                        onClick={() => step(1)}
                        className={headIconClass}
                      >
                        <ChevronDownIcon size={10} />
                      </button>
                    </span>
                  )}
                  <LinkButton onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</LinkButton>
                  <LinkButton
                    onClick={() =>
                      void invoke('open_session_log', { filename: entry.filename }).catch((e) =>
                        setBad(String(e))
                      )
                    }
                  >
                    Open the file
                  </LinkButton>
                </>
              ) : (
                <span className="flex-1" />
              )}
              {busy && <span className={TONE.warn}>searching…</span>}
              {bad && <span className={TONE.bad}>{bad}</span>}
            </div>
            {listing && finds ? (
              <Results
                found={found}
                logs={logs ?? []}
                now={now}
                pattern={pattern}
                onOpen={(filename, at) => void openLog(filename, at)}
              />
            ) : lines ? (
              shown.length > 0 ? (
                <LogText ref={textRef} lines={shown} pattern={pattern} target={target} />
              ) : (
                <div className={cn('p-4', text, TONE.dim)}>
                  {filter === 'all' ? 'There is nothing in it.' : 'None of those in this log.'}
                  {filter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setFilter('all')}
                      className={cn(chipClass, 'mt-2')}
                    >
                      Show all of it
                    </button>
                  )}
                </div>
              )
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function Results({
  found,
  logs,
  now,
  pattern,
  onOpen,
}: {
  found: [string, LogLine[]][];
  logs: readonly LogEntry[];
  now: Date;
  pattern: RegExp | null;
  onOpen: (filename: string, at: number) => void;
}) {
  return (
    <div className="flex-1 overflow-y-auto pb-3">
      {found.map(([filename, lines]) => {
        const log = logs.find((l) => l.filename === filename);
        return (
          <div key={filename} className="pt-2.5">
            <div className={cn('flex gap-2 px-3 pb-0.5 text-[12px]', TONE.dim)}>
              <span className={TONE.mid}>{log ? sayStart(log.start, now) : filename}</span>
              <span className={TONE.own}>{log?.character}</span>
              <span>{lines.length > 1 && lines.length}</span>
            </div>
            {lines.map((l) => (
              <button
                key={l.at}
                type="button"
                title="Show it in its log"
                onClick={() => onOpen(filename, l.at)}
                className="flex w-full px-3 text-left font-mono text-[12px] leading-[18px] cursor-pointer hover:bg-white/5 focus-visible:bg-white/5 outline-none"
              >
                <span className={cn('w-[58px] shrink-0', TONE.dim)}>
                  {/(\d+:\d\d):\d\d/.exec(l.stamp)?.[1]}
                </span>
                <span
                  className="flex-1 min-w-0 whitespace-pre-wrap break-words"
                  style={{ color: KIND_COLORS[l.kind] }}
                >
                  {l.kind === 'typed' && '> '}
                  <Marked text={l.text} pattern={pattern} />
                </span>
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
