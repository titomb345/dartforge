import { memo, useMemo, useState } from 'react';
import { usePowercastJournal } from '../contexts/PowercastContext';
import { useElementWidth } from '../hooks/useElementWidth';
import { formatModifier } from '../lib/autoPowercast';
import { cn } from '../lib/cn';
import { shortTime } from '../lib/panelUtils';
import {
  bestModifier,
  byModifier,
  chancesOfBest,
  ENOUGH_CASTS,
  likelyChance,
  modifierOf,
  percentText,
  type ModifierRow,
  type Powercast,
} from '../lib/powercasts';
import {
  castingMs,
  rowsShown,
  runGroups,
  runsOf,
  sayCasts,
  type RunGroup,
} from '../lib/powercastStats';
import { Figure, LargeWindow, WindowCard } from './LargeWindow';

const SUCCESS = '#22c55e';
const FAIL = '#5a5a5a';
const GUTTER = 230;
const CHANCES = 300;
const GAP = 34;
const RIGHT = 16;
const MOST_ROWS = 14;
const AXIS = 20;

const stamp = (at: number) =>
  new Date(at).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
// (One for all: making it anew for each cast is slow)
const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const day = (at: number) => DAY.format(at);
const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

type Part = 'now' | 'before' | 'all';

export function PowercastCharts({ onClose }: { onClose: () => void }) {
  const { casts, every, older } = usePowercastJournal();
  const [part, setPart] = useState<Part>('now');
  const parts: [Part, string][] =
    older > 0
      ? [
          ['now', 'Since the reset'],
          ['before', 'Before it'],
          ['all', 'Everything'],
        ]
      : [['now', 'Powercasts']];
  const shown = useMemo(
    () => (part === 'now' ? casts : part === 'all' ? every : every.slice(0, every.length - casts.length)), // prettier-ignore
    [part, casts, every]
  );
  return (
    <LargeWindow
      label="Powercast charts"
      onClose={onClose}
      title={
        <div className="flex items-center gap-4">
          {parts.map(([id, name]) => (
            <button
              key={id}
              aria-pressed={part === id}
              onClick={() => setPart(id)}
              className={cn(
                'shrink-0 h-[37px] text-[13px] font-semibold border-b-2 cursor-pointer',
                part === id
                  ? 'text-text-heading border-green'
                  : 'text-text-dim border-transparent hover:text-text-label'
              )}
            >
              {name}
            </button>
          ))}
        </div>
      }
    >
      {shown.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-[12px] text-text-dim">
          No powercasts yet.
        </div>
      ) : (
        <Charts key={part} casts={shown} />
      )}
    </LargeWindow>
  );
}

function Charts({ casts }: { casts: readonly Powercast[] }) {
  const rows = useMemo(() => byModifier(casts), [casts]);
  const best = useMemo(() => bestModifier(rows), [rows]);
  const runs = useMemo(() => runsOf(casts), [casts]);
  const spent = useMemo(() => castingMs(casts), [casts]);
  const facts = useMemo(() => sayCasts(rows, runs), [rows, runs]);
  const improved = runs.done.length;
  const chance = improved / casts.length;
  const usual = improved > 0 ? 1 / chance : 0;
  const last = casts[casts.length - 1];

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="grid grid-cols-6 gap-4 px-4 pt-2.5 pb-2 shrink-0">
        <Figure
          label="Powercasts"
          value={casts.length.toLocaleString('en-US')}
          note={`${day(casts[0].at)} to ${day(last.at)}`}
        />
        <Figure
          label="Successes"
          value={improved.toLocaleString('en-US')}
          note={improved > 0 ? `1 in ${usual.toFixed(1)} casts` : undefined}
          title="Your spell casting improved"
        />
        <Figure
          label="Best modifier"
          value={best ? formatModifier(best.modifier) : '–'}
          note={
            best
              ? `${percentText(best)}, ${best.sure ? 'for sure' : 'can still be luck'}`
              : `once two have ${ENOUGH_CASTS} casts`
          }
        />
        <Figure
          label="Time casting"
          value={shortTime(spent)}
          note={
            spent > 0
              ? `${(casts.length / (spent / 3_600_000)).toFixed(0)} casts an hour`
              : undefined
          }
          title="Pauses of more than 15 minutes left out"
        />
        <Figure
          label="Successes an hour"
          value={spent > 0 ? (improved / (spent / 3_600_000)).toFixed(1) : '–'}
          note="while casting"
        />
        <Figure
          label="Since the last success"
          value={runs.open.toLocaleString('en-US')}
          unit={runs.open === 1 ? 'cast' : 'casts'}
          note={
            improved > 0 && runs.open > 0
              ? `${Math.round(Math.pow(1 - chance, runs.open) * 100)}% of waits are this long`
              : undefined
          }
        />
      </div>
      <Modifiers rows={rows} casts={casts} best={best?.modifier ?? null} />
      <div className="grid grid-cols-[1fr_1fr_1fr_1.35fr] border-t border-border-subtle h-[176px] shrink-0">
        <Likeliest rows={rows} />
        <Waits groups={runGroups(runs, chance)} />
        <Climb casts={casts} />
        <WindowCard title="Worth knowing">
          {facts.length === 0 && (
            <div className="text-text-dim">Nothing stands out yet. More casts will tell.</div>
          )}
          <ul className="flex flex-col gap-1 leading-[1.4] text-text-label">
            {facts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </WindowCard>
      </div>
    </div>
  );
}

/** A row for each modifier: its numbers, its chance with how sure that is, and every cast */
function Modifiers({
  rows,
  casts,
  best,
}: {
  rows: readonly ModifierRow[];
  casts: readonly Powercast[];
  best: number | null;
}) {
  const [box, width, height] = useElementWidth();
  const shown = useMemo(() => rowsShown(rows, MOST_ROWS), [rows]);
  const left = rows.length - shown.length;
  const [over, setOver] = useState<number | null>(null);
  const likely = useMemo(() => shown.map((r) => likelyChance(r, rows)), [shown, rows]);
  const rowHeight = Math.max(16, Math.min(34, (height - 18 - AXIS) / Math.max(1, shown.length)));
  const top = Math.max(0.05, ...likely.map(([, high]) => high));
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5].find((s) => top / s <= 5) ?? 1;
  const end = Math.ceil(top / step) * step;
  const ticks = Array.from({ length: Math.round(end / step) + 1 }, (_, i) => i * step);
  const chanceX = (p: number) => (p / end) * CHANCES;
  const room = Math.max(100, width - GUTTER - CHANCES - GAP - RIGHT);
  const each = room / casts.length;
  const plot = rowHeight * shown.length;
  const days = useMemo(() => dayMarks(casts, each, room - 40), [casts, each, room]);
  const at = over === null ? null : casts[over];

  return (
    <div ref={box} className="flex-1 min-h-0 overflow-y-auto border-t border-border-subtle">
      <div className="flex h-[18px] items-center pl-4 text-[9px] text-text-dim">
        <span style={{ width: GUTTER - 16 }} className="flex pr-3">
          <span className="flex-1">Modifier</span>
          <span className="w-[46px] text-right">Casts</span>
          <span className="w-[56px] text-right">Success</span>
          <span className="w-[58px] text-right" />
        </span>
        <span
          style={{ width: CHANCES + GAP }}
          className="shrink-0 whitespace-nowrap"
          title="The dot is what your casts gave. Its real chance very likely lies on the line: four times out of five"
        >
          The dot: what you got. The line: where the truth may lie
        </span>
        <span className="flex-1 whitespace-nowrap">
          {at ? (
            <span className="text-text-label">
              {stamp(at.at)}: {formatModifier(modifierOf(at))},{' '}
              <span className={at.improved ? 'text-green' : undefined}>
                {at.improved ? 'success' : 'fail'}
              </span>{' '}
              at {at.count.toLocaleString('en-US')} improves
            </span>
          ) : (
            'Every cast, the first at the left'
          )}
        </span>
      </div>
      <div className="flex">
        <div style={{ width: GUTTER }} className="shrink-0">
          {shown.map((r) => (
            <div
              key={r.modifier}
              data-modifier-row={r.modifier}
              style={{ height: rowHeight }}
              className="flex items-center pl-4 pr-3 text-[12px] tabular-nums"
            >
              <span
                className={cn(
                  'flex-1 font-semibold',
                  r.modifier === best ? 'text-green' : 'text-text-primary'
                )}
              >
                {formatModifier(r.modifier)}
              </span>
              <span className="w-[46px] text-right text-text-label">{r.casts}</span>
              <span className="w-[56px] text-right text-text-heading">{r.improved}</span>
              <span
                className={cn(
                  'w-[58px] text-right',
                  r.modifier === best ? 'text-green font-semibold' : 'text-text-label'
                )}
              >
                {percentText(r)}
              </span>
            </div>
          ))}
        </div>
        <svg width={CHANCES + GAP} height={plot + AXIS} className="shrink-0">
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={chanceX(t) + 6}
                x2={chanceX(t) + 6}
                y1={0}
                y2={plot}
                stroke={t === 0 ? '#474747' : '#232323'}
              />
              <text
                x={chanceX(t) + 6}
                y={plot + 13}
                textAnchor="middle"
                fontSize={10}
                fill="#808080"
              >
                {Math.round(t * 100)}%
              </text>
            </g>
          ))}
          {shown.map((r, i) => {
            const y = (i + 0.5) * rowHeight;
            const [low, high] = likely[i];
            const color = r.modifier === best ? SUCCESS : '#9a9a9a';
            return (
              <g key={r.modifier}>
                <title>
                  {`${formatModifier(r.modifier)}: ${r.improved} of ${r.casts}. Its real chance very likely lies between ${(low * 100).toFixed(1)}% and ${(high * 100).toFixed(1)}%`}
                </title>
                <rect
                  x={0}
                  y={i * rowHeight}
                  width={CHANCES}
                  height={rowHeight}
                  fill="transparent"
                />
                <line
                  x1={chanceX(low) + 6}
                  x2={chanceX(high) + 6}
                  y1={y}
                  y2={y}
                  stroke={color}
                  strokeOpacity={0.55}
                  strokeWidth={4}
                  strokeLinecap="round"
                />
                <circle
                  cx={chanceX(Math.min(end, r.improved / r.casts)) + 6}
                  cy={y}
                  r={4.5}
                  fill={color}
                  stroke="#0d0d0d"
                  strokeWidth={2}
                />
              </g>
            );
          })}
        </svg>
        <svg
          width={room}
          height={plot + AXIS}
          className="shrink-0"
          onPointerMove={(e) => {
            const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
            setOver(Math.max(0, Math.min(casts.length - 1, Math.floor(x / each))));
          }}
          onPointerLeave={() => setOver(null)}
        >
          <rect width={room} height={plot} fill="transparent" />
          {shown.map((r, i) => (
            <line
              key={r.modifier}
              x1={0}
              x2={room}
              y1={(i + 0.5) * rowHeight}
              y2={(i + 0.5) * rowHeight}
              stroke="#1c1c1c"
            />
          ))}
          {over !== null && (
            <line
              x1={(over + 0.5) * each}
              x2={(over + 0.5) * each}
              y1={0}
              y2={plot}
              stroke="#4a4a4a"
            />
          )}
          <CastMarks casts={casts} rows={shown} each={each} rowHeight={rowHeight} />
          <line x1={0} x2={room} y1={plot} y2={plot} stroke="#474747" />
          {days.map(({ x, text }) => (
            <g key={x}>
              <line x1={x + 0.5} x2={x + 0.5} y1={plot} y2={plot + 4} stroke="#474747" />
              <text x={x} y={plot + 13} fontSize={10} fill="#808080">
                {text}
              </text>
            </g>
          ))}
        </svg>
      </div>
      {left > 0 && (
        <div className="pl-4 pb-1 text-[10px] text-text-dim">
          {count(left, 'modifier')} with fewer casts {left === 1 ? 'is' : 'are'} left out here.
        </div>
      )}
    </div>
  );
}

/** A mark for each new day, as far as there is room */
function dayMarks(casts: readonly Powercast[], each: number, end: number) {
  const days: { x: number; text: string }[] = [];
  for (let i = 0; i < casts.length && i * each <= end; i++) {
    const before = days[days.length - 1];
    if (before && i * each - before.x < 48) continue;
    const text = day(casts[i].at);
    if (before?.text !== text) days.push({ x: i * each, text });
  }
  return days;
}

/** Every cast in its row. One shape for all fails and one for all successes: there may be thousands */
const CastMarks = memo(function CastMarks({
  casts,
  rows,
  each,
  rowHeight,
}: {
  casts: readonly Powercast[];
  rows: readonly ModifierRow[];
  each: number;
  rowHeight: number;
}) {
  const rowOf = new Map(rows.map((r, i) => [r.modifier, i]));
  const shape = (improved: boolean) => {
    const tall = improved ? rowHeight * 0.72 : rowHeight * 0.26;
    const wide = improved ? Math.max(3, each - 1) : Math.max(1, each - 0.6);
    // Rounded corners for a success
    const r = improved ? 1.5 : 0;
    const corner = (x: number, y: number) => (r ? `a${r} ${r} 0 0 1 ${x} ${y}` : '');
    const across = wide - 2 * r;
    const down = tall - 2 * r;
    const mark = `h${across}${corner(r, r)}v${down}${corner(-r, r)}h${-across}${corner(-r, -r)}v${-down}${corner(r, -r)}z`;
    let d = '';
    casts.forEach((c, i) => {
      if (c.improved !== improved) return;
      const row = rowOf.get(modifierOf(c));
      if (row === undefined) return;
      const x = (i + 0.5) * each - wide / 2;
      const y = (row + 0.5) * rowHeight - tall / 2;
      d += `M${(x + r).toFixed(2)} ${y.toFixed(2)}${mark}`;
    });
    return d;
  };
  return (
    <>
      <path data-cast-marks="fail" d={shape(false)} fill={FAIL} />
      <path data-cast-marks="success" d={shape(true)} fill={SUCCESS} />
    </>
  );
});

/** How likely each modifier is the best of all, going by the casts so far */
function Likeliest({ rows }: { rows: readonly ModifierRow[] }) {
  const tried = rows.filter((r) => r.casts >= ENOUGH_CASTS);
  const all = chancesOfBest(tried);
  const chances = tried
    .map((r, i) => ({ modifier: r.modifier, chance: all[i] }))
    .sort((a, b) => b.chance - a.chance)
    .slice(0, 6);
  const top = Math.max(0.01, ...chances.map((c) => c.chance));
  return (
    <WindowCard title="Which one is really the best?">
      {chances.length < 2 ? (
        <div className="text-text-dim">
          Here come the chances of each, once two have {ENOUGH_CASTS} casts.
        </div>
      ) : (
        chances.map((c, i) => (
          <div
            key={c.modifier}
            title={`Going by your casts, ${formatModifier(c.modifier)} is the best one with a chance of ${Math.round(c.chance * 100)}%`}
            className="flex items-center gap-2 h-[20px] tabular-nums"
          >
            <span className="w-[26px] text-right font-semibold text-text-primary">
              {formatModifier(c.modifier)}
            </span>
            <span className="flex-1">
              <span
                className="block h-[10px] rounded-r-[3px]"
                style={{
                  width: `${Math.max(0.5, (c.chance / top) * 100)}%`,
                  background: i === 0 ? SUCCESS : '#6b6b6b',
                }}
              />
            </span>
            <span className="w-[34px] text-right text-text-label">
              {c.chance < 0.01 ? '<1%' : `${Math.round(c.chance * 100)}%`}
            </span>
          </div>
        ))
      )}
    </WindowCard>
  );
}

const WAIT_HEIGHT = 78;

/** How many casts a success took, and a line where luck alone would put it */
function Waits({ groups }: { groups: readonly RunGroup[] }) {
  const top = Math.max(1, ...groups.map((g) => Math.max(g.runs, g.expected)));
  const height = (n: number) => (n / top) * WAIT_HEIGHT;
  return (
    <WindowCard title="Casts until a success">
      {groups.length === 0 ? (
        <div className="text-text-dim">Here comes how long the waits are.</div>
      ) : (
        <>
          <div className="flex items-end gap-1.5 h-[108px]">
            {groups.map((g) => {
              const name = g.to === null ? `${g.from}+` : g.from === g.to ? `${g.from}` : `${g.from}-${g.to}`; // prettier-ignore
              return (
                <div
                  key={g.from}
                  title={`${name} casts: ${count(g.runs, 'success', 'successes')}. Luck alone would make it about ${g.expected.toFixed(1)}`}
                  className="flex-1 min-w-0 max-w-[44px] tabular-nums text-center leading-[14px]"
                >
                  <div className="relative" style={{ height: WAIT_HEIGHT + 14 }}>
                    <div
                      className="absolute inset-x-0 text-[10px] text-text-label"
                      style={{ bottom: Math.max(height(g.runs), height(g.expected)) + 2 }}
                    >
                      {g.runs}
                    </div>
                    <div
                      className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[70%] max-w-[22px] rounded-t-[3px]"
                      style={{ height: height(g.runs), background: SUCCESS }}
                    />
                    <div
                      className="absolute inset-x-0 border-t-[1.5px] border-dashed border-text-label"
                      style={{ bottom: height(g.expected) }}
                    />
                  </div>
                  <div className="border-t border-[#474747] text-[9px] text-text-dim whitespace-nowrap">
                    {name}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="pt-1 text-[10px] text-text-dim">
            The dashed lines: what luck alone would give
          </div>
        </>
      )}
    </WindowCard>
  );
}

/** The spell casting count over the casts */
function Climb({ casts }: { casts: readonly Powercast[] }) {
  const [box, width] = useElementWidth();
  const HEIGHT = 104;
  const from = Math.min(...casts.map((c) => c.count));
  const to = Math.max(...casts.map((c) => c.count + (c.improved ? 1 : 0)));
  const x = (i: number) => 34 + (i / Math.max(1, casts.length)) * Math.max(10, width - 40);
  const y = (n: number) => HEIGHT - 4 - ((n - from) / Math.max(1, to - from)) * (HEIGHT - 14);
  const points = casts.map(
    (c, i) => `${x(i + 1).toFixed(1)},${y(c.count + (c.improved ? 1 : 0)).toFixed(1)}`
  );
  return (
    <WindowCard title="Spell casting, cast by cast">
      <div ref={box}>
        <svg width={width} height={HEIGHT} className="block">
          <title>{`From ${from.toLocaleString('en-US')} improves to ${to.toLocaleString('en-US')}`}</title>
          {[from, to].map((n, i) => (
            <g key={i}>
              <line
                x1={34}
                x2={width}
                y1={y(n)}
                y2={y(n)}
                stroke={i === 0 ? '#474747' : '#232323'}
              />
              <text x={28} y={y(n) + 3} textAnchor="end" fontSize={10} fill="#808080">
                {n.toLocaleString('en-US')}
              </text>
            </g>
          ))}
          <polyline
            points={[`${x(0)},${y(casts[0].count)}`, ...points].join(' ')}
            fill="none"
            stroke={SUCCESS}
            strokeWidth={2}
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="pt-1 text-[10px] text-text-dim">
        Other training counts too, so it may climb between two casts
      </div>
    </WindowCard>
  );
}
