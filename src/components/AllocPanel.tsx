import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAllocContext } from '../contexts/AllocContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import type { SlotChange } from '../hooks/useAllocDraft';
import type { PinnablePanelProps } from '../types';
import type { AllocSlot, AllocTab, MagicSlot } from '../types/alloc';
import { MAGIC_POINTS, MAGIC_SLOT_SHORT, POINTS_PER_LIMB, SLOT_SHORT } from '../types/alloc';
import {
  barParts,
  countChanges,
  emptiedSlots,
  pointsLeft,
  pointsOver,
  sameValues,
  setupInUse,
  type Rows,
  type Setup,
  type SlotValues,
} from '../lib/allocBoard';
import { cn } from '../lib/cn';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { FontSizeControl } from './FontSizeControl';
import { MenuButton, MenuDeleteItem, menuItemClass } from './MenuButton';
import { PanelHeader } from './PanelHeader';
import { PopoverMenu } from './PopoverMenu';
import { MudButton } from './shared';
import { AllocIcon, CheckIcon, ChevronDownSmallIcon, GearIcon, UndoIcon } from './icons';

/* ------------------------------------------------------------------ */
/*  Slots                                                              */
/* ------------------------------------------------------------------ */

interface SlotMeta {
  key: string;
  name: string;
  short: string;
  /** Behind the names and numbers, dark */
  fill: string;
  /** The same color, for the thin strip of a number field */
  strip: string;
}

/** Far apart on purpose: two parts side by side must never look alike */
const COMBAT_META: SlotMeta[] = (
  [
    ['bonus', 'Bonus', '#4d1f1d', '#ae3b36'],
    ['daring', 'Daring', '#553445', '#c26f9a'],
    ['speed', 'Speed', '#4b3c11', '#a88218'],
    ['aiming', 'Aim', '#174432', '#25966a'],
    ['parry', 'Parry', '#1f3f5b', '#3989cf'],
    ['control', 'Control', '#2f2849', '#6151a2'],
  ] as [AllocSlot, string, string, string][]
).map(([key, name, fill, strip]) => ({
  key,
  name,
  fill,
  strip,
  short: SLOT_SHORT[key].toUpperCase(),
}));

const MAGIC_META: SlotMeta[] = (
  [
    ['air', 'Air', '#2c4342', '#5b9592'],
    ['fire', 'Fire', '#4d231b', '#ae4431'],
    ['water', 'Water', '#1f3f5b', '#3989cf'],
    ['earth', 'Earth', '#3b4114', '#80901f'],
  ] as [MagicSlot, string, string, string][]
).map(([key, name, fill, strip]) => ({
  key,
  name,
  fill,
  strip,
  short: MAGIC_SLOT_SHORT[key].toUpperCase(),
}));

const MAGIC_ROW = 'elemental';
const MAGIC_ROWS = [MAGIC_ROW];

/* ------------------------------------------------------------------ */
/*  One row: its bar, and the steppers under it once clicked           */
/* ------------------------------------------------------------------ */

function RowBar({
  slots,
  total,
  leftName,
  now,
  was,
  zeros,
  hint,
}: {
  slots: SlotMeta[];
  total: number;
  leftName: string;
  now: SlotValues | undefined;
  was: SlotValues | undefined;
  /** Slots at zero too: a letter, which widens under the mouse */
  zeros: boolean;
  /** Goes after each part's name in its tooltip */
  hint: string;
}) {
  const keys = slots.map((s) => s.key);
  const left = pointsLeft(keys, now, total);
  return (
    <div className="flex gap-[2px] h-[2.2em] min-w-0">
      {barParts(keys, now, was, zeros).map((part) => {
        const slot = slots.find((s) => s.key === part.slot)!;
        const changed = part.was !== null;
        const zero = part.value === 0;
        return (
          <div
            key={part.slot}
            data-slot={part.slot}
            className={cn(
              'alloc-part flex flex-col items-center justify-center overflow-hidden rounded-[3px] leading-none whitespace-nowrap',
              zero && 'alloc-zero'
            )}
            style={
              zero
                ? { background: `color-mix(in srgb, ${slot.fill} 45%, transparent)` }
                : { flex: `${part.value} 1 0`, minWidth: '1.9em', background: slot.fill }
            }
            title={`${slot.name} ${changed ? `${part.was} → ` : ''}${part.value}${hint}`}
          >
            <span
              className={cn(
                'font-bold',
                !zero ? 'text-text-label' : changed ? 'text-amber' : 'text-text-muted'
              )}
              style={{ fontSize: '0.66em' }}
            >
              <span className="alloc-long">{slot.name.toUpperCase()}</span>
              <span className="alloc-short">{slot.short}</span>
            </span>
            <span
              className={cn(
                'font-bold tabular-nums',
                changed ? 'text-amber' : 'text-text-primary',
                zero && 'alloc-nil'
              )}
            >
              {changed && !zero && (
                <span className="alloc-was font-normal text-text-label">{part.was} → </span>
              )}
              {part.value}
            </span>
          </div>
        );
      })}
      {left > 0 && (
        <div
          className="flex flex-col items-center justify-center overflow-hidden rounded-[3px] border border-dashed border-border text-text-muted leading-none whitespace-nowrap"
          style={{ flex: `${left} 1 0`, minWidth: '1.9em' }}
          title={`${left} ${leftName}`}
        >
          <span style={{ fontSize: '0.66em' }}>
            {left >= total / 6 ? leftName.toUpperCase() : ''}
          </span>
          <span className="tabular-nums">{left}</span>
        </div>
      )}
    </div>
  );
}

/** The line above a bar: whose it is, and what the bar itself can't show */
function RowName({
  name,
  open,
  dot,
  ticked,
  emptied,
  over,
}: {
  name: string;
  open: boolean;
  dot: boolean;
  /** Looking at a setup: the game holds the same numbers on this row */
  ticked: boolean;
  emptied: string[];
  over: number;
}) {
  return (
    <span className="flex items-center gap-1.5 mb-0.5 text-[10px] leading-none whitespace-nowrap">
      <span
        className={cn(
          'group-hover/row:text-text-primary',
          open ? 'text-text-primary font-semibold' : 'text-text-label'
        )}
      >
        {name}
      </span>
      {dot && (
        <span
          className="w-[6px] h-[6px] rounded-full bg-amber"
          title="Changed, not set in the game yet"
        />
      )}
      {ticked && (
        <span className="-my-1 text-green" title="Set in the game now">
          <CheckIcon size={9} />
        </span>
      )}
      <span className="flex-1" />
      {over > 0 ? (
        <span className="text-red font-semibold">{over} too many</span>
      ) : (
        emptied.length > 0 && (
          <span className="min-w-0 truncate text-text-label">no {emptied.join(', ')}</span>
        )
      )}
    </span>
  );
}

/** −/value/+ of one slot. The value is typed after a click or Tab, Shift steps by 5. */
function Stepper({
  slot,
  value,
  was,
  onChange,
  onEnter,
}: {
  slot: SlotMeta;
  value: number;
  /** What the game holds: the number is marked while it is another one */
  was: number;
  onChange: (change: SlotChange) => void;
  /** Done with the numbers: on to the button that sets them */
  onEnter: () => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  // Only what was typed counts, not that the number is another one by now: the
  // game may have moved it meanwhile, and on other limbs the same number is news
  const isTyped = useRef(false);
  const startTyping = () => {
    isTyped.current = false;
    setTyped(String(value));
  };
  const step = (sign: 1 | -1) => (
    <button
      tabIndex={-1} // Tab goes from number to number
      onClick={(e) => onChange({ by: sign * (e.shiftKey ? 5 : 1) })}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault(); // not the same step again
        onEnter();
      }}
      disabled={sign < 0 && value === 0}
      className="w-[22px] shrink-0 self-stretch text-[12px] text-text-label enabled:hover:bg-bg-secondary enabled:hover:text-text-primary disabled:text-[#444] enabled:cursor-pointer transition-colors"
      title={sign > 0 ? '+1 (Shift: +5)' : '−1 (Shift: −5)'}
      aria-label={`${slot.name} ${sign > 0 ? 'up' : 'down'}`}
    >
      {sign > 0 ? '+' : '−'}
    </button>
  );
  return (
    <div
      data-stepper={slot.key}
      className="flex items-center min-w-0 h-[2.4em] rounded bg-bg-canvas/60 overflow-hidden"
      style={{
        borderLeft: `3px solid ${value > 0 ? slot.strip : `color-mix(in srgb, ${slot.strip} 35%, transparent)`}`,
      }}
    >
      {step(-1)}
      {typed !== null ? (
        <input
          autoFocus
          type="text"
          inputMode="numeric"
          aria-label={slot.name}
          value={typed}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            isTyped.current = true;
            setTyped(e.target.value.replace(/[^0-9+-]/g, ''));
          }}
          onBlur={() => {
            const n = parseInt(typed, 10);
            // "+5" and "-5" move it from where it is
            if (isTyped.current && !isNaN(n)) onChange(/^[+-]/.test(typed) ? { by: n } : { to: n });
            setTyped(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
              onEnter();
            }
            if (e.key === 'Escape') {
              e.preventDefault(); // only the number, not the panel too
              isTyped.current = false;
              e.currentTarget.blur();
            }
          }}
          className="flex-1 min-w-0 w-full self-stretch text-center text-[11px] font-mono bg-bg-canvas text-text-primary outline-none"
        />
      ) : (
        <button
          onClick={startTyping}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) startTyping();
          }}
          className="flex-1 min-w-0 self-stretch flex flex-col items-center justify-center leading-none cursor-text hover:bg-bg-secondary transition-colors"
          title="Click to type a number (+5 adds), Tab for the next one, Enter when done"
        >
          <span className="text-text-label" style={{ fontSize: '0.66em' }}>
            {slot.name}
          </span>
          <span
            className={cn(
              'text-[11px] font-semibold tabular-nums',
              value !== was ? 'text-amber' : value > 0 ? 'text-text-primary' : 'text-text-muted'
            )}
          >
            {value}
          </span>
        </button>
      )}
      {step(1)}
    </div>
  );
}

/** Within this long, another turn of the wheel belongs to the same scroll */
const SCROLL_MS = 300;

/**
 * The mouse wheel steps the number under the mouse, Shift by 5. It stays with
 * that number until the mouse moves, since the bar shifts under it as numbers
 * change. A scroll that began beside the numbers goes on over them.
 */
function useWheelSteps(
  box: React.RefObject<HTMLElement | null>,
  on: boolean,
  step: (row: string, slot: string, by: number) => void
) {
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const el = box.current;
    if (!el || !on) return;
    let hold: { row: string; slot: string; rest: number } | null = null;
    let scrolledAt = -Infinity;
    const letGo = () => void (hold = null);
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return; // zoom
      if (!hold) {
        const at = e.target as HTMLElement;
        const part = at.closest<HTMLElement>('[data-slot], [data-stepper]');
        const row = at.closest<HTMLElement>('[data-limb]')?.dataset.limb;
        const slot = part?.dataset.slot ?? part?.dataset.stepper;
        const now = Date.now();
        if (!row || !slot || at.tagName === 'INPUT' || now - scrolledAt < SCROLL_MS) {
          scrolledAt = now;
          return;
        }
        hold = { row, slot, rest: 0 };
      }
      e.preventDefault(); // not a scroll too
      // (Shift turns the wheel sideways)
      const delta = e.deltaY || e.deltaX;
      const turned = e.deltaMode === 0 ? delta / 100 : delta / 3;
      hold.rest += turned;
      // A touchpad sends many small ones; a notch is one event, of less than 100
      // when Windows scales the screen
      const notches =
        Math.abs(turned) >= 0.5
          ? Math.sign(turned) * Math.max(1, Math.floor(Math.abs(turned) + 0.25))
          : Math.trunc(hold.rest);
      if (notches === 0) return;
      hold.rest = 0;
      stepRef.current(hold.row, hold.slot, -notches * (e.shiftKey ? 5 : 1));
    };
    // (React's own wheel events can't keep the list from scrolling)
    el.addEventListener('wheel', onWheel, { passive: false });
    for (const type of ['mousemove', 'mousedown', 'mouseleave']) el.addEventListener(type, letGo);
    return () => {
      el.removeEventListener('wheel', onWheel);
      for (const type of ['mousemove', 'mousedown', 'mouseleave'])
        el.removeEventListener(type, letGo);
    };
  }, [box, on]);
}

/** How long a limb's numbers take to slide open or shut */
const SLIDE_MS = 180;

/** Slides its contents open and shut; they are gone once shut */
function Accordion({ open, children }: { open: boolean; children: React.ReactNode }) {
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) return setShown(true);
    const timer = setTimeout(() => setShown(false), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [open]);
  return (
    <div
      className="grid transition-[grid-template-rows,opacity] ease-out motion-reduce:transition-none"
      style={{
        gridTemplateRows: open ? '1fr' : '0fr',
        opacity: open ? 1 : 0,
        transitionDuration: `${SLIDE_MS}ms`,
      }}
    >
      <div className="min-h-0 overflow-hidden" inert={!open}>
        {(open || shown) && children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Picking a setup                                                    */
/* ------------------------------------------------------------------ */

const chipClass =
  'flex items-center gap-1.5 h-[2em] px-2 rounded border text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors';

/** One button however many setups there are; its list shows them all at once. */
function SetupPicker({
  setups,
  shown,
  note,
  viewed,
  inUse,
  onView,
  onUse,
  useText,
}: {
  setups: readonly Setup[];
  /** The one it names, and how that differs from what the game holds */
  shown: Setup | null;
  note: string;
  viewed: Setup | null;
  inUse: Setup | null;
  onView: (id: string) => void;
  onUse: (id: string) => void;
  useText: string;
}) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const close = useCallback(() => setAt(null), []);
  const ticked = shown !== null && note === '';
  return (
    <>
      <button
        data-picker
        disabled={setups.length === 0}
        aria-expanded={at !== null}
        onClick={(e) => setAt(e.currentTarget.getBoundingClientRect())}
        className={cn(
          chipClass,
          'flex-1 min-w-0 disabled:cursor-default',
          ticked || viewed ? 'text-text-primary' : 'text-text-label',
          viewed ? 'border-text-primary' : 'border-border-dim hover:border-border'
        )}
        title={
          shown
            ? `${shown.name}: ${ticked ? 'set in the game now' : 'not what is set in the game now'}`
            : 'Your saved profiles'
        }
      >
        {ticked && (
          <span className="shrink-0 text-green">
            <CheckIcon size={10} />
          </span>
        )}
        <span className="min-w-0 truncate text-left">
          {shown ? shown.name || 'unnamed' : setups.length > 0 ? 'Profiles' : 'No profiles yet'}
        </span>
        {shown && note && (
          <span className="shrink-0 -ml-1.5 font-normal text-text-muted">, {note}</span>
        )}
        <span className="flex-1" />
        <ChevronDownSmallIcon size={11} />
      </button>
      {at && (
        <PopoverMenu
          // (the menu adds its own gap to the pointer it usually opens at)
          x={at.left - 4}
          y={at.bottom - 1}
          onClose={close}
          className="max-h-[360px] overflow-auto bg-bg-primary border border-border rounded shadow-lg py-1 text-[12px]"
          style={{ width: Math.max(at.width, 200) }}
        >
          {setups.map((s) => {
            const isSet = s.id === inUse?.id;
            return (
              <div
                key={s.id}
                className={cn(
                  'flex items-center gap-1.5 pr-1.5 hover:bg-bg-secondary/60 transition-colors',
                  s.id === viewed?.id && 'bg-bg-secondary/60'
                )}
              >
                <button
                  data-setup={s.id}
                  onClick={() => {
                    onView(s.id);
                    close();
                  }}
                  className={cn(
                    'flex-1 min-w-0 flex items-center gap-1.5 pl-2 py-1.5 text-left cursor-pointer',
                    isSet ? 'text-text-primary' : 'text-text-label hover:text-text-primary'
                  )}
                  title={`Look at ${s.name}`}
                >
                  <span className="shrink-0 w-[11px] text-green">
                    {isSet && <CheckIcon size={10} />}
                  </span>
                  <span className="truncate">{s.name || 'unnamed'}</span>
                </button>
                {!isSet && (
                  <MudButton
                    data-use={s.id}
                    variant="ghost"
                    size="sm"
                    className="!text-text-label hover:!text-green hover:border-green/50"
                    onClick={() => {
                      onUse(s.id);
                      close();
                    }}
                    title={`Set ${s.name} in the game`}
                  >
                    {useText}
                  </MudButton>
                )}
              </div>
            );
          })}
        </PopoverMenu>
      )}
    </>
  );
}

/** Types a setup's name; Enter or leaving it keeps it, Escape does not */
function SetupName({
  name,
  onRename,
  onDone,
}: {
  name: string;
  onRename: (name: string) => void;
  onDone: () => void;
}) {
  const [typed, setTyped] = useState(name);
  const cancelled = useRef(false);
  return (
    <input
      autoFocus
      type="text"
      aria-label="Profile name"
      value={typed}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={() => {
        const next = typed.trim();
        if (!cancelled.current && next && next !== name) onRename(next);
        onDone();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.preventDefault(); // only the name, not the panel too
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      className="flex-1 min-w-0 w-full h-[20px] px-1 text-[11px] rounded border border-border bg-bg-canvas text-text-primary outline-none"
    />
  );
}

/** A plain word to click, for what is not the main thing on its line */
function WordButton({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={cn(
        'shrink-0 h-[20px] px-1 rounded text-[10px] text-text-label enabled:hover:text-text-primary enabled:hover:bg-bg-secondary disabled:text-[#444] enabled:cursor-pointer transition-colors',
        className
      )}
      {...props}
    />
  );
}

/* ------------------------------------------------------------------ */
/*  The board: what is set now, or one setup                           */
/* ------------------------------------------------------------------ */

interface BoardProps {
  /** Pinned: the bottom line stays at the bottom of the panel, else under the bars */
  pinned: boolean;
  slots: SlotMeta[];
  /** Points a row shares out, and what the rest of them is called */
  total: number;
  leftName: string;
  rows: readonly string[];
  live: Rows;
  /** Changes to the live numbers that the game was not told yet */
  draft: Rows;
  /** The setup those were loaded from */
  draftFrom: string | null;
  setups: readonly Setup[];
  /** The setup looked at; null: what is set now */
  viewed: Setup | null;
  /** The bars show the slots at zero too */
  zeros: boolean;
  emptyText: string;
  onView: (id: string | null) => void;
  /** Change a slot on these rows, of the setup looked at or of the live ones */
  onEdit: (rows: string[], slot: string, change: SlotChange) => void;
  onUndo: () => void;
  /** Set again what was set before the last change (left out: there is none) */
  onPutBack?: () => void;
  /** Send the changes, of one row or all; `saveTo`: into that setup too */
  onSend: (row?: string, saveTo?: string) => void;
  /** `row`: only that one of it */
  onUse: (id: string, row?: string) => void;
  onLoad: (id: string) => void;
  onCreate: () => void;
  onSaveNew: () => void;
  onSaveOver: (id: string) => void;
  onDuplicate: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}

function Board(p: BoardProps) {
  const { slots, rows, live, draft, setups, viewed, onEdit } = p;
  const { allocFontSize, updateAllocFontSize, panelFontSize } = useAppSettingsContext();
  const keys = useMemo(() => slots.map((s) => s.key), [slots]);
  const setText = rows.length > 1 ? 'Set all' : 'Set';
  const [open, setOpen] = useState<string | null>(rows.length === 1 ? rows[0] : null);
  /** Changes are for every row: until another one is opened, or they are set */
  const [everyRow, setEveryRow] = useState(false);
  const [renaming, setRenaming] = useState(false);
  /** A new profile comes: ask for its name */
  const [naming, setNaming] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const shown = (row: string): SlotValues | undefined =>
    viewed ? viewed.rows[row] : (draft[row] ?? live[row]);
  // A profile is saved with every change, so Undo needs the numbers it had when
  // it was opened
  const [before, setBefore] = useState(viewed);
  if (viewed?.id !== before?.id) {
    setBefore(viewed);
    setEveryRow(false);
    setRenaming(naming && viewed !== null);
    setNaming(false);
  }
  const old = (row: string) => (viewed ? before?.rows[row] : live[row]);
  /** The rows a change made on `row` is for */
  const targets = (row: string) => (everyRow ? [...rows] : [row]);
  const isEmpty = (row: string) => pointsLeft(keys, shown(row), p.total) === p.total;
  const isChanged = (row: string) => !sameValues(keys, shown(row), old(row));
  const over = (row: string) => pointsOver(keys, shown(row), p.total);
  const tooMany = rows.some((row) => over(row) > 0);
  const clear = (which: string[]) => {
    for (const key of keys) onEdit(which, key, { to: 0 });
  };
  const undo = (which: string[]) => {
    for (const row of which)
      for (const key of keys) onEdit([row], key, { to: old(row)?.[key] ?? 0 });
  };
  // Not on a profile: that one is saved as it is changed, and a turn of the
  // wheel is too easily made without meaning it
  useWheelSteps(box, !viewed && rows.length > 0, (row, slot, by) =>
    onEdit(targets(row), slot, { by })
  );
  const send = (row?: string, saveTo?: string) => {
    setEveryRow(false);
    p.onSend(row, saveTo);
  };

  const inUse = useMemo(() => setupInUse(keys, rows, live, setups), [keys, rows, live, setups]);
  const changes = countChanges(keys, rows, live, draft);
  const loaded = setups.find((s) => s.id === p.draftFrom) ?? null;
  const applied = setups.find((s) => s.isActive) ?? null;
  // The setup being changed: one loaded into Live, the one in use, or else the
  // one set last, whose numbers were changed since
  const base = loaded ?? inUse ?? applied;
  const named = viewed ?? base;
  const note =
    named?.id === inUse?.id ? '' : viewed || (named && named === loaded) ? 'not set' : 'changed';

  // An opened row, and the button below its numbers, must be in sight
  const showRow = useCallback((row: string | null) => {
    const el = [...(box.current?.querySelectorAll<HTMLElement>('[data-limb]') ?? [])].find(
      (e) => e.dataset.limb === row
    );
    el?.scrollIntoView({ block: 'nearest' });
  }, []);
  useEffect(() => {
    if (open === null || rows.length < 2) return;
    const timer = setTimeout(() => showRow(open), SLIDE_MS + 20);
    return () => clearTimeout(timer);
  }, [open, rows.length, changes > 0, showRow]); // eslint-disable-line react-hooks/exhaustive-deps -- the bottom line comes with the first change
  /** To the button that sets the row, so that Enter does it */
  const toSetButton = () =>
    setTimeout(() => {
      const at = document.querySelector<HTMLElement>('[data-limb] [data-set-row]');
      (at ?? document.querySelector<HTMLElement>('[data-set-all]'))?.focus();
    });

  return (
    <>
      <div className="shrink-0 flex items-center gap-1.5 px-2 py-1.5 border-b border-border-subtle">
        <button
          onClick={() => p.onView(null)}
          className={cn(
            chipClass,
            'relative shrink-0',
            viewed
              ? 'text-text-label border-border-dim hover:text-text-primary hover:border-border'
              : 'text-text-primary border-text-primary'
          )}
          title="What is set in the game right now"
        >
          Live
          {viewed && changes > 0 && (
            <span className="absolute -top-[3px] -right-[3px] w-[6px] h-[6px] rounded-full bg-amber" />
          )}
        </button>
        <SetupPicker
          setups={setups}
          shown={named}
          note={note}
          viewed={viewed}
          inUse={inUse}
          onView={p.onView}
          onUse={p.onUse}
          useText={setText}
        />
        {!viewed && changes === 0 && base && !inUse && rows.length > 0 && (
          <ConfirmDeleteButton
            key={`save-${base.id}`}
            variant="fixed"
            onDelete={() => p.onSaveOver(base.id)}
            icon="Save"
            confirmText="Sure?"
            title={`Save what is set now over ${base.name}`}
            className="!w-auto h-[20px] px-1 text-[10px] !text-text-label hover:!text-text-primary"
          />
        )}
        {!viewed && changes === 0 && p.onPutBack && (
          <button
            onClick={p.onPutBack}
            title="Put back what was set before the last change"
            aria-label="Put back what was set before the last change"
            className="shrink-0 w-[20px] h-[20px] flex items-center justify-center rounded text-text-label hover:text-text-primary hover:bg-bg-secondary cursor-pointer transition-colors"
          >
            <UndoIcon size={12} />
          </button>
        )}
        <MenuButton icon={<GearIcon size={12} />} title="Save, add a profile, text size">
          {(close) => {
            const item = (key: string, label: string, act: () => void) => (
              <button
                key={key}
                className={menuItemClass}
                onClick={() => {
                  act();
                  close();
                }}
              >
                <span className="truncate">{label}</span>
              </button>
            );
            return (
              <>
                {item('+live', 'Save Live as a new profile', () => {
                  p.onSaveNew();
                  setNaming(true);
                })}
                {item('+empty', 'New empty profile', () => {
                  p.onCreate();
                  setNaming(true);
                })}
                {setups.length > 0 && (
                  <div className="mt-1 pt-1 px-2 border-t border-border-dim text-[10px] text-text-dim">
                    Save Live over
                  </div>
                )}
                {setups.map((s) => (
                  <MenuDeleteItem
                    key={s.id}
                    plain
                    label={s.name || 'unnamed'}
                    again={`Overwrite ${s.name || 'it'}?`}
                    onDelete={() => {
                      p.onSaveOver(s.id);
                      close();
                    }}
                  />
                ))}
                <div className="flex items-center justify-between gap-3 mt-1 pt-1 px-2 border-t border-border-dim text-text-label">
                  Text size
                  <FontSizeControl
                    value={allocFontSize ?? panelFontSize}
                    onChange={updateAllocFontSize}
                    onReset={allocFontSize !== null ? () => updateAllocFontSize(null) : undefined}
                    globalValue={panelFontSize}
                  />
                </div>
              </>
            );
          }}
        </MenuButton>
      </div>

      {rows.length === 0 ? (
        <div className="flex-1 flex items-center justify-center px-4 text-center text-text-dim text-[11px]">
          {p.emptyText}
        </div>
      ) : (
        <div ref={box} className={cn('min-h-0 overflow-auto px-2 py-1.5', p.pinned && 'flex-1')}>
          <div className="flex flex-col gap-2.5 select-none">
            {rows.map((row) => (
              <div key={row} data-limb={row}>
                <button
                  data-row={row}
                  aria-expanded={open === row}
                  onClick={() => {
                    setOpen(open === row ? null : row);
                    setEveryRow(false);
                  }}
                  className="group/row block w-full text-left cursor-pointer"
                  title={open === row ? undefined : `Change ${row}`}
                >
                  <RowName
                    name={row}
                    open={open === row}
                    dot={!viewed && !!draft[row]}
                    ticked={viewed !== null && sameValues(keys, viewed.rows[row], live[row])}
                    emptied={
                      isChanged(row)
                        ? emptiedSlots(keys, shown(row), old(row)).map(
                            (k) => slots.find((slot) => slot.key === k)!.name
                          )
                        : []
                    }
                    over={over(row)}
                  />
                  <RowBar
                    slots={slots}
                    total={p.total}
                    leftName={p.leftName}
                    now={shown(row)}
                    was={viewed ? undefined : live[row]}
                    zeros={p.zeros && !viewed}
                    hint={viewed ? '' : '\nMouse wheel: up or down by 1 (Shift: 5)'}
                  />
                </button>
                <Accordion open={open === row}>
                  <div className="flex flex-col gap-1 pt-1 pb-1">
                    <div
                      className="grid gap-1"
                      style={{
                        gridTemplateColumns: `repeat(${slots.length > 4 ? 3 : 2}, minmax(0, 1fr))`,
                      }}
                    >
                      {slots.map((s) => (
                        <Stepper
                          key={s.key}
                          slot={s}
                          value={shown(row)?.[s.key] ?? 0}
                          was={(viewed ? shown(row) : live[row])?.[s.key] ?? 0}
                          onChange={(c) => onEdit(targets(row), s.key, c)}
                          onEnter={toSetButton}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      {rows.length > 1 && (
                        <button
                          aria-pressed={everyRow}
                          onClick={() => setEveryRow(!everyRow)}
                          className={cn(
                            'h-[20px] px-1.5 rounded border text-[10px] cursor-pointer transition-colors',
                            everyRow
                              ? 'border-text-muted bg-bg-secondary text-text-primary'
                              : 'border-border-dim text-text-label hover:text-text-primary'
                          )}
                          title="Change every limb at once"
                        >
                          All limbs
                        </button>
                      )}
                      <WordButton
                        disabled={targets(row).every(isEmpty)}
                        onClick={() => clear(targets(row))}
                        title={
                          everyRow ? 'Every slot of every limb to 0' : `Every slot of ${row} to 0`
                        }
                      >
                        Clear
                      </WordButton>
                      {targets(row).some(isChanged) && (
                        <WordButton
                          onClick={() => undo(targets(row))}
                          title={
                            viewed
                              ? `${viewed.name} is saved as you change it. This puts the old numbers back`
                              : `Back to what the game holds${everyRow ? '' : ` on ${row}`}`
                          }
                        >
                          Undo
                        </WordButton>
                      )}
                      <span className="flex-1" />
                      {rows.length > 1 && !everyRow && (viewed || draft[row]) && (
                        <WordButton
                          data-set-row
                          disabled={over(row) > 0}
                          className="border border-border enabled:hover:border-text-muted font-semibold"
                          onClick={() => (viewed ? p.onUse(viewed.id, row) : send(row))}
                          title={
                            viewed
                              ? `Set only ${row} from ${viewed.name}, and leave the others`
                              : `Set only ${row}, and leave the other changes`
                          }
                        >
                          Set limb
                        </WordButton>
                      )}
                    </div>
                  </div>
                </Accordion>
              </div>
            ))}
          </div>
        </div>
      )}

      {viewed ? (
        <div className="shrink-0 flex items-center gap-0.5 px-1 py-1 border-t border-border-dim">
          {renaming ? (
            <SetupName
              key={viewed.id}
              name={viewed.name}
              onRename={(name) => p.onRename(viewed.id, name)}
              onDone={() => setRenaming(false)}
            />
          ) : (
            <>
              <WordButton
                onClick={() => p.onLoad(viewed.id)}
                title="Start from these numbers in Live, without setting them yet"
              >
                To Live
              </WordButton>
              <WordButton
                onClick={() => {
                  p.onDuplicate(viewed.id);
                  setNaming(true);
                }}
                title="Copy this profile"
              >
                Copy
              </WordButton>
              <WordButton onClick={() => setRenaming(true)} title="Rename this profile">
                Rename
              </WordButton>
              <ConfirmDeleteButton
                key={`del-${viewed.id}`}
                onDelete={() => {
                  p.onDelete(viewed.id);
                  p.onView(null); // not the next one, with the pointer on its Delete
                }}
                variant="fixed"
                icon="Delete"
                confirmText="Delete?"
                title="Delete this profile"
                className="!w-auto !h-[20px] px-1 text-[10px] !text-text-label hover:!text-red"
              />
              <span className="flex-1" />
            </>
          )}
          <MudButton
            accent="green"
            size="sm"
            className="ml-1 mr-1"
            disabled={tooMany}
            onClick={() => p.onUse(viewed.id)}
            title={`Set every limb from ${viewed.name}`}
          >
            {setText}
          </MudButton>
        </div>
      ) : (
        changes > 0 && (
          <div className="shrink-0 flex items-center gap-0.5 pl-2 pr-1.5 py-1 border-t border-border-dim">
            <span className="flex-1 min-w-0 truncate text-[10px] text-amber">
              {changes} changed
            </span>
            <WordButton
              onClick={() => {
                setEveryRow(false);
                p.onUndo();
              }}
              title="Drop every change"
            >
              {rows.length > 1 ? 'Undo all' : 'Undo'}
            </WordButton>
            {base && (
              <WordButton
                className="border border-border enabled:hover:border-text-muted font-semibold"
                disabled={tooMany}
                onClick={() => send(undefined, base.id)}
                title={`Set them in the game, and save them in ${base.name}`}
              >
                Set + save
              </WordButton>
            )}
            <MudButton
              data-set-all
              accent="green"
              size="sm"
              className="ml-0.5"
              disabled={tooMany}
              onClick={() => send()}
              title="Set them in the game"
            >
              {setText}
            </MudButton>
          </div>
        )
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Combat and magic                                                   */
/* ------------------------------------------------------------------ */

const asRows = (rows: object) => rows as Rows;

function CombatBoard({ pinned }: { pinned: boolean }) {
  const a = useAllocContext();
  const { data, view, setView, currentProfile, draft } = a;
  const setups = useMemo<Setup[]>(
    () => data.profiles.map((p) => ({ ...p, rows: asRows(p.limbs) })),
    [data.profiles]
  );
  const viewed = view === 'profiles' ? (setups[data.currentProfileIndex] ?? null) : null;
  // Before the game has named the limbs, a setup still knows its own
  const rows =
    data.detectedLimbs.length > 0 || !viewed ? data.detectedLimbs : Object.keys(viewed.rows);

  return (
    <Board
      pinned={pinned}
      slots={COMBAT_META}
      total={POINTS_PER_LIMB}
      leftName="free"
      rows={rows}
      live={asRows(data.liveAllocations)}
      draft={asRows(draft)}
      draftFrom={a.draftFrom}
      setups={setups}
      viewed={viewed}
      zeros={a.showZeros}
      emptyText="No limbs seen yet. They show up once you log in."
      onView={(id) => {
        if (id) a.setCurrentProfileIndex(setups.findIndex((s) => s.id === id));
        setView(id ? 'profiles' : 'live');
      }}
      onEdit={(limbs, slot, change) => {
        const s = slot as AllocSlot;
        if (!viewed || !currentProfile) a.editDraft(limbs, s, change);
        else if ('to' in change)
          for (const limb of limbs) a.updateLimbSlot(currentProfile.id, limb, s, change.to);
        else for (const limb of limbs) a.setLimbSlotDelta(currentProfile.id, limb, s, change.by);
      }}
      onUndo={a.undoDraft}
      onPutBack={a.canPutBack ? () => void a.putBack().catch(a.notSet) : undefined}
      onSend={a.sendDraft}
      onUse={(id, limb) => {
        if (limb) return a.applyLimb(id, limb);
        a.applyAll(id).then(() => setView('live'), a.notSet);
      }}
      onLoad={a.loadProfileToLive}
      onCreate={() => a.createProfile()}
      onSaveNew={() => {
        a.createProfileFromLive();
        setView('profiles'); // where its name is typed
      }}
      onSaveOver={(id) => a.updateProfileFromLive(id, true)}
      onDuplicate={a.duplicateProfile}
      onRename={a.renameProfile}
      onDelete={a.deleteProfile}
    />
  );
}

function MagicBoard({ pinned }: { pinned: boolean }) {
  const a = useAllocContext();
  const { magicData, magicView, setMagicView, magicDraft, currentMagicProfile } = a;
  const setups = useMemo<Setup[]>(
    () => magicData.profiles.map((p) => ({ ...p, rows: asRows({ [MAGIC_ROW]: p.alloc }) })),
    [magicData.profiles]
  );
  const live = useMemo(
    () => asRows({ [MAGIC_ROW]: magicData.liveAllocation }),
    [magicData.liveAllocation]
  );
  const draft = useMemo(() => asRows(magicDraft ? { [MAGIC_ROW]: magicDraft } : {}), [magicDraft]);
  const viewed = magicView === 'profiles' ? (setups[magicData.currentProfileIndex] ?? null) : null;

  return (
    <Board
      pinned={pinned}
      slots={MAGIC_META}
      total={MAGIC_POINTS}
      leftName="arcane"
      rows={MAGIC_ROWS}
      live={live}
      draft={draft}
      draftFrom={a.magicDraftFrom}
      setups={setups}
      viewed={viewed}
      zeros={a.showZeros}
      emptyText=""
      onView={(id) => {
        if (id) a.setCurrentMagicProfileIndex(setups.findIndex((s) => s.id === id));
        setMagicView(id ? 'profiles' : 'live');
      }}
      onEdit={(_, slot, change) => {
        const s = slot as MagicSlot;
        if (!viewed || !currentMagicProfile) a.editMagicDraft(s, change);
        else if ('to' in change) a.updateMagicProfileSlot(currentMagicProfile.id, s, change.to);
        else a.setMagicProfileSlotDelta(currentMagicProfile.id, s, change.by);
      }}
      onUndo={a.undoMagicDraft}
      onPutBack={a.canPutMagicBack ? () => void a.putMagicBack().catch(a.notSet) : undefined}
      onSend={(_, saveTo) => a.sendMagicDraft(saveTo)}
      onUse={(id) => {
        a.applyMagic(id).then(() => setMagicView('live'), a.notSet);
      }}
      onLoad={a.loadMagicProfileToLive}
      onCreate={() => a.createMagicProfile()}
      onSaveNew={() => {
        a.createMagicProfileFromLive();
        setMagicView('profiles');
      }}
      onSaveOver={a.updateMagicProfileFromLive}
      onDuplicate={a.duplicateMagicProfile}
      onRename={a.renameMagicProfile}
      onDelete={a.deleteMagicProfile}
    />
  );
}

/* ------------------------------------------------------------------ */
/*  Main Panel                                                         */
/* ------------------------------------------------------------------ */

const TABS: { tab: AllocTab; name: string }[] = [
  { tab: 'combat', name: 'Combat' },
  { tab: 'magic', name: 'Magic' },
];

export const AllocPanel = memo(function AllocPanel({ mode = 'slideout' }: PinnablePanelProps) {
  const isPinned = mode === 'pinned';
  const { allocTab, setAllocTab, showZeros, setShowZeros, activeCharacter } = useAllocContext();
  const { panelFontSize, allocFontSize } = useAppSettingsContext();

  // The title is the switch: the pin controls leave no room for one beside it,
  // and the line below belongs to the profiles
  const title = (
    <span className="flex items-center gap-2.5" title="Allocations">
      {TABS.map(({ tab, name }) => (
        <button
          key={tab}
          onClick={() => setAllocTab(tab)}
          aria-pressed={allocTab === tab}
          className={cn(
            'cursor-pointer transition-colors border-b-2',
            allocTab === tab
              ? 'border-current text-text-heading'
              : 'border-transparent text-text-dim hover:text-text-label'
          )}
        >
          {name}
        </button>
      ))}
    </span>
  );

  const zerosButton = (
    <button
      onClick={() => setShowZeros(!showZeros)}
      aria-pressed={showZeros}
      title={
        showZeros
          ? 'Live shows the slots at 0 too. Click to hide them'
          : 'Show the slots at 0 too, to turn the mouse wheel over them'
      }
      className={cn(
        'h-[18px] px-1.5 rounded border text-[10px] font-semibold leading-none cursor-pointer transition-colors',
        showZeros
          ? 'border-text-primary text-text-primary'
          : 'border-border text-text-dim hover:text-text-label'
      )}
    >
      Show 0s
    </button>
  );

  return (
    <div
      className={
        isPinned
          ? 'panel-content h-full flex flex-col overflow-hidden'
          : 'panel-content w-[420px] h-full bg-bg-primary border-l border-border-subtle flex flex-col overflow-hidden'
      }
      style={{ fontSize: (allocFontSize ?? panelFontSize) + 'px' }}
    >
      <PanelHeader
        icon={<AllocIcon size={12} />}
        title={title}
        badge={zerosButton}
        panel="alloc"
        mode={mode}
      />
      {allocTab === 'combat' ? (
        <CombatBoard pinned={isPinned} key={`combat-${activeCharacter}`} />
      ) : (
        <MagicBoard pinned={isPinned} key={`magic-${activeCharacter}`} />
      )}
    </div>
  );
});
