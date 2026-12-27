import {
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  forwardRef,
  memo,
} from 'react';
import { cn } from '../lib/cn';
import { BlockedInfo } from './BlockedInfo';
import { HistoryPanel } from './HistoryPanel';
import { CHIP_ACCENT } from '../lib/accents';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useCommandInputContext } from '../contexts/CommandInputContext';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import { useLatestRef } from '../hooks/useLatestRef';
import { typesNowhere } from '../lib/commandFocus';

interface CommandInputProps {
  onSend: (command: string) => void | Promise<void>;
  onReconnect: () => void;
  promptChar?: string;
  promptColor?: string;
}

const LINE_HEIGHT = 20;
const MAX_LINES = 8;
const MAX_HEIGHT = LINE_HEIGHT * MAX_LINES;

/** Numpad key → MUD direction command */
const NUMPAD_DIRECTIONS: Record<string, string> = {
  Numpad7: 'nw',
  Numpad8: 'n',
  Numpad9: 'ne',
  Numpad4: 'w',
  Numpad5: 'd',
  Numpad6: 'e',
  Numpad1: 'sw',
  Numpad2: 's',
  Numpad3: 'se',
  Numpad0: 'u',
  NumpadAdd: 'back',
  NumpadDivide: '/counter info',
  NumpadMultiply: '/counter toggle',
  NumpadSubtract: '/movemode',
  NumpadDecimal: 'survey',
};

interface TabState {
  prefix: string;
  wordStart: number;
  matches: string[];
  matchIndex: number;
}

/** Find words in recent output lines matching a prefix (case-insensitive, most-recent first). */
function findTabMatches(lines: string[], prefix: string): string[] {
  const lowerPrefix = prefix.toLowerCase();
  const seen = new Set<string>();
  const matches: string[] = [];

  for (const line of lines) {
    const words = line.match(/\S+/g) || [];
    for (const raw of words) {
      const word = raw.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
      if (!word) continue;
      const lower = word.toLowerCase();
      if (lower.startsWith(lowerPrefix) && lower !== lowerPrefix && !seen.has(lower)) {
        seen.add(lower);
        matches.push(word);
      }
    }
  }

  return matches;
}

const CommandInputBase = forwardRef<HTMLTextAreaElement, CommandInputProps>(
  ({ onSend, onReconnect, promptChar = '>', promptColor = '#00ff00' }, ref) => {
    const {
      connected,
      loggedIn,
      passwordMode,
      skipHistory,
      recentLinesRef,
      initialHistory,
      onHistoryChange,
      pinnedCommands,
      onTogglePinned,
      actionBlocked,
    } = useCommandInputContext();
    const { commandHistorySize, numpadMappings, selectOnSend } = useAppSettingsContext();
    const { activePanel, closePanel } = usePanelContext();
    const activePanelRef = useRef(activePanel);
    activePanelRef.current = activePanel;
    const closePanelRef = useRef(closePanel);
    closePanelRef.current = closePanel;
    const numpadRef = useRef(numpadMappings);
    numpadRef.current = numpadMappings;
    const onSendRef = useLatestRef(onSend);
    const onHistoryChangeRef = useRef(onHistoryChange);
    onHistoryChangeRef.current = onHistoryChange;
    const [value, setValue] = useState('');
    const [history, setHistory] = useState<string[]>(initialHistory ?? []);
    const historyIndexRef = useRef(-1);
    const searchPrefixRef = useRef('');
    const internalRef = useRef<HTMLTextAreaElement | null>(null);
    const lineRef = useRef<HTMLDivElement>(null);
    /** Open over the line, whose place this is */
    const [historyOver, setHistoryOver] = useState<DOMRect | null>(null);
    const tabStateRef = useRef<TabState | null>(null);
    const pendingCursorRef = useRef<number | null>(null);

    // Merge forwarded ref with internal ref
    const setRefs = useCallback(
      (el: HTMLTextAreaElement | null) => {
        internalRef.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) (ref as React.MutableRefObject<HTMLTextAreaElement | null>).current = el;
      },
      [ref]
    );

    // Sync history from parent (persisted load + companion commands)
    useEffect(() => {
      if (initialHistory) {
        setHistory(initialHistory);
      }
    }, [initialHistory]);

    // Clear input when password mode is turned off (e.g. disconnect) to avoid revealing the password
    const prevPasswordMode = useRef(passwordMode);
    useEffect(() => {
      if (prevPasswordMode.current && !passwordMode) setValue('');
      prevPasswordMode.current = passwordMode;
    }, [passwordMode]);

    // Focus on mount (instead of autoFocus, which can scroll the layout)
    useEffect(() => {
      internalRef.current?.focus({ preventScroll: true });
    }, []);

    // Re-focus when the window regains focus, but not out of another field: the
    // rest of what is typed there would go to the game
    useEffect(() => {
      const handleFocus = () => {
        const at = document.activeElement as HTMLElement | null;
        if (at?.matches('input, textarea, select') || at?.isContentEditable) return;
        internalRef.current?.focus({ preventScroll: true });
      };
      window.addEventListener('focus', handleFocus);
      return () => window.removeEventListener('focus', handleFocus);
    }, []);

    // Auto-resize textarea to fit content (useLayoutEffect avoids flicker)
    useLayoutEffect(() => {
      const el = internalRef.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, MAX_HEIGHT) + 'px';
    }, [value]);

    // Set cursor position after value changes (for tab completion)
    useLayoutEffect(() => {
      if (pendingCursorRef.current !== null && internalRef.current) {
        internalRef.current.selectionStart = internalRef.current.selectionEnd =
          pendingCursorRef.current;
        pendingCursorRef.current = null;
      }
    }, [value]);

    // What stood on the line when the connection was lost waits until the
    // character is back in: at the login prompt it would be sent as the name
    const keptRef = useRef('');
    const lostInGameRef = useRef(false);
    const valueRef = useRef(value);
    valueRef.current = value;
    const wasRef = useRef({ connected, loggedIn });
    useEffect(() => {
      const was = wasRef.current;
      wasRef.current = { connected, loggedIn };
      if (!connected && was.connected) lostInGameRef.current = was.loggedIn;
      if (connected && !was.connected && lostInGameRef.current && valueRef.current) {
        keptRef.current = valueRef.current;
        setValue('');
      }
      if (loggedIn && !was.loggedIn && keptRef.current) {
        const kept = keptRef.current;
        keptRef.current = '';
        if (!valueRef.current) {
          setValue(kept);
          pendingCursorRef.current = kept.length;
        }
      }
    }, [connected, loggedIn]);

    /** One line after the other, each with all it stands for */
    const sendLines = useCallback(
      async (text: string) => {
        for (const line of text.split('\n')) {
          try {
            await onSend(line);
          } catch (e) {
            console.error('Failed to send:', e);
          }
        }
      },
      [onSend]
    );

    const lineCount = useMemo(() => value.split('\n').length, [value]);
    const isMultiLine = lineCount > 1;

    const toggleHistory = () =>
      setHistoryOver((open) => (open ? null : (lineRef.current?.getBoundingClientRect() ?? null)));
    const historyOpen = historyOver !== null;
    useEffect(() => {
      if (!historyOpen) return;
      const place = () => setHistoryOver(lineRef.current?.getBoundingClientRect() ?? null);
      window.addEventListener('resize', place);
      return () => window.removeEventListener('resize', place);
    }, [historyOpen]);
    const closeHistory = useCallback(() => {
      setHistoryOver(null);
      internalRef.current?.focus({ preventScroll: true });
    }, []);

    // Wherever the focus is (a button that was clicked keeps it): Ctrl+H opens
    // the history, and what is typed into nothing belongs on this line
    useEffect(() => {
      const handler = (e: KeyboardEvent) => {
        if (e.defaultPrevented) return;
        const mod = e.ctrlKey || e.metaKey;
        if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyH') {
          e.preventDefault();
          if (!passwordMode) setHistoryOver(lineRef.current?.getBoundingClientRect() ?? null);
          return;
        }
        const line = internalRef.current;
        if (!line || !typesNowhere(e)) return;
        // (The number pad walks, from here too)
        const walks = numpadRef.current[e.code] ?? NUMPAD_DIRECTIONS[e.code];
        if (walks && !passwordMode && !skipHistory) {
          e.preventDefault();
          onSendRef.current(walks);
          return;
        }
        line.focus({ preventScroll: true });
        // (A letter still lands on the line by itself, an Enter would break it)
        if (e.key === 'Enter') {
          e.preventDefault();
          line.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        }
      };
      window.addEventListener('keydown', handler);
      return () => window.removeEventListener('keydown', handler);
    }, [passwordMode, skipHistory, onSendRef]);

    const submit = useCallback(() => {
      // (Pasted lines often end with a line break: no command of its own)
      void sendLines(value.replace(/(\S[^\n]*)\n+$/, '$1'));
      if (!passwordMode && !skipHistory) {
        const trimmed = value.trim();
        if (trimmed) {
          setHistory((prev) => {
            const next = [trimmed, ...prev.filter((h) => h !== trimmed)].slice(
              0,
              commandHistorySize
            );
            onHistoryChangeRef.current?.(next);
            return next;
          });
        }
      }
      historyIndexRef.current = -1;
      searchPrefixRef.current = '';
      tabStateRef.current = null;
      if (selectOnSend && !passwordMode && !skipHistory) {
        // Keep text but select it all — typing replaces, Enter resends
        requestAnimationFrame(() => internalRef.current?.select());
      } else {
        setValue('');
      }
    }, [value, sendLines, passwordMode, skipHistory, commandHistorySize, selectOnSend]);

    const handleKeyDown = useCallback(
      (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
        // Reset tab state on non-Tab keys
        if (e.key !== 'Tab') {
          tabStateRef.current = null;
        }

        // Numpad movement — send direction immediately regardless of input state
        // (in a name or a password its digits are digits)
        const numpadDir = numpadRef.current[e.code] ?? NUMPAD_DIRECTIONS[e.code];
        if (numpadDir && !passwordMode && !skipHistory) {
          e.preventDefault();
          onSend(numpadDir);
          return;
        }

        // Tab completion from recent MUD output
        if (e.key === 'Tab' && !e.shiftKey && recentLinesRef?.current) {
          const el = internalRef.current;
          if (!el) return;
          e.preventDefault();

          const cursorPos = el.selectionStart;

          // Check if cycling through existing completions
          const ts = tabStateRef.current;
          if (ts && ts.matches.length > 0) {
            const currentMatch = ts.matches[ts.matchIndex];
            const expectedCursor = ts.wordStart + currentMatch.length;
            if (cursorPos === expectedCursor) {
              const nextIndex = (ts.matchIndex + 1) % ts.matches.length;
              const nextMatch = ts.matches[nextIndex];
              const before = value.substring(0, ts.wordStart);
              const after = value.substring(expectedCursor);
              setValue(before + nextMatch + after);
              ts.matchIndex = nextIndex;
              pendingCursorRef.current = ts.wordStart + nextMatch.length;
              return;
            }
          }

          // Fresh tab completion
          const textBeforeCursor = value.substring(0, cursorPos);
          const wordMatch = textBeforeCursor.match(/(\S+)$/);
          if (!wordMatch) {
            tabStateRef.current = null;
            return;
          }

          const prefix = wordMatch[1];
          const wordStart = cursorPos - prefix.length;
          const matches = findTabMatches(recentLinesRef.current, prefix);

          if (matches.length === 0) {
            tabStateRef.current = null;
            return;
          }

          const match = matches[0];
          const before = value.substring(0, wordStart);
          const after = value.substring(cursorPos);
          setValue(before + match + after);
          tabStateRef.current = { prefix, wordStart, matches, matchIndex: 0 };
          pendingCursorRef.current = wordStart + match.length;
          return;
        }

        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          // (With words on the line too: they are kept)
          if (!connected) {
            onReconnect();
            return;
          }
          // Don't send empty lines during login prompts (Name:/Password:)
          if (skipHistory && value.trim() === '') return;
          submit();
        } else if (e.key === 'Escape') {
          // Something large lies over the window: it closes, and the text stays
          if (document.querySelector('[data-over-window]')) return;
          e.preventDefault();
          // A slide-out that is open takes the Escape; the input keeps its text.
          if (activePanelRef.current) {
            closePanelRef.current();
            return;
          }
          setValue('');
          historyIndexRef.current = -1;
          searchPrefixRef.current = '';
        } else if ((e.key === 'ArrowUp' && !e.shiftKey) || (e.key === 'ArrowDown' && !e.shiftKey)) {
          const el = internalRef.current;
          if (!el) return;
          // ArrowUp: only when cursor is on the first line
          // ArrowDown: only when cursor is on the last line
          const isUp = e.key === 'ArrowUp';
          // Down with nothing looked up: what is typed stays
          if (!isUp && historyIndexRef.current === -1) return;
          const surrounding = isUp
            ? value.substring(0, el.selectionStart)
            : value.substring(el.selectionStart);
          if (surrounding.includes('\n')) return;

          e.preventDefault();

          // On first navigation, save the typed prefix. Fully selected text
          // (left there by "select on send") wasn't typed, so it isn't one.
          if (historyIndexRef.current === -1 && isUp) {
            const allSelected = el.selectionStart === 0 && el.selectionEnd === value.length;
            searchPrefixRef.current = allSelected ? '' : value;
          }

          // Filter history by the saved prefix
          const prefix = searchPrefixRef.current;
          const filtered = prefix ? history.filter((h) => h.startsWith(prefix)) : history;

          const idx =
            historyIndexRef.current === -1
              ? -1
              : filtered.indexOf(history[historyIndexRef.current]);
          const next = isUp ? idx + 1 : idx - 1;

          if (next >= 0 && next < filtered.length) {
            setValue(filtered[next]);
            historyIndexRef.current = history.indexOf(filtered[next]);
          } else if (!isUp) {
            // Past newest match — restore typed prefix
            setValue(searchPrefixRef.current);
            historyIndexRef.current = -1;
          }
        }
      },
      [
        submit,
        onSend,
        history,
        value,
        connected,
        onReconnect,
        skipHistory,
        passwordMode,
        recentLinesRef,
      ]
    );

    return (
      <div
        ref={lineRef}
        data-help-id="command-input"
        className={cn(
          'flex items-start px-2.5 py-0.5 border-t border-border-subtle transition-colors duration-200',
          actionBlocked && 'bg-amber/[0.07]'
        )}
      >
        {/* Prompt / line count. While commands wait a pause sign stands in its
            place, no wider, so what is typed stays where it is. */}
        <button
          type="button"
          onClick={toggleHistory}
          disabled={passwordMode}
          title="Your commands (Ctrl+H)"
          className={cn(
            'relative font-mono text-[13px] pt-[5px] pr-2 pl-1 leading-[20px] transition-colors duration-300 ease-in-out text-right cursor-pointer rounded hover:bg-white/5',
            !connected && 'text-text-disabled',
            isMultiLine ? 'min-w-[28px]' : 'min-w-0'
          )}
          style={connected ? { color: promptColor } : undefined}
        >
          {isMultiLine && <span className="text-comment">{lineCount}</span>}
          <span className={actionBlocked ? 'invisible' : undefined}>{promptChar}</span>
          {actionBlocked && (
            <span
              data-paused
              className="absolute right-[7px] top-[10px] flex gap-[3px]"
              style={{ color: CHIP_ACCENT.blocked }}
            >
              <i className="w-[3px] h-[11px] rounded-[1px] bg-current" />
              <i className="w-[3px] h-[11px] rounded-[1px] bg-current" />
            </span>
          )}
        </button>

        <textarea
          ref={setRefs}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            // Editing ends any history browse, so the next Up searches by
            // what's typed now instead of continuing the old search.
            historyIndexRef.current = -1;
            searchPrefixRef.current = '';
          }}
          onKeyDown={handleKeyDown}
          readOnly={!connected}
          rows={1}
          placeholder={connected ? '' : 'Press Enter to connect'}
          spellCheck={false}
          className={cn(
            'flex-1 bg-transparent border-none py-[5px] px-0 text-text-primary font-mono text-sm',
            'leading-[20px] outline-none resize-none overflow-hidden',
            'min-h-[20px] max-h-[160px]',
            passwordMode ? 'caret-purple password-mask' : 'caret-cyan'
          )}
        />

        <BlockedInfo />

        {historyOver && (
          <HistoryPanel
            history={history}
            pinned={pinnedCommands}
            over={historyOver}
            onClose={closeHistory}
            onPick={(command) => {
              setValue(command);
              pendingCursorRef.current = command.length;
              closeHistory();
            }}
            onSend={(command) => {
              void sendLines(command);
              closeHistory();
            }}
            onPin={onTogglePinned}
            onRemove={(command) => {
              const next = history.filter((h) => h !== command);
              setHistory(next);
              onHistoryChange?.(next);
            }}
          />
        )}
      </div>
    );
  }
);

export const CommandInput = memo(CommandInputBase);
