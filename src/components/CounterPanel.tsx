import { memo, useMemo, useState } from 'react';
import { useImproveCounterContext } from '../contexts/ImproveCounterContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { useSecondTick } from '../hooks/useSecondTick';
import { cn } from '../lib/cn';
import { pastPeriods, readCount } from '../lib/counterPeriods';
import { lookUpSkill } from '../lib/skillLookup';
import { panelRootClass, shortTime } from '../lib/panelUtils';
import type { PinnablePanelProps } from '../types';
import type { ImproveCounter } from '../types/counter';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CounterIcon,
  GearIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  UnarchiveIcon,
} from './icons';
import { MenuButton, MenuDeleteItem, menuItemClass, menuLineClass } from './MenuButton';
import { PanelHeader } from './PanelHeader';
import { MudNumberInput, ToggleSwitch } from './shared';
import { RenameInput, TitleTabs } from './TitleTabs';

/** Bars in the strip, the current period's included */
const STRIP_BARS = 24;
/** The mouse wheel over the bars moves them by this many */
const WHEEL_BARS = 3;
const STRIP_HEIGHT = 20;

type Rate = 'period' | 'hour';
const RATE_KEY = 'counterListRate';

type SortKey = 'name' | 'now' | 'count' | 'rate';
interface Sort {
  key: SortKey;
  dir: 'asc' | 'desc';
}

const impsText = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'imp' : 'imps'}`;
/** So long after a clearing the list offers to undo it (counted time);
 *  after that only the gear menu does */
const UNDO_SHOWN_MS = 10 * 60_000;

/** Countdown as m:ss */
function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export const CounterPanel = memo(function CounterPanel({ mode = 'slideout' }: PinnablePanelProps) {
  const ctx = useImproveCounterContext();
  const { counters, activeCounterId, periodLengthMinutes } = ctx;
  const { panelFontSize } = useAppSettingsContext();
  const { activeCharacter } = useSkillTrackerContext();

  const [renaming, setRenaming] = useState<string | null>(null);
  /** The list of archived counters, or one of them, in place of the current one */
  const [old, setOld] = useState<'list' | { id: string } | null>(null);
  const [rate, setRate] = useState<Rate>(() =>
    localStorage.getItem(RATE_KEY) === 'hour' ? 'hour' : 'period'
  );
  const [sort, setSort] = useState<Sort>({ key: 'count', dir: 'desc' });

  const live = useMemo(
    () => counters.filter((c) => !c.archived).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [counters]
  );
  // Newest first
  const archived = useMemo(
    () =>
      counters
        .filter((c) => c.archived)
        .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? '')),
    [counters]
  );
  const current = live.find((c) => c.id === activeCounterId) ?? null;
  const viewed = old && old !== 'list' ? archived.find((c) => c.id === old.id) : undefined;
  const showList = old !== null && !viewed && archived.length > 0;
  const renamed = live.find((c) => c.id === renaming);

  const select = (id: string) => {
    setOld(null);
    ctx.setActiveCounterId(id);
  };
  const add = () => {
    setOld(null);
    setRenaming(ctx.createCounter(`Counter ${counters.length + 1}`));
  };
  const pickRate = (next: Rate) => {
    setRate(next);
    localStorage.setItem(RATE_KEY, next);
  };
  const pickSort = (key: SortKey) =>
    setSort((now) =>
      now.key === key
        ? { key, dir: now.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'name' ? 'asc' : 'desc' }
    );
  const list = { rate, onRate: pickRate, sort, onSort: pickSort };

  const menu = (
    <MenuButton
      icon={<GearIcon size={12} />}
      title="Period notes and length, new, rename, archive, old counters"
      className="min-w-[205px] max-h-[420px]"
    >
      {(close) => {
        const item = (label: React.ReactNode, onClick: () => void) => (
          <button
            onClick={() => {
              onClick();
              close();
            }}
            className={menuItemClass}
          >
            {label}
          </button>
        );
        return (
          <>
            {current && (
              <label
                className={cn(menuItemClass, 'justify-between')}
                title={`At the end of each period of "${current.name}", write what it held in the game window`}
              >
                Note in game each period
                <ToggleSwitch
                  checked={current.notePeriods === true}
                  onChange={(on) => ctx.setNotePeriods(current.id, on)}
                  accent="#f59e0b"
                />
              </label>
            )}
            <div
              className={cn(menuItemClass, 'justify-between cursor-default')}
              title="1 to 60 minutes, for all counters"
            >
              Period length
              <span className="flex items-center gap-1 text-text-dim">
                <MudNumberInput
                  accent="orange"
                  size="sm"
                  value={periodLengthMinutes}
                  onChange={ctx.setPeriodLength}
                  min={1}
                  max={60}
                  className="w-[44px]"
                />
                min
              </span>
            </div>
            <div className={menuLineClass} />
            {item('New counter', add)}
            {current && item(`Rename ${current.name}`, () => setRenaming(current.id))}
            {current?.cleared &&
              item(`Undo clear (${impsText(current.cleared.totalImps)})`, () =>
                ctx.undoClearCounter(current.id)
              )}
            {current &&
              current.status !== 'stopped' &&
              item(`Stop ${current.name}`, () => ctx.stopCounter(current.id))}
            {current &&
              live.length > 1 &&
              item(`Archive ${current.name}`, () => ctx.archiveCounter(current.id))}
            {archived.length > 0 &&
              item(
                <>
                  Old counters
                  <span className="ml-auto flex items-center gap-1 text-text-dim">
                    {archived.length} <ChevronRightIcon size={8} />
                  </span>
                </>,
                () => setOld('list')
              )}
            {current && live.length > 1 && (
              <>
                <div className={menuLineClass} />
                <MenuDeleteItem
                  label={`Delete ${current.name}`}
                  onDelete={() => {
                    ctx.deleteCounter(current.id);
                    close();
                  }}
                />
              </>
            )}
          </>
        );
      }}
    </MenuButton>
  );

  return (
    <div className={panelRootClass(mode === 'pinned')}>
      <PanelHeader
        icon={
          <span className="shrink-0">
            <CounterIcon size={12} />
          </span>
        }
        title={
          renamed ? (
            <RenameInput
              key={renamed.id}
              label="Counter name"
              className="border-amber/40"
              value={renamed.name}
              onDone={(name) => {
                if (name) ctx.renameCounter(renamed.id, name);
                setRenaming(null);
              }}
            />
          ) : live.length > 0 ? (
            <TitleTabs
              tabs={live.map((c) => ({
                id: c.id,
                name: c.name,
                mark: c.status !== 'running' && <PauseIcon size={7} />,
                title: `${c.name}${c.status === 'running' ? '' : ` (${c.status})`}\nDouble-click to rename, drag to move`,
                extra: c.totalImps.toLocaleString(),
              }))}
              accent="border-amber"
              currentId={old ? null : activeCounterId}
              onSelect={select}
              onRename={setRenaming}
              onReorder={ctx.reorderCounters}
            />
          ) : (
            'Counters'
          )
        }
        panel="counter"
        mode={mode}
      />

      {showList || viewed ? (
        <>
          <div className="flex items-center pl-1 pr-1.5 h-[29px] border-b border-border-subtle shrink-0">
            <button
              onClick={() => setOld(viewed ? 'list' : null)}
              title={viewed ? 'Back to the old counters' : 'Back'}
              className="flex-1 min-w-0 flex items-center gap-1.5 h-[22px] px-1 text-[11px] font-semibold text-text-label hover:text-text-primary cursor-pointer"
            >
              <ChevronLeftIcon size={9} />
              <span className="truncate">{viewed ? viewed.name : 'Old counters'}</span>
              {!viewed && <span className="text-text-dim font-normal">{archived.length}</span>}
            </button>
            {viewed && (
              <button
                onClick={() => {
                  ctx.unarchiveCounter(viewed.id);
                  setOld(null);
                }}
                title="Put it back among your counters"
                className="flex items-center gap-1 px-1.5 text-[10px] text-text-dim hover:text-green cursor-pointer transition-colors"
              >
                <UnarchiveIcon size={9} /> Restore
              </button>
            )}
          </div>
          {viewed ? (
            <Readout counter={viewed} fontSize={panelFontSize} {...list} />
          ) : (
            <OldCounters
              counters={archived}
              fontSize={panelFontSize}
              onOpen={(id) => setOld({ id })}
              onRestore={(id) => {
                ctx.unarchiveCounter(id);
                setOld(null);
              }}
              onDelete={ctx.deleteCounter}
            />
          )}
        </>
      ) : current ? (
        <Readout counter={current} fontSize={panelFontSize} menu={menu} {...list} />
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 px-4 text-[11px] text-text-dim text-center">
          {!activeCharacter ? (
            'Log in to use counters. They are kept per character.'
          ) : (
            <>
              {live.length > 0 ? 'Pick a counter above.' : 'No counters yet.'}
              <button
                onClick={add}
                className="text-amber border border-amber/40 rounded px-2 py-1 cursor-pointer hover:bg-amber/10 transition-colors"
              >
                New counter
              </button>
              {archived.length > 0 && (
                <button
                  onClick={() => setOld('list')}
                  className="hover:text-text-label cursor-pointer"
                >
                  Old counters ({archived.length})
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
});

/** A counter's numbers and skills. Everything in here moves while it runs. */
function Readout({
  counter,
  fontSize,
  menu,
  rate,
  onRate,
  sort,
  onSort,
}: {
  counter: ImproveCounter;
  fontSize: number;
  /** Left out for an archived counter, which can only be looked at */
  menu?: React.ReactNode;
  rate: Rate;
  onRate: (rate: Rate) => void;
  sort: Sort;
  onSort: (key: SortKey) => void;
}) {
  const ctx = useImproveCounterContext();
  const { periodLengthMinutes: minutes } = ctx;
  useSecondTick(counter.status === 'running');

  const elapsed = ctx.getElapsedMs(counter);
  const period = ctx.getPeriodProgress(counter);
  const running = counter.status === 'running';
  const start = counter.status === 'paused' ? ctx.resumeCounter : ctx.startCounter;

  return (
    <>
      <div className="flex items-center gap-1 pl-1.5 pr-1.5 pt-1 shrink-0">
        {menu && (
          <button
            onClick={() => (running ? ctx.pauseCounter : start)(counter.id)}
            title={running ? 'Pause' : counter.status === 'paused' ? 'Resume' : 'Start'}
            className={cn(
              'shrink-0 flex items-center justify-center w-5 h-5 rounded border cursor-pointer transition-colors',
              running
                ? 'text-amber border-amber/30 hover:bg-amber/10'
                : 'text-green border-green/30 hover:bg-green/10'
            )}
          >
            {running ? <PauseIcon size={8} /> : <PlayIcon size={8} />}
          </button>
        )}
        <div className="flex-1 min-w-0 overflow-hidden flex items-center font-mono">
          <Stat value={counter.totalImps.toLocaleString()} unit="imps" amber />
          <Stat
            value={ctx.getPerPeriodRate(counter).toFixed(1)}
            unit={`/${minutes}m`}
            title={`Average per ${minutes} minutes. Click to show it for each skill`}
            on={rate === 'period'}
            onClick={() => onRate('period')}
          />
          <Stat
            value={ctx.getPerHourRate(counter).toFixed(1)}
            unit="/hr"
            title="Average per hour. Click to show it for each skill"
            on={rate === 'hour'}
            onClick={() => onRate('hour')}
          />
        </div>
        {menu && (counter.totalImps > 0 || counter.accumulatedMs > 0) && (
          <ConfirmDeleteButton
            key={counter.id}
            onDelete={() => ctx.clearCounter(counter.id)}
            icon={<RotateCcwIcon size={11} />}
            confirmText="Clear?"
            title="Clear: back to zero"
            variant="fixed"
          />
        )}
        {menu}
      </div>

      <div className="flex items-end gap-2 px-2.5 pt-0.5 pb-[5px] border-b border-border-subtle shrink-0 text-[10px] leading-[1.2] font-mono tabular-nums whitespace-nowrap">
        <span className="text-text-label" title="Time it has counted">
          {shortTime(elapsed)}
        </span>
        <PeriodStrip
          key={counter.id}
          past={pastPeriods(counter, minutes)}
          now={period.active ? period.imps : null}
          minutes={minutes}
        />
        {period.active && (
          <span title={`This period: ${period.imps} so far, ${clock(period.remainingMs)} to go`}>
            <span className="font-semibold text-amber">{period.imps}</span>
            <span className="text-text-dim"> now · </span>
            <span className="text-text-label">{clock(period.remainingMs)}</span>
          </span>
        )}
      </div>

      <div
        className="panel-content flex-1 min-h-0 overflow-y-auto"
        style={{ fontSize: fontSize + 'px' }}
      >
        <SkillList
          counter={counter}
          elapsed={elapsed}
          showNow={period.active}
          rate={rate}
          sort={sort}
          onSort={onSort}
          editable={!!menu}
        />
        {menu && counter.cleared && elapsed < UNDO_SHOWN_MS && (
          <button
            onClick={() => ctx.undoClearCounter(counter.id)}
            title="Back to what it held before you cleared it, together with what came since"
            className={listButton}
          >
            Undo clear ({impsText(counter.cleared.totalImps)})
          </button>
        )}
        {menu && <AddSkill key={counter.id} counter={counter} />}
      </div>
    </>
  );
}

function Stat({
  value,
  unit,
  amber,
  title,
  on,
  onClick,
}: {
  value: string;
  unit: string;
  amber?: boolean;
  title?: string;
  on?: boolean;
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={cn(
        'shrink-0 inline-flex items-baseline gap-[3px] px-[5px] py-px rounded',
        onClick && 'cursor-pointer',
        on ? 'bg-amber/10' : onClick && 'hover:bg-bg-secondary/60'
      )}
    >
      <span
        className={cn(
          'text-[14px] font-bold tabular-nums',
          amber ? 'text-amber' : 'text-text-primary'
        )}
      >
        {value}
      </span>
      <span className={cn('text-[9px]', on ? 'text-amber' : 'text-text-dim')}>{unit}</span>
    </Tag>
  );
}

/** One bar per period, the current one last and bright */
function PeriodStrip({
  past,
  now,
  minutes,
}: {
  past: number[];
  now: number | null;
  minutes: number;
}) {
  /** Looked back by this many bars */
  const [wanted, setBack] = useState(0);
  const all = now === null ? past : [...past, now];
  const furthest = Math.max(0, all.length - STRIP_BARS);
  const back = Math.min(wanted, furthest);
  const look = (by: number) =>
    setBack((b) => Math.max(0, Math.min(furthest, Math.min(b, furthest) + by)));
  const end = all.length - back;
  const bars = all.slice(Math.max(0, end - STRIP_BARS), end);
  const top = Math.max(1, ...bars);
  const step = (by: number, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => look(by)}
      className={cn(
        'absolute bottom-0 h-full w-3 items-center justify-center bg-bg-primary text-text-label hover:text-text-primary cursor-pointer',
        by > 0 ? 'left-0' : 'right-0',
        // (While one looks back, both show that there is more)
        back > 0 ? 'flex' : 'hidden group-hover/strip:flex'
      )}
    >
      {icon}
    </button>
  );
  return (
    <span
      className={cn(
        'group/strip relative flex-1 min-w-0 flex items-end gap-[2px] border-b border-border-dim',
        back > 0 && 'px-3'
      )}
      style={{ height: STRIP_HEIGHT }}
      onWheel={(e) => look((e.deltaY || e.deltaX) < 0 ? WHEEL_BARS : -WHEEL_BARS)}
    >
      {back < furthest && step(STRIP_BARS / 2, 'Earlier periods', <ChevronLeftIcon size={8} />)}
      {back > 0 && step(-STRIP_BARS / 2, 'Later periods', <ChevronRightIcon size={8} />)}
      {bars.map((imps, i) => {
        const ago = bars.length - 1 - i + back + (now === null ? 1 : 0);
        return (
          <span
            key={ago}
            data-period-bar
            title={
              ago === 0
                ? `This period: ${imps}`
                : `${imps} in ${minutes} minutes, ${ago} ${ago === 1 ? 'period' : 'periods'} ago`
            }
            className="flex-1 max-w-[9px] h-full flex items-end"
          >
            <span
              className={cn(
                'w-full rounded-t-[2px]',
                ago === 0 ? 'bg-amber' : imps > 0 ? 'bg-amber/40' : 'bg-text-dim/40'
              )}
              style={{ height: imps > 0 ? Math.max(2, (imps / top) * (STRIP_HEIGHT - 1)) : 1 }}
            />
          </span>
        );
      })}
    </span>
  );
}

const listButton =
  'block px-2.5 py-0.5 text-[11px] text-text-dim hover:text-text-label cursor-pointer transition-colors';

/** Improves of a skill that is not on the list */
function AddSkill({ counter }: { counter: ImproveCounter }) {
  const { setSkillCount } = useImproveCounterContext();
  const { skillData } = useSkillTrackerContext();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const done = (text: string | null) => {
    const m = text && /^(.*?)(?:[\s+]+(\d{1,7}))?$/.exec(text);
    if (m) {
      const owned = [...Object.keys(counter.skills), ...Object.keys(skillData.skills)];
      const { name, several } = lookUpSkill(m[1], owned);
      if (!name) {
        setProblem(
          several.length > 0
            ? `Which one: ${several.slice(0, 4).join(', ')}${several.length > 4 ? '...' : '?'}`
            : `No skill called "${m[1]}".`
        );
        return;
      }
      setSkillCount(counter.id, name, (counter.skills[name] ?? 0) + Number(m[2] ?? 1));
    }
    setProblem(null);
    setOpen(false);
  };
  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className={listButton}>
        + Add imps to a skill
      </button>
    );
  }
  return (
    <div className="px-1.5 py-0.5 text-[11px]">
      <div className="flex">
        <RenameInput
          value=""
          label="Skill and how many improves"
          placeholder="Skill and imps, like parry 2"
          className="border-amber/40"
          onDone={done}
        />
      </div>
      {problem && <div className="px-1 pt-0.5 text-text-dim">{problem}</div>}
    </div>
  );
}

const NUMBER_CELL = 'shrink-0 text-right font-mono tabular-nums relative';
const COLUMN = { now: 'w-[34px]', count: 'w-[48px]', rate: 'w-[46px]' };

function SkillList({
  counter,
  elapsed,
  showNow,
  rate,
  sort,
  onSort,
  editable,
}: {
  counter: ImproveCounter;
  elapsed: number;
  /** A period is open: say what each skill gained in it */
  showNow: boolean;
  rate: Rate;
  sort: Sort;
  onSort: (key: SortKey) => void;
  /** Counts can be typed over */
  editable: boolean;
}) {
  const { periodLengthMinutes, setSkillCount } = useImproveCounterContext();
  /** The skill whose count is typed over */
  const [editing, setEditing] = useState<string | null>(null);
  const { counterHotThreshold: hot, counterColdThreshold: cold } = useAppSettingsContext();

  const skills = useMemo(() => {
    const dir = sort.dir === 'asc' ? 1 : -1;
    const rows = Object.entries(counter.skills).map(([name, count]) => ({
      name,
      count,
      now: counter.periodSkills?.[name] ?? 0,
    }));
    // A skill's rate is its count over the same time as every other's
    const key = sort.key === 'rate' ? 'count' : sort.key;
    return rows.sort((a, b) =>
      key === 'name'
        ? a.name.localeCompare(b.name) * dir
        : (a[key] - b[key]) * dir || b.count - a.count || a.name.localeCompare(b.name)
    );
  }, [counter.skills, counter.periodSkills, sort]);

  if (skills.length === 0) {
    return (
      <div className="px-3 py-2.5 text-[11px] text-text-dim">
        {counter.status === 'running' ? 'No improves yet.' : 'Not counting. Press play to start.'}
      </div>
    );
  }

  const periods = elapsed / (periodLengthMinutes * 60_000);
  const hours = elapsed / 3_600_000;
  const top = Math.max(...skills.map((s) => s.count));
  const head = (key: SortKey, label: string, width: string) => (
    <button
      onClick={() => onSort(key)}
      title={`Sort by ${{ name: 'name', now: 'this period', count: 'improves', rate: 'rate' }[key]}`}
      className={cn(
        'flex items-center gap-0.5 cursor-pointer transition-colors hover:text-text-label',
        key === 'name' ? 'flex-1 min-w-0' : 'shrink-0 justify-end',
        width,
        sort.key === key ? 'text-text-label' : 'text-text-dim'
      )}
    >
      {label}
      {sort.key === key &&
        (sort.dir === 'asc' ? <ChevronUpIcon size={7} /> : <ChevronDownIcon size={7} />)}
    </button>
  );

  return (
    <div className="pb-1">
      <div className="sticky top-0 z-10 flex items-center px-2.5 pt-[3px] pb-0.5 bg-bg-primary text-[9px]">
        {head('name', 'Skill', '')}
        {showNow && head('now', 'Now', COLUMN.now)}
        {head('count', 'Imps', COLUMN.count)}
        {head('rate', rate === 'hour' ? '/hr' : `/${periodLengthMinutes}m`, COLUMN.rate)}
      </div>
      {skills.map(({ name, count, now }) => {
        const perPeriod = periods > 0 ? count / periods : 0;
        const perHour = hours > 0 ? count / hours : 0;
        return (
          <div
            key={name}
            data-skill-row
            className={cn(
              'relative flex items-center mx-1.5 px-1 py-0.5 rounded-[3px] hover:bg-bg-secondary/50 text-[11px]',
              hot > 0 && perPeriod >= hot
                ? 'skill-hot'
                : cold > 0 && perPeriod > 0 && perPeriod <= cold && 'skill-cold'
            )}
          >
            {/* Against the skill with the most */}
            <span
              aria-hidden
              className="absolute inset-y-px left-0 rounded-[3px] bg-amber/[0.08] pointer-events-none"
              style={{ width: `${(count / top) * 100}%` }}
            />
            <span
              className="relative flex-1 min-w-0 truncate mr-1.5 text-text-primary"
              title={name}
            >
              {name}
            </span>
            {showNow && (
              <span className={cn(NUMBER_CELL, COLUMN.now, 'text-amber')}>
                {now > 0 && `+${now}`}
              </span>
            )}
            {editable && editing === name ? (
              <span className={cn('relative shrink-0 flex', COLUMN.count)}>
                <RenameInput
                  value={String(count)}
                  label={`Improves of ${name}`}
                  className="h-[18px]! px-1! text-right font-mono border-amber/40"
                  onDone={(text) => {
                    const next = text === null ? null : readCount(text, count);
                    if (next !== null && next !== count) setSkillCount(counter.id, name, next);
                    setEditing(null);
                  }}
                />
              </span>
            ) : editable ? (
              <button
                onClick={() => setEditing(name)}
                title="Click to change it: a new count, or +2 or -1. 0 takes the skill off the list"
                className={cn(
                  NUMBER_CELL,
                  COLUMN.count,
                  'text-text-primary cursor-pointer hover:text-amber hover:underline'
                )}
              >
                {count.toLocaleString()}
              </button>
            ) : (
              <span className={cn(NUMBER_CELL, COLUMN.count, 'text-text-primary')}>
                {count.toLocaleString()}
              </span>
            )}
            <span className={cn('skill-rate', NUMBER_CELL, COLUMN.rate, 'text-text-label')}>
              {rate === 'hour' ? perHour.toFixed(1) : perPeriod.toFixed(2)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Archived counters side by side */
function OldCounters({
  counters,
  fontSize,
  onOpen,
  onRestore,
  onDelete,
}: {
  counters: ImproveCounter[];
  fontSize: number;
  onOpen: (id: string) => void;
  onRestore: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const { getPerHourRate } = useImproveCounterContext();
  return (
    <div
      className="panel-content flex-1 min-h-0 overflow-y-auto pb-1"
      style={{ fontSize: fontSize + 'px' }}
    >
      <div className="sticky top-0 z-10 flex px-2.5 pt-[3px] pb-0.5 bg-bg-primary text-[9px] text-text-dim">
        <span className="flex-1">Counter</span>
        <span className="w-[50px] text-right">Imps</span>
        <span className="w-[44px] text-right">/hr</span>
        <span className="w-[50px] text-right">Time</span>
      </div>
      {counters.map((c) => (
        <div
          key={c.id}
          className="group relative flex items-center mx-1.5 px-1 rounded-[3px] hover:bg-bg-secondary/50 text-[11px]"
        >
          <button
            onClick={() => onOpen(c.id)}
            title={`Look at ${c.name}`}
            className="flex-1 min-w-0 flex items-center py-0.5 text-left cursor-pointer"
          >
            <span className="flex-1 min-w-0 truncate mr-1.5 text-text-primary">{c.name}</span>
            <span className={cn(NUMBER_CELL, 'w-[50px] text-text-primary')}>
              {c.totalImps.toLocaleString()}
            </span>
            <span className={cn(NUMBER_CELL, 'w-[44px] text-text-label')}>
              {getPerHourRate(c).toFixed(1)}
            </span>
            <span className={cn(NUMBER_CELL, 'w-[50px] text-text-dim')}>
              {c.accumulatedMs >= 36_000_000
                ? `${Math.round(c.accumulatedMs / 3_600_000)}h`
                : shortTime(c.accumulatedMs)}
            </span>
          </button>
          {/* Over the time, so the columns keep their places */}
          <span className="absolute right-0 inset-y-0 hidden group-hover:flex items-center gap-1 px-1 bg-bg-secondary rounded-[3px]">
            <button
              onClick={() => onRestore(c.id)}
              title="Put it back among your counters"
              className="text-text-dim hover:text-green cursor-pointer"
            >
              <UnarchiveIcon size={9} />
            </button>
            <ConfirmDeleteButton onDelete={() => onDelete(c.id)} size={9} variant="fixed" />
          </span>
        </div>
      ))}
    </div>
  );
}
