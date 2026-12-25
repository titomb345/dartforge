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
  pointsLeft,
  setupInUse,
  type Rows,
  type Setup,
  type SlotValues,
} from '../lib/allocBoard';
import { cn } from '../lib/cn';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { FontSizeControl } from './FontSizeControl';
import { MenuButton, menuItemClass, panelIconClass } from './MenuButton';
import { PanelHeader } from './PanelHeader';
import { PopoverMenu } from './PopoverMenu';
import { MudButton } from './shared';
import {
  AllocIcon,
  CheckIcon,
  ChevronDownSmallIcon,
  ChevronLeftIcon,
  CopyIcon,
  GearIcon,
} from './icons';

/* ------------------------------------------------------------------ */
/*  Slots                                                              */
/* ------------------------------------------------------------------ */

interface SlotMeta {
  key: string;
  name: string;
  short: string;
  color: string;
}

/** Far apart on purpose: two parts side by side must never look alike */
const COMBAT_META: SlotMeta[] = (
  [
    ['bonus', 'Bonus', '#ff6b6b'],
    ['daring', 'Daring', '#ff9ff3'],
    ['speed', 'Speed', '#ffd43b'],
    ['aiming', 'Aim', '#69db7c'],
    ['parry', 'Parry', '#4dabf7'],
    ['control', 'Control', '#b197fc'],
  ] as [AllocSlot, string, string][]
).map(([key, name, color]) => ({ key, name, color, short: SLOT_SHORT[key].toUpperCase() }));

const MAGIC_META: SlotMeta[] = (
  [
    ['air', 'Air', '#a5f3fc'],
    ['fire', 'Fire', '#ff7a5c'],
    ['water', 'Water', '#4dabf7'],
    ['earth', 'Earth', '#94d82d'],
  ] as [MagicSlot, string, string][]
).map(([key, name, color]) => ({ key, name, color, short: MAGIC_SLOT_SHORT[key].toUpperCase() }));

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
}: {
  slots: SlotMeta[];
  total: number;
  leftName: string;
  now: SlotValues | undefined;
  was: SlotValues | undefined;
}) {
  const keys = slots.map((s) => s.key);
  const left = pointsLeft(keys, now, total);
  return (
    <div className="flex gap-[2px] h-[2.2em] min-w-0">
      {barParts(keys, now, was).map((part) => {
        const slot = slots.find((s) => s.key === part.slot)!;
        const changed = part.was !== null;
        return (
          <div
            key={part.slot}
            data-slot={part.slot}
            className="alloc-part flex flex-col items-center justify-center overflow-hidden rounded-[3px] leading-none whitespace-nowrap"
            style={{
              flex: `${part.value} 1 0`,
              minWidth: '1.9em',
              // Color where it tells the parts apart, dark behind the number
              background: `color-mix(in srgb, ${slot.color} 15%, transparent)`,
              boxShadow: `inset 0 0 0 ${changed ? '2px #fff' : `1px ${slot.color}`}`,
            }}
            title={`${slot.name} ${changed ? `${part.was} → ` : ''}${part.value}`}
          >
            <span className="font-bold text-text-label" style={{ fontSize: '0.66em' }}>
              <span className="alloc-long">{slot.name.toUpperCase()}</span>
              <span className="alloc-short">{slot.short}</span>
            </span>
            <span className="font-bold tabular-nums text-text-primary">
              {changed && <span className="alloc-was opacity-70">{part.was} → </span>}
              {part.value}
            </span>
          </div>
        );
      })}
      {left > 0 && (
        <div
          className="flex flex-col items-center justify-center overflow-hidden rounded-[3px] border border-dashed border-border text-text-dim leading-none whitespace-nowrap"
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

/** −/value/+ of one slot. The value is typed after a click or Tab, Shift steps by 5. */
function Stepper({
  slot,
  value,
  was,
  onChange,
}: {
  slot: SlotMeta;
  value: number;
  /** What the game holds: the number is marked while it is another one */
  was: number;
  onChange: (change: SlotChange) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const cancelled = useRef(false);
  const startTyping = () => {
    cancelled.current = false;
    setTyped(String(value));
  };
  const step = (sign: 1 | -1) => (
    <button
      tabIndex={-1} // Tab goes from number to number
      onClick={(e) => onChange({ by: sign * (e.shiftKey ? 5 : 1) })}
      className={cn(
        'w-[22px] shrink-0 self-stretch text-[12px] text-text-label hover:bg-bg-secondary cursor-pointer transition-colors',
        sign > 0 ? 'hover:text-green' : 'hover:text-red'
      )}
      title={sign > 0 ? '+1 (Shift: +5)' : '−1 (Shift: −5)'}
      aria-label={`${slot.name} ${sign > 0 ? 'up' : 'down'}`}
    >
      {sign > 0 ? '+' : '−'}
    </button>
  );
  return (
    <div
      className="flex items-center min-w-0 h-[2.4em] rounded bg-bg-canvas/60 overflow-hidden"
      style={{ borderLeft: `3px solid ${slot.color}` }}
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
          onChange={(e) => setTyped(e.target.value.replace(/[^0-9]/g, ''))}
          onBlur={() => {
            const n = parseInt(typed, 10);
            if (!cancelled.current && !isNaN(n) && n !== value) onChange({ to: n });
            setTyped(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              cancelled.current = true;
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
          title="Click to type a number, Tab for the next one"
        >
          <span className="text-text-label" style={{ fontSize: '0.66em' }}>
            {slot.name}
          </span>
          <span
            className={cn(
              'text-[11px] font-semibold tabular-nums',
              value !== was ? 'text-amber' : value > 0 ? 'text-text-primary' : 'text-text-dim'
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
  viewed,
  inUse,
  onView,
  onUse,
  useText,
}: {
  setups: readonly Setup[];
  viewed: Setup | null;
  inUse: Setup | null;
  onView: (id: string) => void;
  onUse: (id: string) => void;
  useText: string;
}) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const close = useCallback(() => setAt(null), []);
  const shown = viewed ?? inUse;
  const ticked = shown !== null && shown.id === inUse?.id;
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
            ? `${shown.name}${ticked ? ': set in the game now' : ': not what is set in the game now'}`
            : 'Your saved profiles'
        }
      >
        {ticked && (
          <span className="shrink-0 text-green">
            <CheckIcon size={10} />
          </span>
        )}
        <span className="flex-1 min-w-0 truncate text-left">
          {shown ? shown.name || 'unnamed' : setups.length > 0 ? 'Profiles' : 'No profiles yet'}
        </span>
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
                    isSet ? 'text-green' : 'text-text-label hover:text-text-primary'
                  )}
                  title={`Look at ${s.name}`}
                >
                  <span className="shrink-0 w-[11px]">{isSet && <CheckIcon size={10} />}</span>
                  <span className="truncate">{s.name || 'unnamed'}</span>
                </button>
                {!isSet && (
                  <MudButton
                    data-use={s.id}
                    accent="green"
                    size="sm"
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

/** A setup's name, renamed after a click */
function SetupName({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const cancelled = useRef(false);
  if (typed === null) {
    return (
      <button
        onClick={() => {
          cancelled.current = false;
          setTyped(name);
        }}
        className="flex-1 min-w-0 truncate text-left text-[11px] text-text-heading hover:text-text-primary cursor-text"
        title={`${name || 'unnamed'} (click to rename)`}
      >
        {name || 'unnamed'}
      </button>
    );
  }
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
        setTyped(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      className="flex-1 min-w-0 w-full px-1 text-[11px] rounded border border-border bg-bg-canvas text-text-primary outline-none"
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
  setups: readonly Setup[];
  /** The setup looked at; null: what is set now */
  viewed: Setup | null;
  emptyText: string;
  onView: (id: string | null) => void;
  /** Change a slot on these rows, of the setup looked at or of the live ones */
  onEdit: (rows: string[], slot: string, change: SlotChange) => void;
  onUndo: () => void;
  /** Send the changes, of one row or all; `saveTo`: into that setup too */
  onSend: (row?: string, saveTo?: string) => void;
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
  const [everyRow, setEveryRow] = useState(false);

  const shown = (row: string): SlotValues | undefined =>
    viewed ? viewed.rows[row] : (draft[row] ?? live[row]);
  // What Clear emptied, to put it back: a profile's numbers have no other undo
  const [cleared, setCleared] = useState<{ from: string | null; rows: Rows } | null>(null);
  /** The rows a change made on `row` is for */
  const targets = (row: string) => (everyRow ? [...rows] : [row]);
  const isEmpty = (row: string) => pointsLeft(keys, shown(row), p.total) === p.total;
  const canUnclear =
    cleared !== null &&
    cleared.from === (viewed?.id ?? null) &&
    Object.keys(cleared.rows).every(isEmpty);
  const clear = (which: string[]) => {
    setCleared({
      from: viewed?.id ?? null,
      rows: Object.fromEntries(which.map((row) => [row, shown(row) ?? {}])),
    });
    for (const key of keys) onEdit(which, key, { to: 0 });
  };
  const unclear = () => {
    for (const [row, values] of Object.entries(cleared?.rows ?? {}))
      for (const key of keys) onEdit([row], key, { to: values[key] ?? 0 });
    setCleared(null);
  };

  const inUse = useMemo(() => setupInUse(keys, rows, live, setups), [keys, rows, live, setups]);
  const changes = countChanges(keys, rows, live, draft);
  // The setup the changes started from: one loaded into Live, or else the one in use
  const [loadedId, setLoadedId] = useState<string | null>(null);
  useEffect(() => {
    if (changes === 0) setLoadedId(null);
  }, [changes]);
  const base = setups.find((s) => s.id === loadedId) ?? inUse;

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
          {changes > 0 && (
            <span className="absolute -top-[3px] -right-[3px] w-[6px] h-[6px] rounded-full bg-amber" />
          )}
        </button>
        <SetupPicker
          setups={setups}
          viewed={viewed}
          inUse={inUse}
          onView={p.onView}
          onUse={p.onUse}
          useText={setText}
        />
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
                {item('+live', 'Save Live as a new profile', p.onSaveNew)}
                {item('+empty', 'New empty profile', p.onCreate)}
                {setups.length > 0 && (
                  <div className="mt-1 pt-1 px-2 border-t border-border-dim text-[10px] text-text-dim">
                    Save Live over
                  </div>
                )}
                {setups.map((s) => item(s.id, s.name || 'unnamed', () => p.onSaveOver(s.id)))}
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
        <div className={cn('min-h-0 overflow-auto px-2 py-1.5', p.pinned && 'flex-1')}>
          <div className="flex flex-col gap-2.5">
            {rows.map((row) => (
              <div key={row}>
                <button
                  data-row={row}
                  aria-expanded={open === row}
                  onClick={() => setOpen(open === row ? null : row)}
                  className="group/row block w-full text-left cursor-pointer"
                  title={open === row ? undefined : `Change ${row}`}
                >
                  <span
                    className={cn(
                      'block mb-0.5 text-[10px] leading-none group-hover/row:text-text-primary',
                      open === row ? 'text-text-primary font-semibold' : 'text-text-label'
                    )}
                  >
                    {row}
                    {!viewed && draft[row] && (
                      <span
                        className="inline-block ml-1.5 mb-px w-[6px] h-[6px] rounded-full bg-amber align-middle"
                        title="Changed, not set in the game yet"
                      />
                    )}
                  </span>
                  <RowBar
                    slots={slots}
                    total={p.total}
                    leftName={p.leftName}
                    now={shown(row)}
                    was={viewed ? undefined : live[row]}
                  />
                </button>
                <Accordion open={open === row}>
                  <div className="flex flex-col gap-1 pt-1 pb-2">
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
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      {rows.length > 1 && (
                        <MudButton
                          size="sm"
                          variant={everyRow ? 'accent' : 'ghost'}
                          className={everyRow ? undefined : '!text-text-label'}
                          aria-pressed={everyRow}
                          onClick={() => setEveryRow(!everyRow)}
                          title="Change every limb at once"
                        >
                          {everyRow && '✓ '}All limbs
                        </MudButton>
                      )}
                      {canUnclear && row in cleared.rows ? (
                        <MudButton
                          size="sm"
                          variant="ghost"
                          className="!text-text-label"
                          onClick={unclear}
                          title="Put the numbers back"
                        >
                          Undo clear
                        </MudButton>
                      ) : (
                        <MudButton
                          size="sm"
                          variant="ghost"
                          className="!text-text-label"
                          disabled={targets(row).every(isEmpty)}
                          onClick={() => clear(targets(row))}
                          title={
                            everyRow && rows.length > 1
                              ? 'Every slot of every limb to 0'
                              : `Every slot of ${row} to 0`
                          }
                        >
                          Clear
                        </MudButton>
                      )}
                      <span className="flex-1" />
                      {rows.length > 1 &&
                        (viewed ? (
                          <MudButton
                            size="sm"
                            accent="green"
                            onClick={() => p.onUse(viewed.id, row)}
                            title={`Set only ${row} from ${viewed.name}, and leave the others`}
                          >
                            Set limb
                          </MudButton>
                        ) : (
                          draft[row] && (
                            <MudButton
                              size="sm"
                              accent="green"
                              onClick={() => p.onSend(row)}
                              title={`Set only ${row}, and leave the other changes`}
                            >
                              Set limb
                            </MudButton>
                          )
                        ))}
                    </div>
                  </div>
                </Accordion>
              </div>
            ))}
          </div>
        </div>
      )}

      {viewed ? (
        <div className="shrink-0 flex items-center gap-1 px-2 py-1 border-t border-border-dim">
          <SetupName
            key={viewed.id}
            name={viewed.name}
            onRename={(name) => p.onRename(viewed.id, name)}
          />
          <button
            onClick={() => p.onDuplicate(viewed.id)}
            className={panelIconClass}
            title="Copy this profile"
          >
            <CopyIcon size={10} />
          </button>
          <button
            onClick={() => {
              p.onLoad(viewed.id);
              setLoadedId(viewed.id);
            }}
            className={panelIconClass}
            title="Start from these numbers in Live, without sending them yet"
          >
            <ChevronLeftIcon size={10} />
          </button>
          <ConfirmDeleteButton
            key={`del-${viewed.id}`}
            onDelete={() => p.onDelete(viewed.id)}
            size={10}
            variant="fixed"
          />
          <MudButton
            accent="green"
            size="sm"
            className="ml-1"
            onClick={() => p.onUse(viewed.id)}
            title={`Set every limb from ${viewed.name}`}
          >
            {setText}
          </MudButton>
        </div>
      ) : (
        changes > 0 && (
          <div className="shrink-0 flex items-center gap-1 px-2 py-1 border-t border-border-dim">
            <span className="flex-1 min-w-0 truncate text-[10px] text-amber">
              {changes} changed
            </span>
            <MudButton variant="ghost" size="sm" className="!text-text-label" onClick={p.onUndo}>
              Undo
            </MudButton>
            {base && (
              <MudButton
                accent="green"
                size="sm"
                onClick={() => p.onSend(undefined, base.id)}
                title={`Set them in the game, and save them in ${base.name}`}
              >
                Set + save
              </MudButton>
            )}
            <MudButton
              accent="green"
              size="sm"
              onClick={() => p.onSend()}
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
      setups={setups}
      viewed={viewed}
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
      onSend={a.sendDraft}
      onUse={(id, limb) => {
        if (limb) return a.applyLimb(id, limb);
        a.applyAll(id);
        a.undoDraft();
        setView('live');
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
      setups={setups}
      viewed={viewed}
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
      onSend={(_, saveTo) => a.sendMagicDraft(saveTo)}
      onUse={(id) => {
        a.applyMagic(id);
        a.undoMagicDraft();
        setMagicView('live');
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
  const { allocTab, setAllocTab, activeCharacter } = useAllocContext();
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

  return (
    <div
      className={
        isPinned
          ? 'panel-content h-full flex flex-col overflow-hidden'
          : 'panel-content w-[420px] h-full bg-bg-primary border-l border-border-subtle flex flex-col overflow-hidden'
      }
      style={{ fontSize: (allocFontSize ?? panelFontSize) + 'px' }}
    >
      <PanelHeader icon={<AllocIcon size={12} />} title={title} panel="alloc" mode={mode} />
      {allocTab === 'combat' ? (
        <CombatBoard pinned={isPinned} key={`combat-${activeCharacter}`} />
      ) : (
        <MagicBoard pinned={isPinned} key={`magic-${activeCharacter}`} />
      )}
    </div>
  );
});
