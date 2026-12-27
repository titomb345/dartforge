import { useMemo, useState } from 'react';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { usePowercastJournal } from '../contexts/PowercastContext';
import { formatModifier } from '../lib/autoPowercast';
import { cn } from '../lib/cn';
import { formatFullTimestamp } from '../lib/chatTime';
import { dayKey, dayName } from '../lib/chatView';
import {
  bestModifier,
  byModifier,
  CAST_PERIODS,
  castsIn,
  modifierOf,
  percentText,
  sayBest,
  type CastPeriod,
} from '../lib/powercasts';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { ExpandIcon, PauseIcon, PlayIcon, RotateCcwIcon } from './icons';
import { PowercastCharts } from './PowercastCharts';

const PERIOD_KEY = 'powercastPeriod';
const FIRST_ROWS = 60;
const COLUMNS =
  'grid grid-cols-[4.4em_3.6em_5.4em_minmax(0,1fr)_4.3em] gap-x-[0.6em] items-center px-2.5';

/** The powercast journal, a view of the Skills panel */
export function PowercastBoard() {
  const { casts, remove, paused, pause, older, reset, undoReset } = usePowercastJournal();
  const { panelFontSize, timestampFormat } = useAppSettingsContext();
  const [period, setPeriod] = useState<CastPeriod>(
    () => CAST_PERIODS.find((p) => p.id === localStorage.getItem(PERIOD_KEY))?.id ?? 'all'
  );
  /** Only this modifier's casts in the list below */
  const [only, setOnly] = useState<number | null>(null);
  const [shown, setShown] = useState(FIRST_ROWS);
  const [large, setLarge] = useState(false);

  const within = useMemo(() => castsIn(casts, period, Date.now()), [casts, period]);
  const rows = useMemo(() => byModifier(within), [within]);
  const best = useMemo(() => bestModifier(rows), [rows]);
  const picked = rows.some((r) => r.modifier === only) ? only : null;
  const listed = useMemo(
    () => within.filter((c) => picked === null || modifierOf(c) === picked).reverse(),
    [within, picked]
  );
  const top = Math.max(...rows.map((r) => r.improved / r.casts), 0);
  const last = casts.length > 0 ? modifierOf(casts[casts.length - 1]) : null;
  const hour12 = timestampFormat !== '24h';
  const says = rows.length > 0 ? sayBest(rows) : null;

  return (
    <>
      <div
        className="shrink-0 flex items-center gap-0.5 px-1.5 h-[25px] border-b border-border-dim font-mono"
        style={{ fontSize: `${panelFontSize}px` }}
      >
        {CAST_PERIODS.map((p) => (
          <button
            key={p.id}
            onClick={() => {
              setPeriod(p.id);
              localStorage.setItem(PERIOD_KEY, p.id);
            }}
            aria-pressed={period === p.id}
            title={p.title}
            className={cn(
              'px-1 h-[19px] rounded cursor-pointer',
              period === p.id
                ? 'bg-green/15 text-green'
                : 'text-text-dim hover:text-text-label hover:bg-bg-secondary'
            )}
          >
            {p.label}
          </button>
        ))}
        <span
          className={cn(
            'flex-1 text-right whitespace-nowrap',
            paused ? 'text-amber' : 'text-text-dim'
          )}
        >
          {paused
            ? 'paused'
            : `${within.length.toLocaleString()} cast${within.length === 1 ? '' : 's'}`}
        </span>
        <button
          onClick={() => pause(!paused)}
          aria-pressed={paused}
          title={
            paused
              ? 'Your casts are not counted. Click to count them again'
              : 'Pause: your casts are not counted for now, say while you are not sure of your spell casting count'
          }
          aria-label={paused ? 'Count casts again' : 'Pause counting casts'}
          className={cn(
            'w-5 h-[19px] grid place-items-center rounded cursor-pointer hover:bg-bg-secondary',
            paused ? 'text-amber' : 'text-text-dim hover:text-text-label'
          )}
        >
          {paused ? <PlayIcon size={9} /> : <PauseIcon size={9} />}
        </button>
        {casts.length + older > 0 && (
          <button
            onClick={() => setLarge(true)}
            title="Charts of your powercasts in a large window"
            aria-label="Charts in a large window"
            className="w-5 h-[19px] grid place-items-center rounded text-text-dim hover:text-text-label hover:bg-bg-secondary cursor-pointer"
          >
            <ExpandIcon size={10} />
          </button>
        )}
        {large && <PowercastCharts onClose={() => setLarge(false)} />}
        {casts.length > 0 && (
          <ConfirmDeleteButton
            onDelete={reset}
            variant="fixed"
            icon={<RotateCcwIcon size={10} />}
            confirmText="Reset?"
            title="Start over, for a new body say. The casts so far are put away, and you can bring them back"
          />
        )}
      </div>
      <div
        className="flex-1 min-h-0 overflow-y-auto font-mono pb-1"
        style={{ fontSize: `${panelFontSize}px` }}
      >
        {rows.length === 0 ? (
          <div className="px-3 py-3 text-text-dim">
            {casts.length > 0
              ? 'No powercasts in this time.'
              : 'Powercast with /powercast +1, and each cast is counted here under its modifier. It succeeds when your spell casting improves.'}
          </div>
        ) : (
          <>
            <div className={cn(COLUMNS, 'pt-1 pb-0.5 text-text-dim')}>
              <span>Modifier</span>
              <span className="text-right">Casts</span>
              <span className="text-right">Success</span>
            </div>
            {rows.map((r) => {
              const isBest = r.modifier === best?.modifier;
              return (
                <button
                  key={r.modifier}
                  data-modifier={r.modifier}
                  onClick={() => {
                    setOnly(picked === r.modifier ? null : r.modifier);
                    setShown(FIRST_ROWS);
                  }}
                  aria-pressed={picked === r.modifier}
                  title={
                    `${r.improved} of ${r.casts} improved your spell casting` +
                    (r.modifier === last ? '\nThe modifier you used last' : '') +
                    '\nClick: only these in the list below'
                  }
                  className={cn(
                    COLUMNS,
                    'w-full py-[2.5px] text-left cursor-pointer hover:bg-bg-secondary/60 focus-visible:outline-offset-[-1px]!',
                    isBest && 'bg-green/10',
                    picked === r.modifier && 'bg-bg-secondary'
                  )}
                >
                  <span
                    className={cn('font-semibold', isBest ? 'text-green' : 'text-text-primary')}
                  >
                    {formatModifier(r.modifier)}
                    {r.modifier === last && <span className="text-text-dim font-normal"> •</span>}
                  </span>
                  <span className="text-right text-text-label">{r.casts.toLocaleString()}</span>
                  <span className="text-right text-text-heading">
                    {r.improved.toLocaleString()}
                  </span>
                  <span className="h-[5px] rounded-full bg-white/[0.06]">
                    <span
                      className={cn(
                        'block h-full rounded-full',
                        isBest ? 'bg-green' : 'bg-text-dim'
                      )}
                      style={{ width: `${top > 0 ? (r.improved / r.casts / top) * 100 : 0}%` }}
                    />
                  </span>
                  <span
                    className={cn(
                      'text-right',
                      isBest ? 'text-green font-semibold' : 'text-text-label'
                    )}
                  >
                    {percentText(r)}
                  </span>
                </button>
              );
            })}
            {says && <div className="px-2.5 pt-1 text-text-dim leading-[1.4]">{says}</div>}
            {listed.slice(0, shown).map((c, i) => {
              const day = new Date(c.at);
              const above = listed[i - 1];
              const newDay = !above || dayKey(new Date(above.at)) !== dayKey(day);
              return (
                <div key={c.at}>
                  {newDay && (
                    <div className="flex items-center gap-1 px-2.5 pt-2 pb-0.5 text-text-dim">
                      <span className="font-semibold">{dayName(day, Date.now())}</span>
                      <span className="flex-1 h-px bg-border-dim ml-1" />
                      {i === 0 && picked !== null && <span>only {formatModifier(picked)}</span>}
                    </div>
                  )}
                  <div
                    data-cast
                    className="group flex items-center gap-[0.8em] px-2.5 h-[1.6em] hover:bg-bg-secondary/60"
                    title={`${formatFullTimestamp(day, hour12)}\nPower ${c.power.toLocaleString()}, at ${c.count.toLocaleString()} improves`}
                  >
                    <span className="w-[5.6em] text-right text-text-dim">
                      {day.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12 })}
                    </span>
                    <span className="w-[2.4em] text-right text-text-label">
                      {formatModifier(modifierOf(c))}
                    </span>
                    <span className={c.improved ? 'text-green font-semibold' : 'text-text-dim'}>
                      {c.improved ? 'success' : 'fail'}
                    </span>
                    <span className="ml-auto hidden group-hover:flex">
                      <ConfirmDeleteButton
                        onDelete={() => remove(c.at)}
                        size={9}
                        title="Delete this cast"
                      />
                    </span>
                  </div>
                </div>
              );
            })}
            {listed.length > shown && (
              <button
                onClick={() => setShown(shown + 300)}
                className="px-2.5 pt-1 text-text-dim hover:text-text-label cursor-pointer"
              >
                Show older ones
              </button>
            )}
          </>
        )}
        {older > 0 && (
          <div className="px-2.5 pt-2 text-text-dim">
            {older.toLocaleString()} from before the reset.{' '}
            <button
              onClick={undoReset}
              title="Undo the last reset"
              className="text-text-label hover:text-text-heading underline underline-offset-2 cursor-pointer"
            >
              Bring back
            </button>
          </div>
        )}
      </div>
    </>
  );
}
