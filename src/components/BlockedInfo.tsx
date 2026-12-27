import { useEffect, useState } from 'react';
import { useCommandInputContext } from '../contexts/CommandInputContext';
import { CHIP_ACCENT } from '../lib/accents';
import { cn } from '../lib/cn';
import { menuItemClass, menuLineClass } from './MenuButton';
import { PopoverMenu } from './PopoverMenu';

/** Named on the line itself; the rest is a count */
const SHOWN = 2;

/**
 * Why commands wait and which ones, at the right end of the command line.
 * However many there are it takes a third of the line at most: a click lists
 * them all, to drop some or send them.
 */
export function BlockedInfo() {
  const {
    actionBlocked,
    actionBlockLabel,
    actionQueue,
    onDropQueued,
    onClearQueue,
    onReleaseQueue,
  } = useCommandInputContext();
  /** Open over the command line, whose place this is */
  const [at, setAt] = useState<DOMRect | null>(null);
  // Nothing left to list: the next wait must not open it again by itself
  const empty = !actionBlocked || actionQueue.length === 0;
  useEffect(() => {
    if (empty) setAt(null);
  }, [empty]);
  if (!actionBlocked) return null;

  const label = actionBlockLabel ?? 'Blocked';
  const count = actionQueue.length;
  const more = count - SHOWN;
  return (
    <>
      <button
        type="button"
        data-blocked-info
        // (The typing line keeps the cursor)
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          const line = e.currentTarget.closest('[data-help-id="command-input"]');
          if (count > 0 && line) setAt(line.getBoundingClientRect());
        }}
        title={
          count > 0
            ? `${label}: ${count} waiting. Click for the list`
            : `${label}: commands you send now wait until it is over`
        }
        className="self-start flex items-center h-[30px] pl-3 pr-1 max-w-[36%] shrink-0 text-[11px] font-mono whitespace-nowrap cursor-pointer select-none"
      >
        {count > 0 && (
          <>
            <span className="text-text-muted">next:&nbsp;</span>
            <span className="truncate min-w-0 text-text-label">
              {actionQueue.slice(0, SHOWN).join(', ')}
            </span>
            {more > 0 && <span className="shrink-0 text-text-muted">&nbsp;+{more}</span>}
            <span aria-hidden className="shrink-0 w-px h-3 mx-2 bg-border" />
          </>
        )}
        <span className="shrink-0" style={{ color: CHIP_ACCENT.blocked }}>
          {label}
        </span>
      </button>
      {at && count > 0 && (
        <PopoverMenu
          x={at.right}
          y={at.top}
          onClose={() => setAt(null)}
          className="bg-bg-primary border border-border rounded-lg shadow-lg py-1 text-[11px]"
          // At the right end of the line, over the words that were clicked
          style={{
            left: 'auto',
            top: 'auto',
            right: window.innerWidth - at.right,
            bottom: window.innerHeight - at.top + 4,
            width: Math.min(360, at.width),
          }}
        >
          <div className="px-3 py-1 text-text-muted" onMouseDown={(e) => e.preventDefault()}>
            {count} waiting: {label}
          </div>
          {/* (The cursor stays on the command line) */}
          <div className="max-h-[240px] overflow-y-auto" onMouseDown={(e) => e.preventDefault()}>
            {actionQueue.map((command, i) => (
              <div
                key={i}
                className="group flex items-center gap-2 px-3 py-0.5 text-[11px] font-mono hover:bg-bg-secondary/60"
              >
                <span className="shrink-0 min-w-3 text-text-dim tabular-nums">{i + 1}</span>
                <span className="flex-1 min-w-0 truncate text-text-primary" title={command}>
                  {command}
                </span>
                <button
                  type="button"
                  onClick={() => onDropQueued(i, command)}
                  title="Take it out of the list"
                  aria-label={`Take "${command}" out of the list`}
                  className="chip-stop"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div className={menuLineClass} />
          <button
            type="button"
            onClick={() => {
              onReleaseQueue();
              setAt(null);
            }}
            title="Without waiting: this can interrupt what you are doing"
            className={cn(menuItemClass, 'px-3')}
          >
            Send them all now
          </button>
          <button
            type="button"
            onClick={() => {
              onClearQueue();
              setAt(null);
            }}
            className={cn(menuItemClass, 'px-3')}
          >
            Drop them all
          </button>
        </PopoverMenu>
      )}
    </>
  );
}
