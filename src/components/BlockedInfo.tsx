import { useState } from 'react';
import { useCommandInputContext } from '../contexts/CommandInputContext';
import { CHIP_ACCENT } from '../lib/accents';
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
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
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
        onClick={(e) => count > 0 && setAt({ x: e.clientX, y: e.clientY })}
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
          x={at.x}
          y={at.y}
          onClose={() => setAt(null)}
          className="bg-bg-primary border border-border rounded-lg shadow-lg py-1 w-[260px] text-[11px]"
        >
          <div className="px-3 py-1 text-text-muted">
            {count} waiting: {label}
          </div>
          <div className="max-h-[240px] overflow-y-auto">
            {actionQueue.map((command, i) => (
              <div
                key={i}
                className="group flex items-center gap-2 px-3 py-0.5 text-[11px] font-mono hover:bg-bg-secondary/60"
              >
                <span className="shrink-0 w-5 text-right text-text-dim tabular-nums">{i + 1}</span>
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
            className={menuItemClass}
          >
            Send them all now
          </button>
          <button
            type="button"
            onClick={() => {
              onClearQueue();
              setAt(null);
            }}
            className={menuItemClass}
          >
            Drop them all
          </button>
        </PopoverMenu>
      )}
    </>
  );
}
