import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useImproveCounterContext } from '../contexts/ImproveCounterContext';
import { useElementWidth } from '../hooks/useElementWidth';
import { useEachSecond } from '../hooks/useSecondTick';
import { cn } from '../lib/cn';
import {
  barMinutes,
  barsOf,
  bestHour,
  closestPair,
  hoursOfStretches,
  nextRound,
  paceAfterFirstHour,
  perHour,
  periodsOf,
  periodsPerBar,
  skillTotals,
  stretchesOf,
  totalsOf,
  type Bar,
  type HourOfStretch,
  type Period,
  type SkillTotals,
  type Span,
  type SpanTotals,
} from '../lib/counterStats';
import { shortTime } from '../lib/panelUtils';
import { skillTrends, trendTitle } from '../lib/skillTrends';
import type { ImproveCounter } from '../types/counter';
import { useSetups } from '../contexts/SetupLogContext';
import {
  erasOf,
  SETUP_KINDS,
  setupsAlong,
  setupsUsed,
  sinceLastSetup,
  type SetupKind,
  type SetupUse,
} from '../lib/setups';
import { TrendIcon } from './icons';
import { Figure, LargeWindow, WindowCard } from './LargeWindow';
import { setupLetter, setupsThatFit, SetupTable } from './SetupTable';

/** Colors of the biggest skills, checked to stay apart for color-blind eyes in
 *  this order; every other skill is gray */
const SKILL_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
const OTHER = '#6b6b6b';

const GUTTER = 268;
const RIGHT = 16;
const CHART_HEIGHT = 168;
const AXIS_HEIGHT = 18;
const MIN_BAR = 7;
const MAX_BAR = 26;
const GROUP_GAP = 9;

const time = (minutes: number) => shortTime(minutes * 60_000).replace(' 0m', '');
const rate = (n: number) => (n >= 99.5 ? n.toFixed(0) : n.toFixed(1));
const imps = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'imp' : 'imps'}`;
// (One of each for all: making it anew for every bar is slow)
const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const HOUR = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const day = (ms: number) => DAY.format(ms);
const hour = (ms: number) => HOUR.format(ms);

/** When a part of the counter began: "Dec 24, 9:40 PM", or how much was counted before it */
function whenOf(periods: readonly Period[], span: Span): string {
  const first = periods[span.from];
  if (first?.endsAt != null) {
    const at = first.endsAt - first.minutes * 60_000;
    return `${day(at)}, ${hour(at)}`;
  }
  const before = periods.slice(span.to).reduce((sum, p) => sum + p.minutes, 0);
  return before > 0 ? `${time(before)} ago` : 'just now';
}

/** What a skill adds on: the biggest of a part, as "parry 12, control 9" */
const biggest = (skills: Record<string, number>, n: number) =>
  Object.entries(skills)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);

export function CounterCharts({ counterId, onClose }: { counterId: string; onClose: () => void }) {
  const { counters, periodLengthMinutes } = useImproveCounterContext();
  const [id, setId] = useState(counterId);
  const shown = useMemo(
    () =>
      counters
        .filter((c) => c.id === counterId || (c.recentPeriods ?? []).some((n) => n > 0))
        .sort(
          (a, b) => Number(!!a.archived) - Number(!!b.archived) || (a.order ?? 0) - (b.order ?? 0)
        ),
    [counters, counterId]
  );
  const counter = shown.find((c) => c.id === id) ?? shown[0];
  return (
    <LargeWindow
      label="Counter charts"
      onClose={onClose}
      title={
        <div className="flex items-center gap-4 overflow-x-auto scrollbar-none">
          {shown.map((c) => (
            <button
              key={c.id}
              aria-pressed={c.id === counter?.id}
              onClick={() => setId(c.id)}
              className={cn(
                'shrink-0 h-[37px] text-[13px] font-semibold border-b-2 cursor-pointer',
                c.id === counter?.id
                  ? 'text-text-heading border-amber'
                  : 'text-text-dim border-transparent hover:text-text-label'
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
      }
    >
      {counter && <Charts key={counter.id} counter={counter} periodMinutes={periodLengthMinutes} />}
    </LargeWindow>
  );
}

function Charts({ counter, periodMinutes }: { counter: ImproveCounter; periodMinutes: number }) {
  const ctx = useImproveCounterContext();
  const openMinutes = useEachSecond(() => {
    const progress = ctx.getPeriodProgress(counter);
    return progress.active ? Math.floor(progress.elapsedMs / 60_000) : 0;
  }, counter.status === 'running');
  const minutes = barMinutes(counter, periodMinutes);
  // (By the minute, or when an improve comes)
  const periods = useMemo(
    () => periodsOf(counter, minutes, minutes === periodMinutes ? openMinutes : 0, Date.now()),
    [counter, minutes, periodMinutes, openMinutes]
  );
  const all = useMemo<Span>(() => ({ from: 0, to: periods.length }), [periods.length]);
  const [zoom, setZoom] = useState<Span | null>(null);
  const span = useMemo(
    () => (zoom ? { from: zoom.from, to: Math.min(zoom.to, periods.length) } : all),
    [zoom, all, periods.length]
  );
  const [mode, setMode] = useState<'bars' | 'growth'>('bars');
  const [quiet, setQuiet] = useState(false);

  // The allocations each part was trained with, where they were followed
  const setupLog = useSetups();
  const eras = useMemo(
    () => SETUP_KINDS.map((kind) => ({ kind, eras: erasOf(kind, setupLog[kind]) })),
    [setupLog]
  );
  const setups = useMemo(
    () =>
      eras
        .map(({ kind, eras }) => ({
          kind,
          along: setupsAlong(periods, eras),
          uses: setupsUsed(periods.slice(span.from, span.to), eras),
        }))
        .filter(({ uses }) => uses.length > 1),
    [eras, periods, span]
  );
  const [compare, setCompare] = useState<SetupKind | null>(null);
  const compared = compare && (setups.find((s) => s.kind === compare) ?? null);
  /** The skill under the mouse, and the one clicked */
  const [pointed, setPointed] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const skill = pointed ?? picked;

  const stretches = useMemo(() => stretchesOf(periods, span), [periods, span]);
  const skills = useMemo(() => skillTotals(periods, span), [periods, span]);
  const everSkills = useMemo(
    () => (zoom ? skillTotals(periods, all) : skills),
    [zoom, skills, periods, all]
  );
  const hours = useMemo(() => hoursOfStretches(periods, stretches), [periods, stretches]);
  const trends = useMemo(
    () => skillTrends(counter, minutes, openMinutes),
    [counter, minutes, openMinutes]
  );
  const totals = useMemo(() => totalsOf(periods, span), [periods, span]);
  const trained = stretches.reduce((sum, s) => sum + s.minutes, 0);
  const pace = perHour(totals.imps, trained);
  const top = useMemo(() => bestHour(periods, span), [periods, span]);
  const busiest = useMemo(
    () =>
      periods.reduce(
        (best, p, i) =>
          i >= span.from && i < span.to && p.imps > (periods[best]?.imps ?? 0) ? i : best,
        -1
      ),
    [periods, span]
  );
  const next = nextRound(counter.totalImps);

  // The biggest skills keep their colors while the window is open. In a part
  // without some of them, the biggest gray ones get those.
  const [own] = useState(() => new Map<string, string>());
  for (const s of everSkills) {
    if (own.size >= SKILL_COLORS.length) break;
    if (!own.has(s.skill)) own.set(s.skill, SKILL_COLORS[own.size]);
  }
  const colors = useMemo(() => {
    const here = new Set(skills.map((s) => s.skill));
    const taken = [...own].filter(([name]) => here.has(name));
    const free = SKILL_COLORS.filter((color) => !taken.some(([, c]) => c === color));
    const gray = skills.filter((s) => !own.has(s.skill)).slice(0, free.length);
    const all = [...taken, ...gray.map((s, i): [string, string] => [s.skill, free[i]])];
    return new Map(all.sort((a, b) => SKILL_COLORS.indexOf(a[1]) - SKILL_COLORS.indexOf(b[1])));
  }, [own, skills]);

  if (totals.imps === 0 && !zoom)
    return (
      <div className="flex-1 flex items-center justify-center text-[12px] text-text-dim">
        No bars yet. They come as the counter runs, one every {periodMinutes} minutes.
      </div>
    );

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="grid grid-cols-6 gap-4 px-4 pt-2.5 pb-2 shrink-0">
        <Figure
          label={zoom ? 'Improves in this part' : 'Improves'}
          value={totals.imps.toLocaleString('en-US')}
          note={`${skills.length} ${skills.length === 1 ? 'skill' : 'skills'}`}
        />
        <Figure
          label="Time training"
          value={time(trained)}
          note={`of ${time(totals.minutes)} counted`}
          title="From an improve to the last one before an hour without any"
        />
        <Figure
          label="Pace while training"
          value={rate(pace)}
          unit="an hour"
          note={
            trained < totals.minutes
              ? `${rate(perHour(totals.imps, totals.minutes))} with the quiet time`
              : 'no quiet time'
          }
        />
        <Figure
          label={`Best ${minutes} minutes`}
          value={busiest < 0 ? '–' : String(periods[busiest].imps)}
          unit="imps"
          note={busiest < 0 ? undefined : whenOf(periods, { from: busiest, to: busiest + 1 })}
        />
        <Figure
          label="Best hour"
          value={top ? String(top.imps) : '–'}
          unit={top ? 'imps' : undefined}
          note={top ? whenOf(periods, top) : 'not a whole one yet'}
          title={top ? 'Click to look at it' : undefined}
          onClick={top ? () => setZoom({ from: top.from, to: top.to }) : undefined}
        />
        <Figure
          label={`To ${next.toLocaleString('en-US')}`}
          value={(next - counter.totalImps).toLocaleString('en-US')}
          unit="imps"
          note={
            pace > 0
              ? `about ${time(((next - counter.totalImps) / pace) * 60)} of training`
              : undefined
          }
        />
      </div>

      <Timeline
        periods={periods}
        minutes={minutes}
        span={span}
        stretches={stretches}
        skills={skills}
        usual={zoom ? everSkills : null}
        colors={colors}
        trends={zoom || counter.archived ? NO_TRENDS : trends}
        mode={mode}
        quiet={quiet}
        skill={skill}
        picked={picked}
        onPoint={setPointed}
        onPick={(s) => setPicked((now) => (now === s ? null : s))}
        onZoom={setZoom}
        setups={compared}
        tools={
          <>
            {setups.map(({ kind }) => (
              <button
                key={kind}
                onClick={() => setCompare(compared?.kind === kind ? null : kind)}
                className={toolClass}
                title="How fast each skill improves with each of your allocation setups"
              >
                {compared?.kind === kind ? 'Hide' : 'Compare'}{' '}
                {setups.length > 1 ? `${kind} allocations` : 'allocations'}
              </button>
            ))}
            {zoom && (
              <button onClick={() => setZoom(null)} className={cn(toolClass, 'text-amber!')}>
                Show all
              </button>
            )}
            <button
              onClick={() => setMode(mode === 'bars' ? 'growth' : 'bars')}
              className={toolClass}
              title={
                mode === 'bars'
                  ? 'Each skill as a line that climbs with its improves'
                  : 'One bar for each stretch of time'
              }
            >
              {mode === 'bars' ? 'Show growth' : 'Show bars'}
            </button>
            <button
              onClick={() => setQuiet(!quiet)}
              className={toolClass}
              title="Counted time with an hour or more between two improves"
            >
              {quiet ? 'Hide quiet time' : 'Show quiet time'}
            </button>
          </>
        }
      />

      {/* (The setups need the room) */}
      {!compared && (
        <div className="grid grid-cols-[1.25fr_1fr_1.35fr] border-t border-border-subtle h-[164px] shrink-0">
          <BestStretches periods={periods} stretches={stretches} colors={colors} onOpen={setZoom} />
          <HourByHour hours={hours} />
          <WorthKnowing
            periods={periods}
            stretches={stretches}
            skills={skills}
            pace={pace}
            minutes={minutes}
            setups={setups}
          />
        </div>
      )}
    </div>
  );
}

const NO_TRENDS: ReturnType<typeof skillTrends> = new Map();
const toolClass =
  'text-[10px] text-text-label hover:text-text-primary underline decoration-[#444] underline-offset-2 cursor-pointer whitespace-nowrap';

/** Round steps for an axis up to `top`, four at most */
function ticksTo(top: number): number[] {
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => top / s <= 4);
  const by = step ?? Math.ceil(top / 4);
  const ticks: number[] = [];
  for (let t = by; t <= top; t += by) ticks.push(t);
  return ticks;
}

interface Placed extends Bar {
  x: number;
}

/** Over the counted time: the bars or lines, and under them a row for each
 *  skill with the same time across */
function Timeline({
  periods,
  minutes,
  span,
  stretches,
  skills,
  usual,
  colors,
  trends,
  mode,
  quiet,
  skill,
  picked,
  onPoint,
  onPick,
  onZoom,
  setups,
  tools,
}: {
  periods: readonly Period[];
  minutes: number;
  span: Span;
  stretches: readonly SpanTotals[];
  skills: readonly SkillTotals[];
  /** Each skill in the whole counter, while a part of it is shown */
  usual: readonly SkillTotals[] | null;
  colors: ReadonlyMap<string, string>;
  trends: ReturnType<typeof skillTrends>;
  mode: 'bars' | 'growth';
  quiet: boolean;
  skill: string | null;
  picked: string | null;
  onPoint: (skill: string | null) => void;
  onPick: (skill: string) => void;
  onZoom: (span: Span) => void;
  /** The allocation setups side by side, in place of the rows */
  setups: { along: readonly number[]; uses: readonly SetupUse[] } | null;
  tools: React.ReactNode;
}) {
  const [box, width] = useElementWidth();
  const room = Math.max(100, width - GUTTER - RIGHT);
  const { bars, per, barWidth } = useMemo(() => {
    const groups: readonly Span[] = quiet || stretches.length === 0 ? [span] : stretches;
    const per = periodsPerBar(groups, room, MIN_BAR, GROUP_GAP);
    const made = barsOf(periods, groups, per);
    const gaps = GROUP_GAP * (groups.length - 1);
    const barWidth = Math.min(MAX_BAR, (room - gaps) / Math.max(1, made.length));
    const bars: Placed[] = made.map((b, i) => ({ ...b, x: i * barWidth + b.group * GROUP_GAP }));
    return { bars, per, barWidth };
  }, [periods, stretches, span, quiet, room]);

  const [over, setOver] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const plot = useRef<SVGSVGElement>(null);
  const barAt = (clientX: number): number => {
    const x = clientX - (plot.current?.getBoundingClientRect().left ?? 0);
    let best = 0;
    for (let i = 0; i < bars.length; i++) if (bars[i].x <= x) best = i;
    return best;
  };
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const stop = () => setDrag(null);
    window.addEventListener('blur', stop);
    return () => window.removeEventListener('blur', stop);
  }, [dragging]);
  const mouse = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0 || bars.length === 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const at = barAt(e.clientX);
      setDrag({ from: at, to: at });
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (bars.length === 0) return;
      const at = barAt(e.clientX);
      setOver(at);
      if (drag) setDrag({ ...drag, to: at });
    },
    onPointerUp: () => {
      if (drag && drag.from !== drag.to) {
        const [a, b] = [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)];
        onZoom({ from: bars[a].from, to: bars[b].to });
      }
      setDrag(null);
    },
    onPointerLeave: () => setOver(null),
  };

  const at = over === null ? undefined : bars[over];
  const chosen = drag && drag.from !== drag.to;
  const [a, b] = chosen
    ? [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)]
    : [over ?? -1, over ?? -1];
  const told = chosen ? totalsOf(periods, { from: bars[a].from, to: bars[b].to }) : at;
  /** Behind everything: what is under the mouse, or being dragged over */
  const marked = told && (
    <rect
      x={bars[a].x}
      y={0}
      width={bars[b].x + barWidth - bars[a].x}
      height="100%"
      fill={chosen ? 'rgba(245,158,11,0.16)' : 'rgba(255,255,255,0.07)'}
    />
  );
  const gap = barWidth >= 6 ? 2 : 1;
  const wide = Math.max(1, barWidth - gap);
  const uses = useMemo(() => setups?.uses.slice(0, setupsThatFit(room)) ?? [], [setups, room]);
  const usualOf = useMemo(() => new Map(usual?.map((s) => [s.skill, s.perHour])), [usual]);

  return (
    <div ref={box} className="flex-1 min-h-0 flex flex-col">
      <div className="flex shrink-0">
        <div
          style={{ width: GUTTER, height: CHART_HEIGHT + AXIS_HEIGHT }}
          className="shrink-0 pl-4 pr-9 flex flex-col text-[11px]"
        >
          {told ? (
            <Told periods={periods} at={told} colors={colors} chosen={!!chosen} />
          ) : (
            <>
              <div className="text-text-label">
                {mode === 'bars'
                  ? `Each bar is ${time(per * minutes)}`
                  : 'Each line is one skill, from zero'}
              </div>
              <div className="mt-1 text-[10px] leading-[1.5] text-text-dim">
                Point at the chart to see what came when. Drag over a part of it to look closer.
              </div>
              <div className="mt-auto mb-1 flex flex-col items-start gap-1.5">{tools}</div>
            </>
          )}
        </div>
        <div className="relative" style={{ width: room }}>
          {mode === 'bars' ? (
            <Bars
              ref={plot}
              bars={bars}
              wide={wide}
              width={room}
              colors={colors}
              skill={skill}
              marked={marked}
              mouse={mouse}
            />
          ) : (
            <Growth
              ref={plot}
              bars={bars}
              barWidth={barWidth}
              width={room}
              skills={skills}
              colors={colors}
              skill={skill}
              marked={marked}
              mouse={mouse}
            />
          )}
          <Dates periods={periods} bars={bars} width={room} />
        </div>
      </div>

      <div className="flex items-center h-[18px] pl-4 text-[9px] text-text-dim shrink-0 border-t border-border-subtle">
        <span style={{ width: GUTTER - 16 }} className="flex pr-3">
          <span className="flex-1">{setups ? 'Trained with setup' : 'Skill'}</span>
          {!setups && <span className="w-[42px] text-right">Imps</span>}
          {!setups && (
            <span
              className="w-[56px] text-right"
              title="While it was trained: from an improve to the last one before an hour without any"
            >
              An hour
            </span>
          )}
          {usual && !setups && (
            <span className="w-[44px] text-right" title="The same over the whole counter">
              Usual
            </span>
          )}
        </span>
        {setups && (
          <SetupMarks
            bars={bars}
            barWidth={barWidth}
            along={setups.along}
            uses={uses}
            width={room}
          />
        )}
      </div>
      {setups ? (
        <SetupTable
          uses={uses}
          gutter={GUTTER}
          colors={colors}
          skill={skill}
          onPoint={onPoint}
          onPick={onPick}
        />
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto pb-1" onMouseLeave={() => onPoint(null)}>
          {skills.map((s) => {
            const color = colors.get(s.skill) ?? OTHER;
            const most = Math.max(1, ...bars.map((bar) => bar.skills[s.skill] ?? 0));
            const trend = trends.get(s.skill);
            const faded = skill !== null && skill !== s.skill;
            const was = usualOf.get(s.skill);
            return (
              <div
                key={s.skill}
                data-lane={s.skill}
                onMouseEnter={() => onPoint(s.skill)}
                className={cn('flex h-[20px]', skill === s.skill && 'bg-bg-secondary/70')}
              >
                <button
                  onClick={() => onPick(s.skill)}
                  aria-pressed={picked === s.skill}
                  title={
                    trend
                      ? trendTitle(s.skill, trend)
                      : `${s.skill}: ${imps(s.imps)} in ${time(s.minutes)} of training it${s.longestWait > 0 ? `\nLongest wait for one: ${time(s.longestWait)}` : ''}\nClick to keep the chart on it`
                  }
                  style={{ width: GUTTER }}
                  className="shrink-0 pl-4 pr-3 flex items-center text-left text-[11px] cursor-pointer"
                >
                  <span
                    className="shrink-0 w-[7px] h-[7px] rounded-full mr-1.5"
                    style={{ background: color }}
                  />
                  <span
                    className={cn(
                      'flex-1 min-w-0 truncate',
                      faded ? 'text-text-dim' : 'text-text-primary',
                      picked === s.skill && 'font-semibold text-amber!'
                    )}
                  >
                    {s.skill}
                  </span>
                  {trend && (
                    <span className={cn('ml-1', trend.up ? 'text-green' : 'text-[#6b9bd1]')}>
                      <TrendIcon size={7} up={trend.up} />
                    </span>
                  )}
                  <span className="w-[36px] text-right tabular-nums text-text-primary">
                    {s.imps}
                  </span>
                  <span className="w-[56px] text-right tabular-nums text-text-label">
                    {s.perHour === null ? '–' : rate(s.perHour)}
                  </span>
                  {usual && (
                    <span className="w-[44px] text-right tabular-nums text-text-dim">
                      {was == null ? '–' : rate(was)}
                    </span>
                  )}
                </button>
                <svg
                  width={room}
                  height={20}
                  className="shrink-0"
                  onPointerMove={(e) => setOver(barAt(e.clientX))}
                  onPointerLeave={() => setOver(null)}
                >
                  {marked}
                  <line x1={0} x2={room} y1={19.5} y2={19.5} stroke="#1c1c1c" />
                  {bars.map((bar, i) => {
                    const n = bar.skills[s.skill] ?? 0;
                    return (
                      n > 0 && (
                        <rect
                          key={i}
                          x={bar.x}
                          y={3}
                          width={wide}
                          height={14}
                          rx={1.5}
                          fill={color}
                          opacity={(faded ? 0.35 : 1) * (0.3 + 0.7 * (n / most))}
                        />
                      )
                    );
                  })}
                </svg>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Under the bars: which setup they were trained with */
function SetupMarks({
  bars,
  barWidth,
  along,
  uses,
  width,
}: {
  bars: readonly Placed[];
  barWidth: number;
  along: readonly number[];
  uses: readonly SetupUse[];
  width: number;
}) {
  const runs: { which: number; from: number; to: number }[] = [];
  for (const bar of bars) {
    // The one most of its periods had
    const counts = new Map<number, number>();
    for (let i = bar.from; i < bar.to; i++) counts.set(along[i], (counts.get(along[i]) ?? 0) + 1);
    const most = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    const which = uses.findIndex((u) => u.setup === most);
    const last = runs[runs.length - 1];
    if (last?.which === which) last.to = bar.x + barWidth;
    else runs.push({ which, from: bar.x, to: bar.x + barWidth });
  }
  return (
    <svg width={width} height={16} className="shrink-0">
      {runs.map(
        ({ which, from, to }) =>
          which >= 0 && (
            <g key={from}>
              <title>{`Setup ${setupLetter(which)}`}</title>
              <rect
                x={from}
                y={2}
                width={Math.max(2, to - from - 2)}
                height={12}
                rx={2}
                fill={which % 2 ? '#262626' : '#383838'}
              />
              {to - from >= 12 && (
                <text
                  x={(from + to - 2) / 2}
                  y={11.5}
                  textAnchor="middle"
                  fontSize={9}
                  fill="#d4d4d4"
                >
                  {setupLetter(which)}
                </text>
              )}
            </g>
          )
      )}
    </svg>
  );
}

/** What is under the mouse, in words */
function Told({
  periods,
  at,
  colors,
  chosen,
}: {
  periods: readonly Period[];
  at: SpanTotals;
  colors: ReadonlyMap<string, string>;
  chosen: boolean;
}) {
  const list = biggest(at.skills, 7);
  const more = Object.keys(at.skills).length - list.length;
  return (
    <>
      <div className="text-text-label truncate">{whenOf(periods, at)}</div>
      <div className="mb-1 whitespace-nowrap">
        <span className="text-[15px] font-bold text-text-primary">{at.imps}</span>
        <span className="text-text-label">
          {' '}
          {at.imps === 1 ? 'imp' : 'imps'} in {time(at.minutes)}
          {chosen && `, ${rate(perHour(at.imps, at.minutes))} an hour`}
        </span>
      </div>
      {list.map(([name, n]) => (
        <div key={name} className="flex items-center leading-[16px]">
          <span
            className="shrink-0 w-[7px] h-[7px] rounded-full mr-1.5"
            style={{ background: colors.get(name) ?? OTHER }}
          />
          <span className="flex-1 min-w-0 truncate text-text-heading">{name}</span>
          <span className="tabular-nums text-text-primary">{n}</span>
        </div>
      ))}
      {more > 0 && <div className="text-[10px] text-text-dim">and {more} more</div>}
    </>
  );
}

interface PlotProps {
  ref: React.Ref<SVGSVGElement>;
  bars: readonly Placed[];
  width: number;
  colors: ReadonlyMap<string, string>;
  skill: string | null;
  marked: React.ReactNode;
  mouse: React.SVGProps<SVGSVGElement>;
}

function Scale({ ticks, y, width }: { ticks: number[]; y: (n: number) => number; width: number }) {
  return (
    <>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={0} x2={width} y1={y(t)} y2={y(t)} stroke="#232323" />
          <text x={-8} y={y(t) + 3} textAnchor="end" fontSize={10} fill="#808080">
            {t.toLocaleString('en-US')}
          </text>
        </g>
      ))}
      <line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="#474747" />
    </>
  );
}

const PLOT_TOP = 8;

function Bars({
  ref,
  bars,
  wide,
  width,
  colors,
  skill,
  marked,
  mouse,
}: PlotProps & { wide: number }) {
  const value = (bar: Bar) => (skill === null ? bar.imps : (bar.skills[skill] ?? 0));
  const top = Math.max(4, ...bars.map(value));
  const y = (n: number) => CHART_HEIGHT - 0.5 - (n / top) * (CHART_HEIGHT - PLOT_TOP);
  return (
    <svg
      ref={ref}
      width={width}
      height={CHART_HEIGHT}
      className="block overflow-visible cursor-crosshair select-none touch-none"
      {...mouse}
    >
      <rect width={width} height={CHART_HEIGHT} fill="transparent" />
      {marked}
      <Scale ticks={ticksTo(top)} y={y} width={width} />
      {bars.map((bar, i) => {
        if (value(bar) === 0) return null;
        // From the ground up in the order of the colors, the gray ones last
        const parts: [string, number, string][] = [];
        if (skill !== null) parts.push([skill, value(bar), colors.get(skill) ?? OTHER]);
        else {
          let rest = bar.imps;
          for (const [name, color] of colors) {
            const n = bar.skills[name] ?? 0;
            if (n > 0) parts.push([name, n, color]);
            rest -= n;
          }
          if (rest > 0) parts.push(['', rest, OTHER]);
        }
        let from = 0;
        return (
          <g key={i} data-large-bar={bar.imps}>
            {parts.map(([name, n, color], k) => {
              const height = y(from) - y(from + n);
              const part = (
                <rect
                  key={name}
                  x={bar.x}
                  y={y(from + n)}
                  width={wide}
                  // (A line of the ground between two)
                  height={Math.max(1, height - (k > 0 && height > 4 ? 1.5 : 0))}
                  rx={k === parts.length - 1 ? 1.5 : 0}
                  fill={color}
                />
              );
              from += n;
              return part;
            })}
          </g>
        );
      })}
    </svg>
  );
}

/** Each of the biggest skills as a line that climbs */
function Growth({
  ref,
  bars,
  barWidth,
  width,
  skills,
  colors,
  skill,
  marked,
  mouse,
}: PlotProps & { barWidth: number; skills: readonly SkillTotals[] }) {
  const drawn = skills.filter((s) => (skill === null ? colors.has(s.skill) : s.skill === skill));
  const top = Math.max(4, ...drawn.map((s) => s.imps));
  const y = (n: number) => CHART_HEIGHT - 0.5 - (n / top) * (CHART_HEIGHT - PLOT_TOP);
  return (
    <svg
      ref={ref}
      width={width}
      height={CHART_HEIGHT}
      className="block overflow-visible cursor-crosshair select-none touch-none"
      {...mouse}
    >
      <rect width={width} height={CHART_HEIGHT} fill="transparent" />
      {marked}
      <Scale ticks={ticksTo(top)} y={y} width={width} />
      {drawn.map((s) => {
        let sum = 0;
        const points = bars.map((bar) => {
          sum += bar.skills[s.skill] ?? 0;
          return `${(bar.x + barWidth).toFixed(1)},${y(sum).toFixed(1)}`;
        });
        return (
          <polyline
            key={s.skill}
            data-growth={s.skill}
            points={[`0,${y(0)}`, ...points].join(' ')}
            fill="none"
            stroke={colors.get(s.skill) ?? OTHER}
            strokeWidth={2}
            strokeLinejoin="round"
          />
        );
      })}
    </svg>
  );
}

/** The days under the bars, or how much was counted since, as far as there is room */
const Dates = memo(function Dates({
  periods,
  bars,
  width,
}: {
  periods: readonly Period[];
  bars: readonly Placed[];
  width: number;
}) {
  const marks: { x: number; text: string }[] = [];
  bars.forEach((bar, i) => {
    const before = marks[marks.length - 1];
    if (before && bar.x - before.x < before.text.length * 6 + 12) return;
    const first = periods[bar.from];
    let text: string;
    if (first.endsAt !== null) text = day(first.endsAt - first.minutes * 60_000);
    else if (bar.group !== bars[i - 1]?.group)
      text = `${time(periods.slice(bar.from).reduce((sum, p) => sum + p.minutes, 0))} ago`;
    else return;
    if (text === before?.text || bar.x > width - text.length * 6) return;
    marks.push({ x: bar.x, text });
  });
  return (
    <svg width={width} height={AXIS_HEIGHT} className="block">
      {marks.map(({ x, text }) => (
        <g key={x}>
          <line x1={x + 0.5} x2={x + 0.5} y1={0} y2={4} stroke="#474747" />
          <text x={x} y={13} fontSize={10} fill="#808080">
            {text}
          </text>
        </g>
      ))}
    </svg>
  );
});

/** A stretch says something about the pace from this length on */
const RANKED_MINUTES = 60;

const BestStretches = memo(function BestStretches({
  periods,
  stretches,
  colors,
  onOpen,
}: {
  periods: readonly Period[];
  stretches: readonly SpanTotals[];
  colors: ReadonlyMap<string, string>;
  onOpen: (span: Span) => void;
}) {
  const best = stretches
    .filter((s) => s.minutes >= RANKED_MINUTES)
    .sort((a, b) => perHour(b.imps, b.minutes) - perHour(a.imps, a.minutes))
    .slice(0, 12);
  return (
    <WindowCard title="Best stretches of training">
      {best.length === 0 && (
        <div className="text-text-dim">Here come the ones that last an hour or more.</div>
      )}
      {best.map((s) => (
        <button
          key={s.from}
          onClick={() => onOpen({ from: s.from, to: s.to })}
          title={`${imps(s.imps)} in ${time(s.minutes)}: ${biggest(s.skills, 5)
            .map((x) => x.join(' '))
            .join(', ')}\nClick to look at it`}
          className="flex w-full items-center gap-2 h-[20px] text-left rounded-[2px] hover:bg-bg-secondary cursor-pointer whitespace-nowrap"
        >
          <span className="w-[52px] shrink-0 text-right tabular-nums">
            <b className="text-text-primary">{rate(perHour(s.imps, s.minutes))}</b>
            <span className="text-[9px] text-text-dim">/hr</span>
          </span>
          <span className="w-[58px] shrink-0 text-right tabular-nums text-text-label">
            {time(s.minutes)}
          </span>
          <span className="flex-1 min-w-0 flex items-center gap-1.5 overflow-hidden">
            {biggest(s.skills, 2).map(([name]) => (
              <span key={name} className="flex items-center min-w-0 text-text-heading">
                <span
                  className="shrink-0 w-[6px] h-[6px] rounded-full mr-1"
                  style={{ background: colors.get(name) ?? OTHER }}
                />
                <span className="truncate">{name}</span>
              </span>
            ))}
          </span>
          <span className="shrink-0 text-[10px] text-text-dim pr-1">
            {whenOf(periods, s).replace(/,.*/, '')}
          </span>
        </button>
      ))}
    </WindowCard>
  );
});

const HOURS_SHOWN = 8;
const HOUR_BAR = 74;

/** Does the pace hold? The first hour of the long stretches, the second... */
function HourByHour({ hours }: { hours: readonly HourOfStretch[] }) {
  const shown = hours.filter((h) => h.minutes >= 30).slice(0, HOURS_SHOWN);
  const top = Math.max(1, ...shown.map((h) => perHour(h.imps, h.minutes)));
  return (
    <WindowCard title="Pace, hour by hour">
      {shown.length < 2 ? (
        <div className="text-text-dim">
          Here comes how the pace holds, once you train for two hours or more in one go.
        </div>
      ) : (
        <div className="flex items-end gap-2 h-[108px]">
          {shown.map((h) => {
            const n = perHour(h.imps, h.minutes);
            return (
              <div
                key={h.hour}
                title={`Hour ${h.hour}: ${imps(h.imps)} in ${time(h.minutes)}, from ${h.stretches} ${h.stretches === 1 ? 'stretch' : 'stretches'} of two hours or more`}
                className="flex-1 min-w-0 max-w-[40px] tabular-nums text-center leading-[14px]"
              >
                <div className="text-[10px] text-text-label">{rate(n)}</div>
                <div
                  className="mx-auto max-w-[22px] rounded-t-[3px] bg-amber/80"
                  style={{ height: Math.max(1, (n / top) * HOUR_BAR) }}
                />
                <div className="border-t border-[#474747] text-[10px] text-text-dim">
                  {h.hour === 1
                    ? '1st'
                    : h.hour === 2
                      ? '2nd'
                      : h.hour === 3
                        ? '3rd'
                        : `${h.hour}th`}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </WindowCard>
  );
}

/** What the numbers say, only where they say it clearly */
function WorthKnowing({
  periods,
  stretches,
  skills,
  pace,
  minutes,
  setups,
}: {
  periods: readonly Period[];
  stretches: readonly SpanTotals[];
  skills: readonly SkillTotals[];
  pace: number;
  minutes: number;
  setups: readonly { kind: SetupKind; uses: readonly SetupUse[] }[];
}) {
  const facts = useMemo(() => {
    const facts: string[] = [];
    for (const { kind, uses } of setups) {
      const said = sinceLastSetup(uses)
        .slice(0, 3)
        .map((e) => `${e.skill} ${rate(e.now)} an hour (${rate(e.before)} before)`);
      if (said.length > 0)
        facts.push(`Your ${kind} allocations now, against those before: ${said.join(', ')}.`);
    }
    const fast = skills.filter((s) => s.perHour !== null && s.imps >= 10);
    const quickest = [...fast].sort((a, b) => b.perHour! - a.perHour!);
    const slowest = quickest[quickest.length - 1];
    if (quickest.length >= 2 && quickest[0].perHour! >= 1.5 * slowest.perHour!)
      facts.push(
        `Fastest: ${quickest[0].skill}, ${rate(quickest[0].perHour!)} an hour while you train it. Slowest: ${slowest.skill}, ${rate(slowest.perHour!)}.`
      );
    const hold = paceAfterFirstHour(hoursOfStretches(periods, stretches));
    if (hold)
      facts.push(
        hold.later < hold.first
          ? `Your pace drops in long stretches: ${rate(hold.first)} an hour in the first hour, ${rate(hold.later)} after it.`
          : `You get faster in long stretches: ${rate(hold.first)} an hour in the first hour, ${rate(hold.later)} after it.`
      );
    const pair = closestPair(periods, stretches);
    if (pair)
      facts.push(
        `${pair.skill} seldom comes alone: ${pair.both} of the ${pair.of} times it improved, ${pair.other} did too within the same ${minutes} minutes.`
      );
    const wait = [...skills]
      .filter((s) => s.imps >= 10 && s.longestWait > 0)
      .sort((a, b) => b.longestWait - a.longestWait)[0];
    if (wait?.perHour)
      facts.push(
        `The longest dry spell: ${time(wait.longestWait)} without ${wait.skill} while you were training it. Usually one comes about every ${time(60 / wait.perHour)}.`
      );
    if (pace > 0 && stretches.length > 1) {
      const longest = [...stretches].sort((a, b) => b.minutes - a.minutes)[0];
      facts.push(
        `You trained in ${stretches.length} stretches. The longest took ${time(longest.minutes)} and gave ${imps(longest.imps)}.`
      );
    }
    return facts;
  }, [periods, stretches, skills, pace, minutes, setups]);
  return (
    <WindowCard title="Worth knowing">
      {facts.length === 0 && (
        <div className="text-text-dim">Nothing stands out yet. More improves will tell.</div>
      )}
      <ul className="flex flex-col gap-1 leading-[1.4] text-text-label">
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
    </WindowCard>
  );
}
