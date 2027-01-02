/** What runs by itself on the computer: a small button at the end of the quick
 *  buttons, and the list it opens, where each can be stopped */

import { useEffect, useState } from 'react';
import { TimerIcon } from '../components/icons';
import { useSecondTick } from '../hooks/useSecondTick';
import type { PhoneRunning } from '../lib/companion';
import { cn } from '../lib/cn';
import { formatCountdown } from '../lib/panelUtils';
import { link, useTold } from './link';
import { buzz } from './typing';

/** More dots than this say no more */
const DOTS = 3;
/** Without an answer for so long, a button can be tapped again */
const ANSWER_MS = 3000;

const Dot = ({ color }: { color: string }) => (
  <span
    className="chip-dot"
    style={{ '--chip-color': color } as React.CSSProperties}
    aria-hidden="true"
  />
);

/** Of one thing its progress, of more how many; of clocks alone only a sign */
export function RunningButton({
  running,
  wide,
  open,
  onOpen,
}: {
  running: PhoneRunning[];
  wide: boolean;
  open: boolean;
  onOpen: () => void;
}) {
  if (running.length === 0) return null;
  const started = running.filter((r) => !r.scheduled);
  const [one] = started;
  const progress = one && (one.detail || (one.count > 0 ? `x${one.count}` : ''));
  const label =
    started.length === 0
      ? String(running.length)
      : started.length > 1
        ? String(started.length)
        : wide
          ? `${one.name} ${progress}`.trim()
          : progress || one.name;
  return (
    <button
      id="running-btn"
      aria-label={`Running: ${(started.length ? started : running).map((r) => r.name).join(', ')}`}
      aria-expanded={open}
      // (The cursor stays on the line, and so the keyboard as it is)
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        buzz();
        onOpen();
      }}
      className={cn(
        'ph-key h-[34px] px-[11px] gap-1.5 text-[12px] whitespace-nowrap shrink-0 rounded-[7px]',
        started.length === 0 && 'text-text-label',
        open && 'bg-white/10'
      )}
    >
      {started.length === 0 ? (
        <TimerIcon size={13} />
      ) : (
        started.slice(0, DOTS).map((r) => <Dot key={r.id} color={r.color} />)
      )}
      <span className="max-w-[160px] truncate tabular-nums">{label}</span>
    </button>
  );
}

function Row({ thing: r, at }: { thing: PhoneRunning; at: number }) {
  useSecondTick(r.leftMs !== null);
  const [asked, setAsked] = useState(false);
  // (Changing goes on from one mode to the next: it is told anew each time)
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), ANSWER_MS);
    return () => clearTimeout(timer);
  }, [asked]);
  useEffect(() => setAsked(false), [r.about]);
  const beside = [
    r.leftMs !== null && formatCountdown(r.leftMs - (Date.now() - at)),
    r.count > 0 && `x${r.count}`,
  ].filter(Boolean);
  return (
    <div data-running={r.id} className="flex items-center gap-2.5 pl-3.5 pr-2 min-h-12">
      {r.scheduled ? (
        <span className="shrink-0 -ml-[3px]" style={{ color: r.color }}>
          <TimerIcon size={12} />
        </span>
      ) : (
        <Dot color={r.color} />
      )}
      <span className="flex-1 min-w-0 py-1.5 text-[13px] leading-tight break-words">{r.about}</span>
      {beside.length > 0 && (
        <span className="shrink-0 text-[12px] text-text-label tabular-nums">
          {beside.join(' ')}
        </span>
      )}
      <button
        disabled={asked}
        aria-label={r.actWords}
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          buzz(15);
          if (link.ask({ do: 'running', id: r.id })) setAsked(true);
          else link.refuse();
        }}
        className={cn(
          'ph-key shrink-0 w-[68px] h-10 rounded-[7px] text-[13px]',
          r.act === 'Stop' && 'text-[#f08a80]',
          asked && 'opacity-40'
        )}
      >
        {r.act}
      </button>
    </div>
  );
}

export function RunningList({ onClose }: { onClose: () => void }) {
  const { running, runningAt } = useTold('running', 'runningAt');
  // What you started comes first here: that is what one is in a hurry to stop
  const list = [...running.filter((r) => !r.scheduled), ...running.filter((r) => r.scheduled)];
  const none = list.length === 0;
  useEffect(() => {
    if (none) onClose();
  }, [none, onClose]);
  return (
    <>
      <div data-stay className="fixed inset-0 z-10" onClick={onClose} />
      <div
        id="running"
        data-stay
        className="absolute z-20 right-0 bottom-full mb-1 w-full max-w-[420px] max-h-[50vh] overflow-y-auto overscroll-contain rounded-lg bg-[#161616] border border-[#333] py-1"
      >
        {list.map((r) => (
          <Row key={r.id} thing={r} at={runningAt} />
        ))}
      </div>
    </>
  );
}
