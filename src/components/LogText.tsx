/**
 * A session log's text. The longest have some 150,000 lines, so only what is
 * in sight is on the page, in blocks; the strip at the right is the scroll
 * bar, with a mark where each improve, tell and find is.
 */

import {
  forwardRef,
  Fragment,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cn } from '../lib/cn';
import {
  cutAt,
  isSearched,
  minuteOf,
  newDay,
  rowsOf,
  type LineKind,
  type LogLine,
} from '../lib/logView';
import { FOUND_COLOR, LINE, TONE } from './AutomationParts';

const BLOCK = 60;
const ROW_PX = 18;
/** Blocks this far out of sight are on the page already */
const AHEAD_PX = 600;
export const TIME_PX = 74;
/** A click on the strip this near to a mark goes to it */
const MARK_REACH_PX = 5;

export const KIND_COLORS: Record<LineKind, string> = {
  text: '#c0bab0',
  typed: '#f5b041',
  improve: '#5fe08a',
  tell: '#c792ea',
  chat: '#8be9fd',
  need: '#ff6b61',
};

export interface LogTextHandle {
  /** To the line that is this one in the file, or the first after it */
  goTo: (at: number) => void;
  /** Home, End and the pages, from wherever the cursor is */
  press: (key: string) => boolean;
}

export function Marked({ text, pattern }: { text: string; pattern: RegExp | null }) {
  const parts = cutAt(text, pattern);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, n) =>
        n % 2 ? (
          <span key={n} style={{ background: '#5a4a1c', color: '#ffe9ae' }}>
            {part}
          </span>
        ) : (
          part
        )
      )}
    </>
  );
}

const Block = memo(function Block({
  lines,
  before,
  target,
  pattern,
}: {
  lines: readonly LogLine[];
  /** The stamp of the line above the block */
  before: string;
  target: number | null;
  pattern: RegExp | null;
}) {
  return (
    <>
      {lines.map((l, n) => {
        const above = n > 0 ? lines[n - 1].stamp : before;
        const minute = minuteOf(l.stamp);
        const day = newDay(l.stamp, above);
        return (
          <Fragment key={l.at}>
            {day && (
              <div
                className={cn('px-3 pt-2 select-none', TONE.mid)}
                style={{ paddingLeft: TIME_PX + 12 }}
              >
                {day}
              </div>
            )}
            <div
              data-at={l.at}
              title={l.stamp}
              className={cn(
                'flex px-3',
                l.kind === 'tell' && 'bg-[#c792ea]/10',
                l.at === target && 'bg-white/10'
              )}
            >
              <span
                style={{ width: TIME_PX }}
                className={cn('shrink-0 pr-3 text-right select-none', TONE.dim)}
              >
                {minute !== minuteOf(above) && minute}
              </span>
              <span
                className="flex-1 min-w-0 whitespace-pre-wrap break-words"
                style={{ color: KIND_COLORS[l.kind] }}
              >
                {l.kind === 'typed' && '> '}
                <Marked text={l.text} pattern={pattern} />
              </span>
            </div>
          </Fragment>
        );
      })}
    </>
  );
});

export const LogText = forwardRef<
  LogTextHandle,
  {
    /** Which log it is: with another filter it stays at its place */
    log: string;
    lines: readonly LogLine[];
    pattern: RegExp | null;
    target: number | null;
  }
>(({ log, lines, pattern, target }, ref) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ columns: 100, height: 600 });
  /** Heights of blocks that have been on the page */
  const measured = useRef(new Map<number, number>());
  const [tick, remeasured] = useState(0);
  const [top, setTop] = useState(0);
  /** To be brought into sight once it is on the page */
  const wanted = useRef<{ index: number; block: ScrollLogicalPosition; tries: number } | null>(
    null
  );
  /** The line at the top, as the player left it: not where a filter took it */
  const place = useRef<{ log: string; at: number }>({ log, at: 0 });
  const placed = useRef(0);
  /** The blocks a selection begins and ends in stay on the page: without them it is lost */
  const [held, setHeld] = useState<readonly number[]>([]);

  const blocks = useMemo(() => {
    const all: LogLine[][] = [];
    for (let n = 0; n < lines.length; n += BLOCK) all.push(lines.slice(n, n + BLOCK));
    measured.current = new Map();
    return all;
  }, [lines]);
  const guesses = useMemo(
    () =>
      blocks.map((b) =>
        b.reduce(
          (sum, l) => sum + rowsOf(l.text, size.columns - (l.kind === 'typed' ? 2 : 0)) * ROW_PX,
          0
        )
      ),
    [blocks, size.columns]
  );
  const tops: number[] = [0];
  blocks.forEach((_, n) => tops.push(tops[n] + (measured.current.get(n) ?? guesses[n])));
  const total = tops[blocks.length];

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const probe = document.createElement('span');
      probe.textContent = 'x'.repeat(100);
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
      el.append(probe);
      const letter = probe.getBoundingClientRect().width / 100 || 7;
      probe.remove();
      const columns = Math.floor((el.clientWidth - TIME_PX - 24) / letter);
      measured.current = new Map();
      setSize({ columns, height: el.clientHeight });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  /** The block at a height */
  const blockAt = (y: number) => {
    let low = 0;
    let high = blocks.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (tops[mid] <= y) low = mid;
      else high = mid - 1;
    }
    return low;
  };
  const first = blockAt(top - AHEAD_PX);
  const last = blockAt(top + size.height + AHEAD_PX);

  const onPage = blocks
    .map((_, n) => n)
    .filter((n) => (n >= first && n <= last) || held.includes(n));

  const placeView = useCallback(() => {
    const el = scrollRef.current;
    const view = viewRef.current;
    if (!el || !view) return;
    const all = Math.max(1, el.scrollHeight);
    view.style.top = `${(el.scrollTop / all) * 100}%`;
    view.style.height = `${Math.min(1, el.clientHeight / all) * 100}%`;
    view.style.visibility = el.scrollHeight > el.clientHeight + 1 ? '' : 'hidden';
  }, []);

  // (What was guessed is put right once it is on the page. The browser keeps
  // the text in sight where it is)
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let changed = false;
    for (const block of el.querySelectorAll<HTMLElement>('[data-block]')) {
      const n = Number(block.dataset.block);
      const height = block.offsetHeight;
      if (height > 0 && height !== (measured.current.get(n) ?? guesses[n])) changed = true;
      if (height > 0) measured.current.set(n, height);
    }
    if (wanted.current !== null) {
      const { index, block } = wanted.current;
      const line = el.querySelector(`[data-at="${lines[index]?.at}"]`);
      if (line) {
        wanted.current = null;
        line.scrollIntoView({ block });
        setTop(el.scrollTop);
      } else if (++wanted.current.tries > 8) wanted.current = null;
      else {
        // (The heights were guessed for another width, say: again with these)
        aim(index, block);
        changed = true;
      }
    }
    if (changed) remeasured((n) => n + 1);
    placeView();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `aim` is of this render; new lines come with new guesses
  }, [first, last, held, guesses, tick, placeView]);

  function aim(index: number, block: ScrollLogicalPosition) {
    const el = scrollRef.current;
    if (!el) return;
    const n = Math.floor(index / BLOCK);
    const inside = (index % BLOCK) / blocks[n].length;
    const above = block === 'center' ? size.height / 2 : 0;
    el.scrollTop = tops[n] + inside * (tops[n + 1] - tops[n]) - above;
    setTop(el.scrollTop);
  }
  const goToIndex = (index: number, block: ScrollLogicalPosition = 'center') => {
    if (!lines[index]) return;
    wanted.current = { index, block, tries: 0 };
    aim(index, block);
    // (Also when nothing scrolls)
    remeasured((x) => x + 1);
  };
  useImperativeHandle(ref, () => ({
    goTo: (at) => {
      place.current = { log, at };
      goToIndex(lines.findIndex((l) => l.at >= at));
    },
    press: (key) => {
      const el = scrollRef.current;
      const page = size.height - 2 * ROW_PX;
      const by = { Home: -Infinity, End: Infinity, PageUp: -page, PageDown: page }[key];
      if (!el || by === undefined) return false;
      el.scrollTop = Math.max(0, Math.min(el.scrollHeight, el.scrollTop + by));
      return true;
    },
  }));

  // Another log starts at its top. The same one with other lines (a filter)
  // stays where it was, or at the next line there is
  useLayoutEffect(() => {
    if (place.current.log !== log) place.current = { log, at: 0 };
    placed.current = performance.now();
    const at = place.current.at;
    const index = at > 0 ? lines.findIndex((l) => l.at >= at) : 0;
    if (at > 0 && lines.length > 0) goToIndex(index < 0 ? lines.length - 1 : index, 'start');
    else {
      scrollRef.current?.scrollTo?.({ top: 0 });
      setTop(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the text changes, not its measures
  }, [lines, log]);

  const notePlace = (el: HTMLElement) => {
    if (performance.now() - placed.current < 200) return; // (not the player's doing)
    const block = el.querySelector(`[data-block="${blockAt(el.scrollTop)}"]`);
    const rows = [...(block?.querySelectorAll<HTMLElement>('[data-at]') ?? [])];
    const row = rows.find((r) => r.offsetTop + r.offsetHeight > el.scrollTop + 1);
    if (row) place.current = { log, at: Number(row.dataset.at) };
  };

  // ── What is selected ─────────────────────────────────────────────────

  useEffect(() => {
    setHeld([]);
    const onSelect = () => {
      const chosen = document.getSelection();
      const el = scrollRef.current;
      const blockOf = (node: Node | null | undefined) => {
        const at = node instanceof Element ? node : node?.parentElement;
        const block = at?.closest<HTMLElement>('[data-block]');
        return block && el?.contains(block) ? [Number(block.dataset.block)] : [];
      };
      const now = [...new Set([chosen?.anchorNode, chosen?.focusNode].flatMap(blockOf))];
      setHeld((old) => (old.join() === now.join() ? old : now));
    };
    document.addEventListener('selectionchange', onSelect);
    return () => document.removeEventListener('selectionchange', onSelect);
  }, [lines]);

  /** Lines in a selection that are not on the page are copied all the same */
  const onCopy = (e: React.ClipboardEvent) => {
    const chosen = document.getSelection();
    if (!chosen || chosen.rangeCount === 0) return;
    const range = chosen.getRangeAt(0);
    const rowOf = (node: Node) =>
      (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-at]');
    const [from, to] = [rowOf(range.startContainer), rowOf(range.endContainer)];
    if (!from || !to || from === to) return;
    const [a, b] = [Number(from.dataset.at), Number(to.dataset.at)];
    const inText = (row: HTMLElement, node: Node) => row.lastElementChild!.contains(node);
    const textOf = (row: HTMLElement) => {
      const r = document.createRange();
      r.selectNodeContents(row.lastElementChild!);
      return r;
    };
    const begin = textOf(from);
    if (inText(from, range.startContainer)) begin.setStart(range.startContainer, range.startOffset);
    const end = textOf(to);
    // (Before its text, at the time: nothing of it)
    if (inText(to, range.endContainer)) end.setEnd(range.endContainer, range.endOffset);
    else end.collapse(true);
    const between = lines
      .filter((l) => l.at > a && l.at < b)
      .map((l) => (l.kind === 'typed' ? '> ' : '') + l.text);
    e.clipboardData.setData('text/plain', [begin, ...between, end].join('\n'));
    e.preventDefault();
  };

  // ── The strip ────────────────────────────────────────────────────────

  const marks = useMemo(() => {
    const places: { index: number; at: number; color: string }[] = [];
    let y = 0;
    const seen = new Set<string>();
    const all = guesses.reduce((sum, g) => sum + g, 0) || 1;
    lines.forEach((l, index) => {
      const finds = pattern !== null && isSearched(l) && cutAt(l.text, pattern).length > 1;
      const color = finds
        ? FOUND_COLOR
        : l.kind === 'improve' || l.toMe
          ? KIND_COLORS[l.kind]
          : null;
      if (color) {
        const at = y / all;
        // (One for all that lie on the same pixels)
        const key = `${color}${Math.round((at * size.height) / 3)}`;
        if (!seen.has(key)) places.push({ index, at, color });
        seen.add(key);
      }
      y += rowsOf(l.text, size.columns) * ROW_PX;
    });
    return places;
  }, [lines, guesses, pattern, size]);

  const toPoint = (e: React.PointerEvent, exact: boolean) => {
    const strip = stripRef.current?.getBoundingClientRect();
    const el = scrollRef.current;
    if (!strip || !el) return;
    const y = e.clientY - strip.top;
    const near = marks.reduce<{ index: number; far: number } | null>((best, m) => {
      const far = Math.abs(m.at * strip.height - y);
      return far <= MARK_REACH_PX && (!best || far < best.far) ? { index: m.index, far } : best;
    }, null);
    if (exact && near) goToIndex(near.index);
    else el.scrollTop = (y / strip.height) * el.scrollHeight - el.clientHeight / 2;
  };

  return (
    <div className="flex flex-1 min-h-0">
      <div
        ref={scrollRef}
        tabIndex={0}
        onCopy={onCopy}
        onScroll={(e) => {
          placeView();
          notePlace(e.currentTarget);
          // (Only when other blocks come near)
          const now = e.currentTarget.scrollTop;
          if (Math.abs(now - top) > AHEAD_PX / 3) setTop(now);
        }}
        style={{ lineHeight: `${ROW_PX}px` }}
        className="flex-1 min-w-0 overflow-y-auto outline-none font-mono text-[12px] [scrollbar-width:none] relative pt-1"
      >
        {onPage.map((n, i) => (
          <Fragment key={n}>
            <div style={{ height: tops[n] - tops[(onPage[i - 1] ?? -1) + 1] }} />
            <div data-block={n}>
              <Block
                lines={blocks[n]}
                before={blocks[n - 1]?.[BLOCK - 1]?.stamp ?? ''}
                target={blocks[n].some((l) => l.at === target) ? target : null}
                pattern={pattern}
              />
            </div>
          </Fragment>
        ))}
        <div style={{ height: total - tops[(onPage[onPage.length - 1] ?? -1) + 1] }} />
      </div>
      <div
        ref={stripRef}
        data-strip
        title="Improves are green, tells purple, finds yellow. Click a mark to go there"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          toPoint(e, true);
        }}
        onPointerMove={(e) => {
          if (e.buttons & 1 && Math.abs(e.movementY) > 0) toPoint(e, false);
        }}
        className={cn('relative w-[18px] shrink-0 my-1 mr-1.5 border-l cursor-pointer', LINE)}
      >
        <div
          ref={viewRef}
          className="absolute left-0 right-0 min-h-[14px] rounded-[3px] border border-[#b5aea4] bg-white/10"
        />
        {marks.map((m) => (
          <i
            key={`${m.color}${m.index}`}
            className="absolute left-[4px] right-[3px] h-[3px] rounded-sm pointer-events-none"
            style={{ top: `${m.at * 100}%`, background: m.color }}
          />
        ))}
      </div>
    </div>
  );
});
LogText.displayName = 'LogText';
