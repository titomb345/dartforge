import { useEffect, useMemo, useState } from 'react';
import { CHIP_ACCENT } from '../lib/accents';
import { runningThings, TIMER_ID, type RunningThing } from '../lib/runningThings';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useStopped } from '../hooks/useAutomationRuns';
import { useCommandInputContext } from '../contexts/CommandInputContext';
import { useSpotlight } from '../contexts/SpotlightContext';
import { Countdown } from './Countdown';
import { TimerIcon } from './icons';
import { PopoverMenu } from './PopoverMenu';
import { StatusBadge } from './StatusBadge';

/** Your own timers with a chip each; the rest are behind "+N" */
const SHOWN_TIMERS = 2;

function Chip({ thing: t }: { thing: RunningThing }) {
  const quiet = t.scheduled ? 'text-text-label' : 'opacity-70';
  const stops = t.act === 'Stop';
  return (
    <StatusBadge
      kind={t.scheduled ? 'scheduled' : 'running'}
      color={t.color}
      title={
        t.act === 'Change'
          ? `${t.about}. Click to cycle (Numpad / or /movemode)`
          : t.act === 'Start'
            ? `${t.about}. Click to start them again`
            : t.about
      }
      onStop={stops ? t.run : undefined}
      stopTitle={t.actWords}
      onClick={stops ? undefined : t.run}
      animate={t.busy}
    >
      <span className={t.id.startsWith(TIMER_ID) ? 'max-w-[80px] truncate' : undefined}>
        {t.name}
      </span>
      {t.act === 'Start' && <span className="underline underline-offset-2">start</span>}
      {(t.at || t.detail) && (
        <span className={quiet}>{t.at ? <Countdown at={t.at} /> : t.detail}</span>
      )}
      {t.count > 0 && <span className={quiet}>x{t.count}</span>}
    </StatusBadge>
  );
}

/**
 * What runs by itself, at the right end of the line with the quick buttons:
 * refreshers and timers on a clock as plain text, then the things you
 * started, each with a dot. All of them stop with the same ×.
 */
export function RunningChips() {
  const state = useCommandInputContext();
  const { showTimerBadges, hiddenTimerBadges } = useAppSettingsContext();
  const { active: spotlightActive } = useSpotlight();
  const paused = useStopped();
  const things = useMemo(
    () =>
      runningThings(state, (kind) => showTimerBadges && !hiddenTimerBadges.includes(kind), paused),
    [state, showTimerBadges, hiddenTimerBadges, paused]
  );

  const timers = things.filter((t) => t.id.startsWith(TIMER_ID));
  const overflow = timers.slice(SHOWN_TIMERS);
  const lastTimer = things.lastIndexOf(timers[SHOWN_TIMERS - 1]);
  const [timerMenu, setTimerMenu] = useState<{ x: number; y: number } | null>(null);
  const noMoreTimers = overflow.length === 0;
  useEffect(() => {
    if (noMoreTimers) setTimerMenu(null);
  }, [noMoreTimers]);

  return (
    <div
      data-help-id="running-chips"
      className="flex flex-wrap items-center justify-end gap-1 ml-auto max-w-full empty:hidden"
    >
      {(noMoreTimers ? things : things.slice(0, lastTimer + 1)).map((t) => (
        <Chip key={t.id} thing={t} />
      ))}
      {!noMoreTimers && (
        <>
          <button
            type="button"
            onClick={(e: React.MouseEvent) =>
              setTimerMenu(timerMenu ? null : { x: e.clientX, y: e.clientY })
            }
            title={`${overflow.length} more timer${overflow.length === 1 ? '' : 's'}`}
            className="h-[22px] px-1.5 rounded-[5px] text-[11px] font-mono text-text-muted hover:text-text-heading hover:bg-white/5 cursor-pointer"
          >
            +{overflow.length}
          </button>
          {timerMenu && (
            <PopoverMenu
              x={timerMenu.x}
              y={timerMenu.y}
              onClose={() => setTimerMenu(null)}
              className="bg-bg-primary border rounded-lg shadow-lg py-1 min-w-[180px]"
              style={{ borderColor: `${CHIP_ACCENT.timer}4d` }}
            >
              {overflow.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-mono"
                  style={{ color: t.color }}
                >
                  <TimerIcon size={8} />
                  <span className="flex-1 truncate">{t.name}</span>
                  <span className="shrink-0 text-text-label">
                    {t.at && <Countdown at={t.at} />}
                  </span>
                  <button
                    type="button"
                    onClick={t.run}
                    title={t.actWords}
                    aria-label={t.actWords}
                    className="chip-stop"
                  >
                    ×
                  </button>
                </div>
              ))}
            </PopoverMenu>
          )}
          {things.slice(lastTimer + 1 + overflow.length).map((t) => (
            <Chip key={t.id} thing={t} />
          ))}
        </>
      )}

      {/* Something to point at while the guide shows this place and nothing runs */}
      {spotlightActive?.helpId === 'running-chips' && things.length === 0 && (
        <StatusBadge kind="scheduled" color={CHIP_ACCENT.timer} title="Example timer chip">
          <span>heal</span>
          <span className="text-text-label">0:25</span>
        </StatusBadge>
      )}
    </div>
  );
}
