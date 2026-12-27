import { useMemo } from 'react';
import { COMBAT_LOOK, MAGIC_LOOK, type SlotLook } from '../lib/allocColors';
import { cn } from '../lib/cn';
import { perHour } from '../lib/counterStats';
import { shortTime } from '../lib/panelUtils';
import { bestSetups, hourly, sayRows, type SetupUse } from '../lib/setups';

const LOOK: Record<string, SlotLook> = { ...COMBAT_LOOK, ...MAGIC_LOOK };
const COLUMN = 176;
const GREEN = '#22c55e';

const rate = (n: number) => (n >= 99.5 ? n.toFixed(0) : n.toFixed(1));
const time = (minutes: number) => shortTime(minutes * 60_000).replace(' 0m', '');
const day = (ms: number) =>
  new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** A, B, C...: the setups as the chart above names them */
export const setupLetter = (i: number) => String.fromCharCode(65 + i);

/** How many fit beside the skills */
export const setupsThatFit = (room: number) => Math.max(1, Math.floor(room / COLUMN));

/** The points of a setup, a thin bar for each limb */
function Points({ use }: { use: SetupUse }) {
  return (
    <div className="flex flex-col gap-[2px] w-[132px]">
      {Object.entries(use.rows).map(([row, slots]) => (
        <div key={row} className="flex h-[5px] gap-px rounded-[1px] overflow-hidden bg-[#1c1c1c]">
          {Object.entries(slots).map(
            ([slot, n]) =>
              n > 0 && (
                <span
                  key={slot}
                  style={{
                    width: `${use.kind === 'combat' ? n / 3 : n}%`,
                    background: LOOK[slot]?.strip,
                  }}
                />
              )
          )}
        </div>
      ))}
    </div>
  );
}

/** Each skill under each allocation setup: how fast it improved */
export function SetupTable({
  uses,
  gutter,
  colors,
  skill: shownSkill,
  onPoint,
  onPick,
}: {
  uses: readonly SetupUse[];
  gutter: number;
  colors: ReadonlyMap<string, string>;
  skill: string | null;
  onPoint: (skill: string | null) => void;
  onPick: (skill: string) => void;
}) {
  const best = useMemo(() => bestSetups(uses), [uses]);
  const skills = useMemo(() => {
    const sums = new Map<string, number>();
    for (const u of uses)
      for (const [skill, x] of u.skills) sums.set(skill, (sums.get(skill) ?? 0) + x.imps);
    return [...sums].sort((a, b) => b[1] - a[1]);
  }, [uses]);
  const slots = [
    ...new Set(
      uses.flatMap((u) =>
        Object.values(u.rows).flatMap((r) => Object.keys(r).filter((slot) => r[slot] > 0))
      )
    ),
  ].sort((a, b) => Object.keys(LOOK).indexOf(a) - Object.keys(LOOK).indexOf(b));

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pb-1" onMouseLeave={() => onPoint(null)}>
      <div className="flex sticky top-0 z-10 bg-bg-primary border-b border-border-subtle pt-1.5 pb-1">
        <div
          style={{ width: gutter }}
          className="shrink-0 pl-4 pr-6 flex flex-col text-[10px] leading-[1.5] text-text-dim"
        >
          <span>Improves an hour with each setup. Small steps count as the same one.</span>
          <span className="mt-auto flex flex-wrap gap-x-2">
            {slots.map((slot) => (
              <span key={slot} className="flex items-center text-text-label">
                <span
                  className="w-[7px] h-[7px] rounded-[1px] mr-1"
                  style={{ background: LOOK[slot]?.strip }}
                />
                {LOOK[slot]?.name}
              </span>
            ))}
          </span>
        </div>
        {uses.map((u, i) => (
          <div
            key={u.setup}
            data-setup={setupLetter(i)}
            style={{ width: COLUMN }}
            title={sayRows(u.rows).join('\n')}
            className="shrink-0 text-[11px]"
          >
            <div className="flex items-baseline gap-1.5 pr-3 mb-1">
              <b className="text-text-primary">{setupLetter(i)}</b>
              {u.name && <span className="truncate text-text-heading">{u.name}</span>}
              {u.isNow && <span className="text-[10px] text-amber">now</span>}
            </div>
            <Points use={u} />
            <div className="mt-1 text-[10px] text-text-label">
              {time(u.minutes)} of training
              {!u.isNow && <span className="text-text-dim">, {day(u.at)}</span>}
            </div>
          </div>
        ))}
      </div>
      {skills.map(([skill, imps]) => {
        const rates = uses.map((u) => hourly(u.skills.get(skill)));
        const top = Math.max(1, ...rates.map((r) => r ?? 0));
        return (
          <div
            key={skill}
            data-setup-skill={skill}
            onMouseEnter={() => onPoint(skill)}
            className={cn(
              'flex items-center h-[22px]',
              shownSkill === skill && 'bg-bg-secondary/70'
            )}
          >
            <button
              onClick={() => onPick(skill)}
              style={{ width: gutter }}
              className="shrink-0 pl-4 pr-9 flex items-center text-left text-[11px] cursor-pointer"
            >
              <span
                className="shrink-0 w-[7px] h-[7px] rounded-full mr-1.5"
                style={{ background: colors.get(skill) ?? '#6b6b6b' }}
              />
              <span className="flex-1 min-w-0 truncate text-text-primary">{skill}</span>
              <span className="tabular-nums text-text-label">{imps}</span>
            </button>
            {uses.map((u, i) => {
              const x = u.skills.get(skill);
              const n = rates[i];
              const wins = best.get(skill) === u.setup;
              return (
                <div
                  key={u.setup}
                  style={{ width: COLUMN }}
                  title={
                    x &&
                    `${skill} with ${setupLetter(i)}: ${x.imps} in ${time(x.minutes)} of training it` +
                      (n === null
                        ? `, ${rate(perHour(x.imps, x.minutes))} an hour.\nToo short to say much`
                        : wins
                          ? '\nBetter than with the others, and that is hardly luck'
                          : '')
                  }
                  className="shrink-0 flex items-center gap-1.5 text-[11px] tabular-nums"
                >
                  <span className="w-[96px] h-[9px] bg-[#161616] rounded-[2px]">
                    <span
                      className="block h-full rounded-[2px]"
                      style={{
                        width: `${((n ?? 0) / top) * 100}%`,
                        background: wins ? GREEN : '#6b6b6b',
                      }}
                    />
                  </span>
                  <span
                    className={cn(
                      n === null ? 'text-text-dim' : wins ? 'text-green' : 'text-text-primary',
                      wins && 'font-bold'
                    )}
                  >
                    {n === null ? '–' : rate(n)}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
