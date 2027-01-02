import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '../lib/cn';
import { findCommands } from '../lib/commandSearch';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { PinIcon, PlayIcon, SearchIcon } from './icons';
import { PopoverMenu } from './PopoverMenu';

/** Every row is this high, and the list this at most (the classes say so too) */
const ROW_PX = 22;
const LIST_PX = 270;
/** The list's space above its first row */
const LIST_PAD_PX = 4;
/** Rows kept on the page above and below those in sight: a quick turn of the wheel stays within them */
const SPARE_ROWS = 40;

interface HistoryPanelProps {
  /** Newest first */
  history: readonly string[];
  pinned: readonly string[];
  /** The command line it opens over */
  over: DOMRect;
  /** Put it on the command line */
  onPick: (command: string) => void;
  onSend: (command: string) => void;
  onPin: (command: string) => void;
  onRemove: (command: string) => void;
  onClose: () => void;
}

/**
 * What was typed before, over the command line: pinned commands on top, then
 * the rest with the newest at the bottom, next to the search. The keys work as
 * on the line itself: Up goes back in time, Enter puts one on the line.
 */
export function HistoryPanel({
  history,
  pinned,
  over,
  onPick,
  onSend,
  onPin,
  onRemove,
  onClose,
}: HistoryPanelProps) {
  const [query, setQuery] = useState('');
  // Rows from top to bottom, as they are drawn
  const { top, rest } = useMemo(() => {
    const isPinned = new Set(pinned);
    return {
      top: findCommands(pinned, query),
      rest: findCommands(
        history.filter((c) => !isPinned.has(c)),
        query
      ).reverse(),
    };
  }, [history, pinned, query]);
  const rows = [...top, ...rest];
  const [chosen, setChosen] = useState<string | null>(null);
  const at = chosen === null ? -1 : rows.indexOf(chosen);
  const current = at >= 0 ? at : rows.length - 1;

  // Thousands of commands are kept, so only the rows near the ones in sight are
  // on the page. How far down the list is scrolled, to ten rows; Infinity: the end
  const [scrolled, setScrolled] = useState(Infinity);
  const inSight = Math.ceil(LIST_PX / ROW_PX);
  const firstInSight = Math.min(Math.floor(scrolled / ROW_PX), rest.length - inSight);
  const from = Math.max(0, firstInSight - SPARE_ROWS);
  const to = Math.min(rest.length, from + inSight + 2 * SPARE_ROWS);

  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLDivElement>(null);
  // Opened, and after each search: at the newest
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [query]);

  const move = (by: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, current + by));
    if (rows[next] === undefined) return;
    setChosen(rows[next]);
    if (next < top.length) {
      requestAnimationFrame(() => currentRef.current?.scrollIntoView({ block: 'nearest' }));
      return;
    }
    // (It may not be on the page yet)
    const list = listRef.current;
    if (!list) return;
    const y = LIST_PAD_PX + (next - top.length) * ROW_PX;
    if (y < list.scrollTop) list.scrollTop = y;
    else if (y + ROW_PX > list.scrollTop + list.clientHeight)
      list.scrollTop = y + ROW_PX - list.clientHeight;
  };

  const row = (command: string, i: number) => {
    const isPinned = i < top.length;
    return (
      <div
        key={command}
        ref={i === current ? currentRef : undefined}
        data-command
        onClick={() => onPick(command)}
        title={`${command}\nClick to put it on the command line`}
        className={cn(
          'group flex items-center gap-1.5 h-[22px] px-2.5 text-[12px] font-mono cursor-pointer',
          i === current ? 'bg-white/10 text-text-primary' : 'text-text-label hover:bg-white/5'
        )}
      >
        <span className="flex-1 min-w-0 truncate">{command.replace(/\s*\n\s*/g, ' ↵ ')}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSend(command);
          }}
          title="Send it now"
          aria-label="Send it now"
          className="hidden group-hover:flex shrink-0 w-5 h-5 items-center justify-center text-text-dim hover:text-green cursor-pointer"
        >
          <PlayIcon size={10} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPin(command);
          }}
          title={isPinned ? 'Unpin' : 'Pin it to the top'}
          aria-label={isPinned ? 'Unpin' : 'Pin it to the top'}
          className={cn(
            'shrink-0 w-5 h-5 items-center justify-center cursor-pointer',
            isPinned
              ? 'flex text-amber'
              : 'hidden group-hover:flex text-text-dim hover:text-text-primary'
          )}
        >
          <PinIcon size={11} />
        </button>
        {!isPinned && (
          <ConfirmDeleteButton
            onDelete={() => onRemove(command)}
            title="Remove from the history"
            size={11}
          />
        )}
      </div>
    );
  };

  // A click on a row's buttons leaves the cursor in the search
  const keepCursor = (e: React.MouseEvent) => e.preventDefault();

  return (
    <PopoverMenu
      x={over.left}
      y={over.top}
      onClose={onClose}
      className="flex flex-col bg-bg-primary border border-border rounded-lg shadow-lg overflow-hidden"
      // Its foot stays on the line's top edge, however long the list is
      style={{
        left: over.left,
        top: 'auto',
        bottom: window.innerHeight - over.top + 4,
        width: Math.min(640, over.width),
      }}
    >
      {top.length > 0 && (
        <div
          onMouseDown={keepCursor}
          className="shrink-0 max-h-[112px] overflow-y-auto py-1 border-b border-border-dim"
        >
          {top.map((command, i) => row(command, i))}
        </div>
      )}
      <div
        ref={listRef}
        onMouseDown={keepCursor}
        onScroll={(e) => {
          const step = 10 * ROW_PX;
          const at = Math.floor(e.currentTarget.scrollTop / step) * step;
          // At once: a leap with the scrollbar would show an empty list for a moment
          flushSync(() => setScrolled(at));
        }}
        className="max-h-[270px] overflow-y-auto py-1"
      >
        <div style={{ height: from * ROW_PX }} />
        {rest.slice(from, to).map((command, i) => row(command, top.length + from + i))}
        <div style={{ height: (rest.length - to) * ROW_PX }} />
        {rows.length === 0 && (
          <div className="px-2.5 py-1 text-[12px] text-text-dim">
            {query ? 'No command with that in it' : 'Commands you type show up here'}
          </div>
        )}
      </div>
      <label className="shrink-0 flex items-center gap-2 h-[30px] px-2.5 border-t border-border-dim text-text-dim">
        <SearchIcon size={11} />
        <input
          autoFocus
          value={query}
          placeholder="Search your commands"
          title="Enter puts the marked one on the command line, Ctrl+Enter sends it"
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setChosen(null);
            setScrolled(Infinity);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') move(-1);
            else if (e.key === 'ArrowDown') move(1);
            else if (e.key === 'PageUp') move(-10);
            else if (e.key === 'PageDown') move(10);
            else if (e.key === 'Enter') {
              const command = rows[current];
              if (command !== undefined) (e.ctrlKey ? onSend : onPick)(command);
            } else return;
            e.preventDefault();
            e.stopPropagation();
          }}
          className="flex-1 min-w-0 bg-transparent outline-none text-[12px] font-mono text-text-primary placeholder:text-text-dim"
        />
      </label>
    </PopoverMenu>
  );
}
