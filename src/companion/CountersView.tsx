import { useState } from 'react';
import { useSecondTick } from '../hooks/useSecondTick';
import type { PhoneCounter } from '../lib/companion';
import { rateText } from '../lib/counterPeriods';
import { shortTime } from '../lib/panelUtils';
import { link, useTold } from './link';
import { Choice, TextButton } from './parts';

/** Bars smaller than this still leave room above them */
const FULL_BAR = 6;
const BARS = 30;

const Number = ({ value, unit }: { value: string; unit: string }) => (
  <span className="flex items-baseline gap-1.5">
    <b className="text-[20px] tabular-nums">{value}</b>
    <span className="text-[12px] text-text-dim">{unit}</span>
  </span>
);

function Readout({ counter: c, at }: { counter: PhoneCounter; at: number }) {
  const running = c.status === 'running';
  useSecondTick(running);
  const since = running ? Date.now() - at : 0;
  const elapsed = c.elapsedMs + since;
  const perHour = elapsed > 0 ? c.totalImps / (elapsed / 3_600_000) : 0;
  const bars = [...c.past, ...(c.now === null ? [] : [c.now])].slice(-BARS);
  const top = Math.max(FULL_BAR, ...bars);
  const left = Math.max(0, c.leftMs - since);
  return (
    <>
      {/* (All of it scrolls: over a low panel the skills had no room left) */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 pt-1.5">
        <div className="flex flex-wrap items-baseline gap-x-5">
          <Number value={c.totalImps.toLocaleString()} unit={c.totalImps === 1 ? 'imp' : 'imps'} />
          <Number
            value={rateText((perHour * c.minutes) / 60, elapsed)}
            unit={`in ${c.minutes} min`}
          />
          <Number value={rateText(perHour, elapsed)} unit="an hour" />
        </div>
        {bars.length > 0 && (
          <div className="flex items-end gap-[3px] h-[46px] mt-1.5 border-b border-border-dim">
            {bars.map((imps, i) => (
              <span
                key={i}
                className={
                  c.now !== null && i === bars.length - 1
                    ? 'flex-1 max-w-4 rounded-t-[2px] bg-amber'
                    : imps > 0
                      ? 'flex-1 max-w-4 rounded-t-[2px] bg-amber/55'
                      : 'flex-1 max-w-4 bg-[#313131]'
                }
                style={{ height: imps > 0 ? Math.max(3, (imps / top) * 44) : 1 }}
              />
            ))}
          </div>
        )}
        <div className="flex justify-between py-1.5 text-[11px] text-text-dim tabular-nums">
          <span>{shortTime(elapsed)} counted</span>
          {c.now !== null && (
            <span>
              {c.now} now, {Math.floor(left / 60_000)}:
              {String(Math.floor(left / 1000) % 60).padStart(2, '0')} to go
            </span>
          )}
        </div>
        <div className="text-[13px]">
          {c.skills.map(({ skill, count }) => (
            <div key={skill} className="flex justify-between gap-3 py-[3px]">
              <span className="truncate">{skill}</span>
              <b className="tabular-nums">{count}</b>
            </div>
          ))}
          {c.skills.length === 0 && (
            <p className="py-3 text-[12px] text-text-dim">No improves counted yet</p>
          )}
        </div>
      </div>
      <div className="shrink-0 flex gap-2 p-2">
        <TextButton
          tone={running ? 'plain' : 'good'}
          onClick={() => link.ask({ do: 'counter', id: c.id, act: 'toggle' })}
        >
          {running ? 'Pause' : c.status === 'paused' ? 'Resume' : 'Start'}
        </TextButton>
        {(c.totalImps > 0 || c.elapsedMs > 0) && (
          <TextButton
            sure="Clear it?"
            onClick={() => link.ask({ do: 'counter', id: c.id, act: 'clear' })}
          >
            Clear
          </TextButton>
        )}
        {c.cleared !== null && elapsed < 10 * 60_000 && (
          <TextButton onClick={() => link.ask({ do: 'counter', id: c.id, act: 'undo' })}>
            Undo clear
          </TextButton>
        )}
      </div>
    </>
  );
}

export function CountersView() {
  const { counters, countersAt } = useTold('counters', 'countersAt');
  const [picked, setPicked] = useState<string | null>(null);
  const shown =
    counters.find((c) => c.id === picked) ?? counters.find((c) => c.active) ?? counters[0];
  if (!shown)
    return (
      <p className="p-4 text-[12px] text-text-dim text-center">
        No counters. Make one on the computer.
      </p>
    );
  return (
    <div className="h-full flex flex-col">
      <div className="shrink-0 flex overflow-x-auto scrollbar-none px-1 pt-0.5">
        {counters.map((c) => (
          <Choice key={c.id} on={c === shown} onClick={() => setPicked(c.id)}>
            {c.name}
          </Choice>
        ))}
      </div>
      <Readout key={shown.id} counter={shown} at={countersAt} />
    </div>
  );
}
