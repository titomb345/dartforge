import { memo, useMemo, useState } from 'react';
import { useImproveCounterContext } from '../contexts/ImproveCounterContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { useSecondTick } from '../hooks/useSecondTick';
import { cn } from '../lib/cn';
import { pastPeriods, pastSkills, rateText, readCount } from '../lib/counterPeriods';
import { lookUpSkill } from '../lib/skillLookup';
import { skillTrends, trendTitle, type SkillTrend } from '../lib/skillTrends';
import { panelRootClass, shortTime } from '../lib/panelUtils';
import type { PinnablePanelProps } from '../types';
import type { ImproveCounter, PeriodSkills } from '../types/counter';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CounterIcon,
  ExpandIcon,
  GearIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  TrendIcon,
  UnarchiveIcon,
} from './icons';
import { CounterCharts } from './CounterCharts';
import { MenuButton, MenuDeleteItem, menuItemClass, menuLineClass } from './MenuButton';
import { PanelHeader } from './PanelHeader';
import { MudNumberInput, ToggleSwitch } from './shared';
import { RenameInput, TitleTabs } from './TitleTabs';

/** Bars in the strip, the current period's included */
const STRIP_BARS = 24;
/** The mouse wheel over the bars moves them by this many, with Shift by a whole strip */
const WHEEL_BARS = 3;
const STRIP_HEIGHT = 27;
const BAR_HEIGHT = 24;
/** A full bar holds at least so many: one improve must not look like a record */
const FULL_BAR = 4;
/** The same for the ground behind a skill's name */
const FULL_ROW = 10;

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
    let n = live.length + 1;
    while (counters.some((c) => c.name === `Counter ${n}`)) n++;
    const id = ctx.createCounter(`Counter ${n}`);
    // One is made to count what comes next
    ctx.startCounter(id);
    setRenaming(id);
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
    <div
      className={panelRootClass(mode === 'pinned')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || old === null) return;
        e.preventDefault();
        setOld(viewed ? 'list' : null);
      }}
    >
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
                // (The current one's button says it)
                mark: c.status !== 'running' && (old || c.id !== activeCounterId) && (
                  <PauseIcon size={7} />
                ),
                running: c.status === 'running',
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
              {live.length > 0
                ? 'Pick a counter above.'
                : 'A counter counts your improves, skill by skill, and how many you get in an hour.'}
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
  const past = pastPeriods(counter, minutes);
  const hasBars = past.length > 0;
  /** The bars show this skill: the one under the mouse, else the one clicked */
  const [pointed, setPointed] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  // (By the minute: it asks for some work)
  const openMinutes = period.active ? Math.floor(period.elapsedMs / 60_000) : 0;
  const current = !!menu;
  const trends = useMemo(
    () => (current ? skillTrends(counter, minutes, openMinutes) : NO_TRENDS),
    [current, counter, minutes, openMinutes]
  );
  const shown = [pointed, picked].find((s) => s !== null && s in counter.skills) ?? null;

  return (
    <>
      <div className="flex items-center gap-1 pl-1.5 pr-1.5 pt-1 shrink-0">
        {menu && (
          <button
            onClick={() => (running ? ctx.pauseCounter : start)(counter.id)}
            title={running ? 'Pause' : counter.status === 'paused' ? 'Resume' : 'Start'}
            className={cn(
              'shrink-0 flex items-center justify-center w-5 h-5 rounded cursor-pointer transition-colors',
              running
                ? 'text-text-label hover:text-text-primary hover:bg-bg-secondary'
                : 'text-green hover:bg-green/10'
            )}
          >
            {running ? <PauseIcon size={8} /> : <PlayIcon size={8} />}
          </button>
        )}
        <div className="flex-1 min-w-0 overflow-hidden flex items-center font-mono">
          <Stat
            value={counter.totalImps.toLocaleString()}
            unit={counter.totalImps === 1 ? 'imp' : 'imps'}
          />
          <Stat
            value={rateText(ctx.getPerPeriodRate(counter), elapsed)}
            unit={`/${minutes}m`}
            width="min-w-[56px]"
            title={`Average per ${minutes} minutes. Click to show it for each skill`}
            on={rate === 'period'}
            onClick={() => onRate('period')}
          />
          <Stat
            value={rateText(ctx.getPerHourRate(counter), elapsed)}
            unit="/hr"
            width="min-w-[50px]"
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
            className="h-[22px]! text-[10px]! px-0.5! border-transparent!"
          />
        )}
        {!menu && !hasBars && (
          <span className="text-[10px] font-mono text-text-label pr-1" title="Time it has counted">
            {shortTime(elapsed)}
          </span>
        )}
        {hasBars && (
          <button
            onClick={() => setLarge(true)}
            title="All bars and more charts in a large window"
            aria-label="Charts in a large window"
            className="shrink-0 flex items-center justify-center w-5 h-[22px] rounded text-text-dim hover:text-text-primary cursor-pointer"
          >
            <ExpandIcon size={11} />
          </button>
        )}
        {menu}
      </div>
      {large && <CounterCharts counterId={counter.id} onClose={() => setLarge(false)} />}

      {menu || hasBars ? (
        <div className="flex items-end gap-2 px-2.5 pt-0.5 pb-[5px] border-b border-border-subtle shrink-0 text-[10px] leading-[1.2] font-mono tabular-nums whitespace-nowrap">
          <span className="text-text-label" title="Time it has counted">
            {shortTime(elapsed)}
          </span>
          <PeriodStrip
            key={`${counter.id} ${minutes}`}
            past={past}
            pastBySkill={pastSkills(counter, minutes)}
            now={period.active ? period.imps : null}
            nowBySkill={counter.periodSkills ?? null}
            skill={shown}
            minutes={minutes}
            keptMinutes={
              past.length === 0 && counter.recentPeriods?.length
                ? counter.recentPeriodMinutes
                : undefined
            }
          >
            {period.active && (
              <span
                title={`This period: ${period.imps} so far, ${clock(period.remainingMs)} to go`}
              >
                <span className={period.imps > 0 ? 'font-semibold text-amber' : 'text-text-dim'}>
                  {period.imps}
                </span>
                <span className="text-text-dim"> now · </span>
                <span className="text-text-label">{clock(period.remainingMs)}</span>
              </span>
            )}
          </PeriodStrip>
        </div>
      ) : (
        <div className="h-[5px] border-b border-border-subtle shrink-0" />
      )}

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
          trends={trends}
          picked={picked}
          onPoint={setPointed}
          onPick={hasBars || period.active ? setPicked : undefined}
        />
        {menu && counter.cleared && elapsed < UNDO_SHOWN_MS && (
          <button
            onClick={() => ctx.undoClearCounter(counter.id)}
            title="Back to what it held before you cleared it, together with what came since"
            className={cn(listButton, 'text-text-heading!')}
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
  width,
  title,
  on,
  onClick,
}: {
  value: string;
  unit: string;
  /** Room for its digits, so that nothing beside it moves */
  width?: string;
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
        width,
        onClick && 'cursor-pointer',
        on ? 'bg-amber/10' : onClick && 'hover:bg-bg-secondary/60'
      )}
    >
      <span className="text-[14px] font-bold tabular-nums text-text-primary">{value}</span>
      <span className={cn('text-[9px]', on ? 'text-text-label' : 'text-text-dim')}>{unit}</span>
    </Tag>
  );
}

/**
 * One bar per period, the current one last and bright. With a skill, its part
 * of each bar is bright and the rest steps back.
 */
function PeriodStrip({
  past,
  pastBySkill,
  now,
  nowBySkill,
  skill,
  minutes,
  keptMinutes,
  children,
}: {
  past: number[];
  pastBySkill: PeriodSkills[];
  now: number | null;
  nowBySkill: PeriodSkills;
  skill: string | null;
  minutes: number;
  /** There are only bars of another length: this one */
  keptMinutes?: number;
  /** After the bars, while they show the present */
  children: React.ReactNode;
}) {
  /** Looked back by this many bars */
  const [wanted, setBack] = useState(0);
  const all = now === null ? past : [...past, now];
  const furthest = Math.max(0, all.length - STRIP_BARS);
  const back = Math.min(wanted, furthest);
  const look = (by: number) =>
    setBack((b) => Math.max(0, Math.min(furthest, Math.min(b, furthest) + by)));
  const end = all.length - back;
  const from = Math.max(0, end - STRIP_BARS);
  const bars = all.slice(from, end);
  const bySkill = (now === null ? pastBySkill : [...pastBySkill, nowBySkill]).slice(from, end);
  const top = Math.max(FULL_BAR, ...bars);
  const agoOf = (i: number) => bars.length - 1 - i + back + (now === null ? 1 : 0);
  const step = (by: number, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => look(by)}
      className={cn(
        'absolute bottom-0 h-full w-4 items-center justify-center bg-bg-primary text-text-label hover:text-text-primary cursor-pointer',
        by > 0 ? 'left-0' : 'right-0',
        // (While one looks back, both show that there is more)
        back > 0 ? 'flex' : 'hidden group-hover/strip:flex'
      )}
    >
      {icon}
    </button>
  );
  const strip = (
    <span
      className={cn(
        'group/strip relative flex-1 min-w-0 flex items-end gap-[2px] border-b border-border-dim',
        back > 0 && 'px-4'
      )}
      style={{ height: STRIP_HEIGHT }}
      onWheel={(e) => {
        const by = e.shiftKey ? STRIP_BARS : WHEEL_BARS;
        look((e.deltaY || e.deltaX) < 0 ? by : -by);
      }}
    >
      {back < furthest && step(STRIP_BARS / 2, 'Earlier periods', <ChevronLeftIcon size={10} />)}
      {back > 0 && step(-STRIP_BARS / 2, 'Later periods', <ChevronRightIcon size={10} />)}
      {keptMinutes !== undefined && (
        <span
          className="truncate text-[9px] text-text-dim"
          title={`Bars of ${minutes} minutes start now. Set the period length back to ${keptMinutes} to see the ones before`}
        >
          {keptMinutes} min bars are kept
        </span>
      )}
      {bars.map((imps, i) => {
        const ago = agoOf(i);
        const skills = bySkill[i];
        const part = skill === null ? 0 : Math.min(imps, skills?.[skill] ?? 0);
        const height = (n: number) => (n > 0 ? Math.max(2, (n / top) * BAR_HEIGHT) : 1);
        return (
          <span
            key={ago}
            data-period-bar
            title={barTitle(imps, skills, skill, minutes, ago)}
            className="flex-1 max-w-[9px] h-full flex items-end"
          >
            <span
              className={cn(
                'relative w-full rounded-t-[2px]',
                imps === 0
                  ? ago === 0 && skill === null
                    ? 'bg-amber'
                    : 'bg-[#313131]'
                  : skill === null
                    ? ago === 0
                      ? 'bg-amber'
                      : 'bg-amber/55'
                    : skills
                      ? 'bg-amber/20'
                      : 'bg-[#313131]' // whose they were was not kept
              )}
              style={{ height: height(imps) }}
            >
              {part > 0 && (
                <span
                  data-skill-part={part}
                  className={cn(
                    'absolute inset-x-0 bottom-0 bg-amber',
                    part === imps && 'rounded-t-[2px]'
                  )}
                  style={{ height: height(part) }}
                />
              )}
            </span>
          </span>
        );
      })}
    </span>
  );
  return (
    <>
      {strip}
      {back > 0 ? (
        <button
          onClick={() => setBack(0)}
          title={`Periods of ${minutes} minutes, so many ago. Click to see the latest again`}
          className="text-text-label hover:text-text-primary cursor-pointer"
        >
          {agoOf(bars.length - 1)}-{agoOf(0)} ago
        </button>
      ) : (
        children
      )}
    </>
  );
}

/** "8 in 10 minutes, 3 periods ago", and which skills those were */
function barTitle(
  imps: number,
  skills: PeriodSkills,
  skill: string | null,
  minutes: number,
  ago: number
): string {
  const when =
    ago === 0
      ? 'this period'
      : `in ${minutes} minutes, ${ago} ${ago === 1 ? 'period' : 'periods'} ago`;
  if (skill !== null && skills) return `${skill}: ${skills[skill] ?? 0} of ${imps} ${when}`;
  const each = Object.entries(skills ?? {})
    .filter(([, n]) => n > 0)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([name, n]) => `\n${name} ${n}`);
  const unknown = !skills && imps > 0 ? '\nWhich skills was not kept yet' : '';
  return `${imps} ${when}${each.join('')}${unknown}`;
}

const listButton =
  'block px-2.5 py-0.5 text-[11px] text-text-dim hover:text-text-label cursor-pointer transition-colors';

/** Names offered at most while one is typed */
const OFFERED = 6;

/** Improves of a skill that is not on the list */
function AddSkill({ counter }: { counter: ImproveCounter }) {
  const { setSkillCount } = useImproveCounterContext();
  const { skillData } = useSkillTrackerContext();
  /** What is typed; null while the field is closed */
  const [text, setText] = useState<string | null>(null);
  /** Enter was pressed on a name that means nothing */
  const [unknown, setUnknown] = useState(false);

  if (text === null) {
    return (
      <button onClick={() => setText('')} className={listButton}>
        + Add imps to a skill
      </button>
    );
  }

  const [, typed, number] = /^\s*(.*?)(?:[\s+]+(\d{1,7}))?\s*$/.exec(text)!;
  const imps = Number(number ?? 1);
  const { name, several } = lookUpSkill(typed, [
    ...Object.keys(counter.skills),
    ...Object.keys(skillData.skills),
  ]);
  const close = () => {
    setText(null);
    setUnknown(false);
  };
  const add = (skill: string) => {
    setSkillCount(counter.id, skill, (counter.skills[skill] ?? 0) + imps);
    close();
  };
  const offered = name ? [name] : several.slice(0, OFFERED);
  return (
    <div className="px-1.5 py-0.5 text-[11px]">
      <input
        autoFocus
        type="text"
        aria-label="Skill and how many improves"
        placeholder="Skill and imps, like parry 2"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setUnknown(false);
        }}
        onBlur={close}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            if (name) add(name);
            else if (!typed) close();
            else setUnknown(several.length === 0);
          } else if (e.key === 'Escape') {
            e.preventDefault(); // (it closes the panel otherwise)
            close();
          }
        }}
        className="w-full h-6 px-1.5 bg-bg-secondary border border-amber/40 rounded outline-none text-text-heading"
      />
      {offered.map((skill) => (
        <button
          key={skill}
          // (Before the field loses the focus and closes)
          onMouseDown={(e) => {
            e.preventDefault();
            add(skill);
          }}
          className="flex w-full px-1.5 py-0.5 rounded-[2px] text-left text-text-heading hover:bg-bg-secondary cursor-pointer"
        >
          <span className="flex-1 min-w-0 truncate">{skill}</span>
          <span className="text-amber font-mono">+{imps}</span>
        </button>
      ))}
      {!name && several.length > OFFERED && (
        <div className="px-1.5 text-text-dim">and {several.length - OFFERED} more</div>
      )}
      {unknown && <div className="px-1.5 pt-0.5 text-text-dim">No skill called "{typed}".</div>}
    </div>
  );
}

const NO_TRENDS: ReadonlyMap<string, SkillTrend> = new Map();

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
  trends,
  picked,
  onPoint,
  onPick,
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
  /** Skills that improve clearly faster or slower than before */
  trends: ReadonlyMap<string, SkillTrend>;
  /** The skill the bars stay with */
  picked: string | null;
  onPoint: (skill: string | null) => void;
  /** Left out: there are no bars */
  onPick?: (skill: string | null) => void;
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
      <div className="px-2.5 pt-1.5 pb-0.5 text-[11px] text-text-dim">
        {counter.status === 'running' ? 'No improves yet.' : 'Not counting. Press play to start.'}
      </div>
    );
  }

  const enough = rateText(1, elapsed) !== '–';
  const periods = elapsed / (periodLengthMinutes * 60_000);
  const hours = elapsed / 3_600_000;
  const top = Math.max(FULL_ROW, ...skills.map((s) => s.count));
  const head = (key: SortKey, label: string, width: string) => (
    <button
      onClick={() => onSort(key)}
      title={`Sort by ${{ name: 'name', now: 'this period', count: 'improves', rate: 'rate' }[key]}`}
      className={cn(
        'flex items-center gap-0.5 h-[18px] cursor-pointer transition-colors hover:text-text-label',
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
      <div className="sticky top-0 z-10 flex items-center px-2.5 bg-bg-primary text-[9px]">
        {head('name', 'Skill', '')}
        {showNow && head('now', 'Now', COLUMN.now)}
        {head('count', 'Imps', COLUMN.count)}
        {head('rate', rate === 'hour' ? '/hr' : `/${periodLengthMinutes}m`, COLUMN.rate)}
      </div>
      {skills.map(({ name, count, now }) => {
        const perPeriod = periods > 0 ? count / periods : 0;
        const perHour = hours > 0 ? count / hours : 0;
        const trend = trends.get(name);
        return (
          <div
            key={name}
            data-skill-row={name}
            onMouseEnter={() => onPoint(name)}
            onMouseLeave={() => onPoint(null)}
            className={cn(
              'relative flex items-center mx-1.5 px-1 h-[round(1.82em,1px)] rounded-[2px] hover:bg-bg-secondary/50 text-[11px]',
              !enough
                ? null
                : hot > 0 && perPeriod >= hot
                  ? 'skill-hot'
                  : cold > 0 && perPeriod > 0 && perPeriod <= cold && 'skill-cold'
            )}
          >
            {/* Against the skill with the most */}
            <span
              aria-hidden
              className="absolute inset-y-px left-0 rounded-[2px] bg-amber/[0.08] pointer-events-none"
              style={{ width: `${(count / top) * 100}%` }}
            />
            {onPick ? (
              <button
                onClick={() => onPick(picked === name ? null : name)}
                aria-pressed={picked === name}
                title={
                  picked === name
                    ? `${name}\nThe bars stay with it. Click to let go`
                    : `${name}\nThe bars show its part of each period. Click to keep them on it`
                }
                className={cn(
                  'relative flex-1 min-w-0 truncate mr-1.5 text-left cursor-pointer',
                  picked === name ? 'font-semibold text-amber' : 'text-text-primary'
                )}
              >
                {name}
              </button>
            ) : (
              <span
                className="relative flex-1 min-w-0 truncate mr-1.5 text-text-primary"
                title={name}
              >
                {name}
              </span>
            )}
            {/* (With nothing to say here, a long name may use the room) */}
            {showNow && now > 0 && (
              <span className={cn(NUMBER_CELL, COLUMN.now, 'text-amber')}>+{now}</span>
            )}
            {editable && editing === name ? (
              <span className={cn('relative shrink-0 flex', COLUMN.count)}>
                <RenameInput
                  value={String(count)}
                  label={`Improves of ${name}`}
                  className="flex-none! w-[52px] h-[16px]! -mr-1 px-[3px]! text-right font-mono border-amber/40"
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
            {trend && (
              <span
                data-trend={trend.up ? 'up' : 'down'}
                title={trendTitle(name, trend)}
                // (Between the two numbers, without moving either)
                className={cn(
                  'relative shrink-0 w-4 -mr-4 flex justify-center',
                  trend.up ? 'text-green' : 'text-[#6b9bd1]'
                )}
              >
                <TrendIcon size={7} up={trend.up} />
              </span>
            )}
            <span className={cn('skill-rate', NUMBER_CELL, COLUMN.rate, 'text-text-label')}>
              {rate === 'hour' ? rateText(perHour, elapsed) : rateText(perPeriod, elapsed, 2)}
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
              {rateText(getPerHourRate(c), c.accumulatedMs)}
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
