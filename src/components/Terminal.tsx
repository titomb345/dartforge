import { memo, useEffect, useRef, useState, useCallback } from 'react';
import { Terminal as XTerm, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { getStartupSplash } from '../lib/splash';
import { rawWrite, screenTextWidth } from '../lib/terminalUtils';
import { formatLineTime, lineTimeWidth, visibleLineTimes } from '../lib/lineTimes';
import type { DisplaySettings } from '../hooks/useThemeColors';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';

/** Read terminal buffer lines and copy to clipboard. visibleOnly=true copies viewport only. */
function copyBufferLines(term: XTerm | null, visibleOnly: boolean): void {
  if (!term) return;
  const buf = term.buffer.active;
  const count = visibleOnly ? term.rows : buf.baseY + term.rows;
  const startRow = visibleOnly ? buf.viewportY : 0;
  const lines: string[] = [];
  for (let i = 0; i < count; i++) {
    const line = buf.getLine(startRow + i);
    if (line) lines.push(line.translateToString(true));
  }
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  navigator.clipboard.writeText(lines.join('\n'));
}

interface TerminalProps {
  terminalRef: React.MutableRefObject<XTerm | null>;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  theme: ITheme;
  display: DisplaySettings;
  onUpdateDisplay: <K extends keyof DisplaySettings>(key: K, value: DisplaySettings[K]) => void;
  onAddToTrigger?: (selectedText: string) => void;
  onGagLine?: (selectedText: string) => void;
  onOpenInNotes?: (text: string) => void;
  onScreenshot?: () => void;
}

interface CtxMenuState {
  x: number;
  y: number;
  selectedText: string;
  /** The line text under the right-click cursor */
  clickedLine: string;
}

/** What the line-time column shows: one time per row in view, and the
 *  screen's cell size and top edge to line them up with the text */
interface TimeColumn {
  times: (number | null)[];
  cellW: number;
  cellH: number;
  top: number;
  /** Where the text starts, inside the screen's padding */
  left: number;
}

function sameTimeColumn(a: TimeColumn, b: TimeColumn): boolean {
  if (a.cellW !== b.cellW || a.cellH !== b.cellH || a.top !== b.top || a.left !== b.left) {
    return false;
  }
  if (a.times.length !== b.times.length) return false;
  return a.times.every((t, i) => t === b.times[i]);
}

/** How long the line-time column takes to slide in or out */
const MANY_LINES = 20_000;
const TIME_SLIDE = 'transform 150ms ease-out';

function TerminalContextMenu({
  x,
  y,
  selectedText,
  clickedLine,
  onCopy,
  onCopyLine,
  onCopyVisible,
  onCopyAll,
  fontSize,
  onFontSize,
  onScrollToBottom,
  onClearTerminal,
  onSearch,
  timesPinned,
  onToggleTimes,
  onAddToTrigger,
  onGagLine,
  onOpenInNotes,
  onScreenshot,
  onDismiss,
}: {
  x: number;
  y: number;
  selectedText: string;
  clickedLine: string;
  onCopy: () => void;
  onCopyLine: () => void;
  onCopyVisible: () => void;
  onCopyAll: () => void;
  fontSize: number;
  onFontSize: (delta: number) => void;
  onScrollToBottom: () => void;
  onClearTerminal: () => void;
  onSearch: () => void;
  timesPinned: boolean;
  onToggleTimes: () => void;
  onAddToTrigger?: (text: string) => void;
  onGagLine?: (text: string) => void;
  onOpenInNotes?: (text: string) => void;
  onScreenshot?: () => void;
  onDismiss: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });

  // Clamp to viewport edges after first render
  useEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const clampedX = Math.min(x, window.innerWidth - rect.width - 4);
    const clampedY = Math.min(y, window.innerHeight - rect.height - 4);
    setPos({ x: Math.max(4, clampedX), y: Math.max(4, clampedY) });
  }, [x, y]);

  // Dismiss on click outside
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onDismiss();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onDismiss]);

  // Dismiss on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onDismiss]);

  const hasSel = selectedText.length > 0;
  const itemClass = 'w-full px-3 py-1.5 text-[11px] text-left transition-colors cursor-pointer';
  const activeClass = `${itemClass} text-text-label hover:bg-bg-secondary/60`;
  const dimClass = `${itemClass} text-text-dim/40 cursor-default`;

  return (
    <div
      ref={menuRef}
      className="fixed bg-bg-primary border border-border rounded shadow-lg z-[200] py-1 min-w-[160px]"
      style={{ left: pos.x, top: pos.y }}
    >
      <button
        onClick={() => {
          if (hasSel) onCopy();
        }}
        className={hasSel ? activeClass : dimClass}
      >
        Copy Selected
      </button>
      <button
        onClick={() => {
          if (clickedLine) onCopyLine();
        }}
        className={clickedLine ? activeClass : dimClass}
      >
        Copy Line
      </button>
      <button onClick={onCopyVisible} className={activeClass}>
        Copy Visible
      </button>
      <button onClick={onCopyAll} className={activeClass}>
        Copy All
      </button>
      {(clickedLine || onOpenInNotes) && (onAddToTrigger || onGagLine || onOpenInNotes) && (
        <div className="h-px bg-border-dim mx-1.5 my-0.5" />
      )}
      {clickedLine && onAddToTrigger && (
        <button onClick={() => onAddToTrigger(clickedLine)} className={activeClass}>
          Add Line to Trigger
        </button>
      )}
      {clickedLine && onGagLine && (
        <button onClick={() => onGagLine(clickedLine)} className={activeClass}>
          Gag Line
        </button>
      )}
      {onOpenInNotes && (
        <button
          onClick={() => {
            if (hasSel) onOpenInNotes(selectedText);
          }}
          className={hasSel ? activeClass : dimClass}
        >
          Save Selected to Notes
        </button>
      )}
      <div className="h-px bg-border-dim mx-1.5 my-0.5" />
      <button onClick={onSearch} className={activeClass}>
        Search
      </button>
      <button onClick={onScrollToBottom} className={activeClass}>
        Scroll to Bottom
      </button>
      <button
        onClick={onToggleTimes}
        className={`${activeClass} flex items-center justify-between gap-3`}
      >
        <span>{timesPinned ? 'Hide Line Times' : 'Show Line Times'}</span>
        <span className="text-[10px] text-text-dim">hold Alt+W</span>
      </button>
      <button onClick={onClearTerminal} className={activeClass}>
        Clear Terminal
      </button>
      {onScreenshot && (
        <button
          onClick={() => {
            onScreenshot();
            onDismiss();
          }}
          className={activeClass}
        >
          Screenshot to Clipboard
        </button>
      )}
      <div className="h-px bg-border-dim mx-1.5 my-0.5" />
      <div className="flex items-center justify-between px-3 py-1">
        <span className="text-[11px] text-text-dim">Font</span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onFontSize(-1)}
            disabled={fontSize <= 8}
            className="w-[20px] h-[20px] flex items-center justify-center rounded text-[11px] font-mono text-text-label hover:bg-bg-secondary/60 cursor-pointer disabled:text-text-dim/30 disabled:cursor-default transition-colors"
            title="Decrease font size (Ctrl+-)"
          >
            -
          </button>
          <span className="text-[11px] font-mono text-text-label w-[20px] text-center tabular-nums">
            {fontSize}
          </span>
          <button
            onClick={() => onFontSize(1)}
            disabled={fontSize >= 28}
            className="w-[20px] h-[20px] flex items-center justify-center rounded text-[11px] font-mono text-text-label hover:bg-bg-secondary/60 cursor-pointer disabled:text-text-dim/30 disabled:cursor-default transition-colors"
            title="Increase font size (Ctrl++)"
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}

export const Terminal = memo(function Terminal({
  terminalRef,
  inputRef,
  theme,
  display,
  onUpdateDisplay,
  onAddToTrigger,
  onGagLine,
  onOpenInNotes,
  onScreenshot,
}: TerminalProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const onScreenshotRef = useRef(onScreenshot);
  onScreenshotRef.current = onScreenshot;
  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<CtxMenuState | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { terminalScrollback, timestampFormat } = useAppSettingsContext();
  // Line times: shown while Alt+W is held, or kept on from the right-click menu
  const [timesHeld, setTimesHeld] = useState(false);
  const [timesPinned, setTimesPinned] = useState(false);
  const [timeColumn, setTimeColumn] = useState<TimeColumn>({
    times: [],
    cellW: 0,
    cellH: 0,
    top: 0,
    left: 0,
  });
  const showTimes = timesHeld || timesPinned;
  // (The settings are read after the screen is made)
  useEffect(() => {
    if (terminalRef.current) terminalRef.current.options.scrollback = terminalScrollback;
  }, [terminalScrollback, terminalRef]);

  useEffect(() => {
    if (!innerRef.current) return;

    const term = new XTerm({
      theme,
      fontFamily: `'${display.fontFamily}', monospace`,
      fontSize: display.fontSize,
      scrollback: terminalScrollback,
      disableStdin: true,
      cursorBlink: false,
      cursorInactiveStyle: 'none',
      convertEol: true,
    });

    const fitAddon = new FitAddon();
    const webLinksAddon = new WebLinksAddon();
    const searchAddon = new SearchAddon();

    term.loadAddon(fitAddon);
    term.loadAddon(webLinksAddon);
    term.loadAddon(searchAddon);
    term.open(innerRef.current);

    // Hide cursor but keep helper textarea functional for clipboard
    const style = document.createElement('style');
    style.textContent = `
      .xterm-cursor-layer { display: none !important; }
      .xterm-helper-textarea { opacity: 0; position: absolute; pointer-events: none; }
      .xterm .xterm-cursor { display: none !important; }
      .xterm .xterm-cursor-block { display: none !important; }
      .xterm .xterm-cursor-outline { display: none !important; }
      .xterm .xterm-cursor-bar { display: none !important; }
      .xterm .xterm-cursor-underline { display: none !important; }
      /* xterm shows its scrollbar at every new line. Here it shows while
         scrolled back, or with the pointer over it */
      [data-at-bottom] .xterm-scrollable-element > .scrollbar.vertical:not(:hover) {
        opacity: 0 !important;
        transition: none !important;
      }
    `;
    innerRef.current.appendChild(style);

    // Initial fit + startup splash
    requestAnimationFrame(() => {
      fitAddon.fit();
      rawWrite(term, getStartupSplash(screenTextWidth(term)));
    });

    // Preserve terminal selection text when data arrives (writes can clear it)
    let lastSelection = '';
    const selDisposable = term.onSelectionChange(() => {
      const sel = term.getSelection();
      if (sel) lastSelection = sel;
    });

    // Ctrl+C to copy terminal selection
    const handleKeyboard = (e: KeyboardEvent) => {
      // Hold Alt+W to slide in line times (a user macro on Alt+W wins:
      // macros run first and stop the key)
      if (e.altKey && e.code === 'KeyW' && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
        e.preventDefault();
        setTimesHeld(true);
        return;
      }
      if (e.ctrlKey && e.key === 'c') {
        const sel = term.getSelection() || lastSelection;
        if (sel) {
          navigator.clipboard.writeText(sel);
          term.clearSelection();
          lastSelection = '';
        }
        return;
      }
      if (e.ctrlKey && e.shiftKey && e.key === 'S') {
        e.preventDefault();
        onScreenshotRef.current?.();
        return;
      }
      if (e.ctrlKey && e.key === 'f') {
        e.preventDefault();
        setSearchOpen((prev) => {
          if (prev) {
            setSearchQuery('');
            searchAddonRef.current?.clearDecorations();
            inputRef.current?.focus();
            return false;
          }
          return true;
        });
        return;
      }
      const setFontSize = (size: number) => {
        const clamped = Math.max(8, Math.min(28, size));
        term.options.fontSize = clamped;
        onUpdateDisplay('fontSize', clamped);
        fitAddon.fit();
      };
      if (e.ctrlKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setFontSize((term.options.fontSize || 14) + 1);
      } else if (e.ctrlKey && e.key === '-') {
        e.preventDefault();
        setFontSize((term.options.fontSize || 14) - 1);
      } else if (e.ctrlKey && e.key === '0') {
        e.preventDefault();
        setFontSize(14);
      }
    };
    window.addEventListener('keydown', handleKeyboard);

    terminalRef.current = term;
    fitAddonRef.current = fitAddon;
    searchAddonRef.current = searchAddon;

    // (Breaking the lines anew takes half a second with 150,000 of them, so
    // with many it is done once, when a drag rests)
    let rest: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(() => {
      clearTimeout(rest);
      if (term.buffer.normal.length > MANY_LINES) rest = setTimeout(() => fitAddon.fit(), 200);
      else requestAnimationFrame(() => fitAddon.fit());
    });
    observer.observe(innerRef.current);

    // Right-click context menu
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      const sel = term.getSelection();
      // Determine which terminal row was clicked
      let clickedLine = '';
      const screenEl = (term.element ?? innerRef.current)?.querySelector(
        '.xterm-screen'
      ) as HTMLElement | null;
      if (screenEl) {
        const rect = screenEl.getBoundingClientRect();
        const cellHeight = rect.height / term.rows;
        const row = Math.max(
          0,
          Math.min(term.rows - 1, Math.floor((e.clientY - rect.top) / cellHeight))
        );
        const buf = term.buffer.active;
        const line = buf.getLine(buf.viewportY + row);
        if (line) clickedLine = line.translateToString(true).trimEnd();
      }
      setCtxMenu({ x: e.clientX, y: e.clientY, selectedText: sel, clickedLine });
    };
    innerRef.current.addEventListener('contextmenu', handleContextMenu);

    // Track whether user has scrolled up from the bottom
    const checkScrollPosition = () => {
      const buffer = term.buffer.active;
      setIsScrolledUp(buffer.baseY - buffer.viewportY > 0);
    };
    const scrollDisposable = term.onScroll(checkScrollPosition);
    const writeDisposable = term.onWriteParsed(checkScrollPosition);

    const innerEl = innerRef.current;
    return () => {
      window.removeEventListener('keydown', handleKeyboard);
      innerEl?.removeEventListener('contextmenu', handleContextMenu);
      observer.disconnect();
      clearTimeout(rest);
      selDisposable.dispose();
      scrollDisposable.dispose();
      writeDisposable.dispose();
      term.dispose();
      terminalRef.current = null;
    };
  }, [terminalRef]); // eslint-disable-line react-hooks/exhaustive-deps

  // Apply theme changes live
  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.options.theme = theme;
    }
  }, [theme, terminalRef]);

  // Apply display setting changes live
  useEffect(() => {
    const term = terminalRef.current;
    if (!term) return;
    term.options.fontFamily = `'${display.fontFamily}', monospace`;
    term.options.fontSize = display.fontSize;
    fitAddonRef.current?.fit();
  }, [display.fontFamily, display.fontSize, terminalRef]);

  // Focus search input when opened
  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  // Line times slide away when W or Alt comes up, or when the window loses
  // focus mid-hold (Alt+Tab would otherwise leave them stuck out)
  useEffect(() => {
    const release = (e: KeyboardEvent) => {
      if (e.code === 'KeyW' || e.key === 'Alt') setTimesHeld(false);
    };
    const blur = () => setTimesHeld(false);
    window.addEventListener('keyup', release);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keyup', release);
      window.removeEventListener('blur', blur);
    };
  }, []);

  // While line times show, follow the screen: new output, scrolling, resizing
  useEffect(() => {
    const term = terminalRef.current;
    if (!showTimes || !term) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const screen = term.element?.querySelector('.xterm-screen') as HTMLElement | null;
      const outer = outerRef.current;
      if (!screen || !outer) return;
      const rect = screen.getBoundingClientRect();
      const next: TimeColumn = {
        times: visibleLineTimes(term),
        cellW: rect.width / term.cols,
        cellH: rect.height / term.rows,
        top: rect.top - outer.getBoundingClientRect().top,
        left: innerRef.current?.offsetLeft ?? 0,
      };
      setTimeColumn((prev) => (sameTimeColumn(prev, next) ? prev : next));
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    queue();
    const subs = [term.onRender(queue), term.onScroll(queue), term.onResize(queue)];
    return () => {
      if (frame) cancelAnimationFrame(frame);
      subs.forEach((s) => s.dispose());
    };
  }, [showTimes, terminalRef]);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchQuery('');
    searchAddonRef.current?.clearDecorations();
    inputRef.current?.focus();
  }, [inputRef]);

  const searchNext = useCallback(() => {
    if (searchQuery) searchAddonRef.current?.findNext(searchQuery);
  }, [searchQuery]);

  const searchPrev = useCallback(() => {
    if (searchQuery) searchAddonRef.current?.findPrevious(searchQuery);
  }, [searchQuery]);

  // The time column: the time, a space, the divider, a space, then the text
  const hour12 = timestampFormat === '12h';
  const timeChars = lineTimeWidth(hour12);
  const timeShift = (timeChars + 2) * timeColumn.cellW;
  const timeStripWidth = timeColumn.left + (timeChars + 1) * timeColumn.cellW;

  // Click terminal → focus command input (but not if selecting text)
  const handleClick = () => {
    const sel = window.getSelection();
    if (sel && sel.toString().length > 0) return;
    inputRef.current?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={outerRef}
      onClick={handleClick}
      className="relative flex-1 bg-black px-4 py-3 overflow-hidden cursor-default"
    >
      {/* The text slides right to make room for the line times. A transform,
          not a narrower screen, so long lines don't re-wrap while you look */}
      <div
        ref={innerRef}
        data-at-bottom={isScrolledUp ? undefined : ''}
        className="w-full h-full overflow-hidden"
        style={{
          transform: showTimes && timeShift > 0 ? `translateX(${timeShift}px)` : undefined,
          transition: TIME_SLIDE,
        }}
      />

      {/* Line times, one per row in view */}
      <div
        aria-hidden
        className="absolute left-0 top-0 bottom-0 z-[5] overflow-hidden pointer-events-none"
        style={{
          width: timeStripWidth,
          transform: showTimes && timeShift > 0 ? 'translateX(0)' : 'translateX(-100%)',
          transition: TIME_SLIDE,
          background: '#121212',
          borderRight: '1px solid rgba(255, 255, 255, 0.12)',
        }}
      >
        <div
          className="whitespace-pre"
          style={{
            marginTop: timeColumn.top,
            paddingLeft: timeColumn.left,
            fontFamily: `'${display.fontFamily}', monospace`,
            fontSize: display.fontSize,
            lineHeight: `${timeColumn.cellH}px`,
            color: '#ffffff',
          }}
        >
          {timeColumn.times.map((t, i) => (
            <div key={i} style={{ height: timeColumn.cellH }}>
              {t === null ? ' ' : formatLineTime(t, hour12)}
            </div>
          ))}
        </div>
      </div>

      {/* Search bar */}
      {searchOpen && (
        <div className="absolute top-2 right-4 z-20 flex items-center gap-1 bg-bg-primary border border-border rounded shadow-lg px-2 py-1">
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (e.target.value) searchAddonRef.current?.findNext(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (e.shiftKey) searchPrev();
                else searchNext();
              }
              if (e.key === 'Escape') closeSearch();
            }}
            placeholder="Search..."
            className="bg-transparent border-none outline-none text-[11px] text-text-primary w-[160px] placeholder:text-text-dim/50"
          />
          <button
            onClick={searchPrev}
            className="w-[20px] h-[20px] flex items-center justify-center rounded text-text-dim hover:text-text-label hover:bg-bg-secondary/60 cursor-pointer transition-colors text-[10px]"
            title="Previous (Shift+Enter)"
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="18 15 12 9 6 15" />
            </svg>
          </button>
          <button
            onClick={searchNext}
            className="w-[20px] h-[20px] flex items-center justify-center rounded text-text-dim hover:text-text-label hover:bg-bg-secondary/60 cursor-pointer transition-colors text-[10px]"
            title="Next (Enter)"
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
          <button
            onClick={closeSearch}
            className="w-[20px] h-[20px] flex items-center justify-center rounded text-text-dim hover:text-text-label hover:bg-bg-secondary/60 cursor-pointer transition-colors text-[11px]"
            title="Close (Esc)"
          >
            ×
          </button>
        </div>
      )}

      {/* Context menu */}
      {ctxMenu && (
        <TerminalContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          selectedText={ctxMenu.selectedText}
          clickedLine={ctxMenu.clickedLine}
          onCopy={() => {
            if (ctxMenu.selectedText) navigator.clipboard.writeText(ctxMenu.selectedText);
            setCtxMenu(null);
          }}
          onCopyLine={() => {
            if (ctxMenu.clickedLine) navigator.clipboard.writeText(ctxMenu.clickedLine);
            setCtxMenu(null);
          }}
          onCopyVisible={() => {
            copyBufferLines(terminalRef.current, true);
            setCtxMenu(null);
          }}
          onCopyAll={() => {
            copyBufferLines(terminalRef.current, false);
            setCtxMenu(null);
          }}
          onAddToTrigger={
            onAddToTrigger
              ? (text) => {
                  onAddToTrigger(text);
                  setCtxMenu(null);
                }
              : undefined
          }
          onGagLine={
            onGagLine
              ? (text) => {
                  onGagLine(text);
                  setCtxMenu(null);
                }
              : undefined
          }
          onOpenInNotes={
            onOpenInNotes
              ? (text) => {
                  onOpenInNotes(text);
                  setCtxMenu(null);
                }
              : undefined
          }
          onScrollToBottom={() => {
            terminalRef.current?.scrollToBottom();
            setCtxMenu(null);
          }}
          onClearTerminal={() => {
            terminalRef.current?.clear();
            setCtxMenu(null);
          }}
          onSearch={() => {
            setCtxMenu(null);
            setSearchOpen(true);
          }}
          timesPinned={timesPinned}
          onToggleTimes={() => {
            setTimesPinned((v) => !v);
            setCtxMenu(null);
          }}
          fontSize={display.fontSize}
          onFontSize={(delta) => {
            const term = terminalRef.current;
            if (!term) return;
            const next = Math.max(8, Math.min(28, (term.options.fontSize || 14) + delta));
            term.options.fontSize = next;
            onUpdateDisplay('fontSize', next);
            fitAddonRef.current?.fit();
          }}
          onScreenshot={onScreenshot}
          onDismiss={() => setCtxMenu(null)}
        />
      )}

      {/* Scroll-to-bottom indicator */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          terminalRef.current?.scrollToBottom();
        }}
        className={`absolute bottom-4 right-8 z-10 flex items-center justify-center
          w-8 h-8 rounded-full
          bg-zinc-700/70 backdrop-blur-sm border border-zinc-600/40
          text-zinc-400 hover:text-zinc-100 hover:bg-zinc-600/80
          transition-all duration-200 ease-out cursor-pointer
          ${isScrolledUp ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 pointer-events-none'}`}
        title="Scroll to bottom"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
    </div>
  );
});
