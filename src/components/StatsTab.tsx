/**
 * The Body panel's Stats tab: what `show stats` last said, in the game's
 * words, with what is above or below the player's usual marked.
 */

import { cn } from '../lib/cn';
import { allUsual, STAT_GROUPS, statChange, type Stat, type StatsState } from '../lib/stats';
import { MudButton } from './shared';

const MARKS = {
  up: { sign: '▲ ', row: 'border-green bg-green/8', words: 'text-green' },
  down: { sign: '▼ ', row: 'border-amber bg-amber/8', words: 'text-amber' },
  changed: { sign: '', row: 'border-amber bg-amber/8', words: 'text-amber' },
} as const;

export function StatsTab({
  stats,
  onUsual,
  fontSize,
}: {
  stats: StatsState;
  onUsual: () => void;
  fontSize: number;
}) {
  const { now, usual, since } = stats;
  const style = { fontSize: `${fontSize}px` };
  if (!now)
    return (
      <div className="flex-1 px-3 py-2 text-text-dim leading-relaxed font-mono" style={style}>
        Nothing yet. Click the round arrow above, or type{' '}
        <span className="text-text-label">show stats</span>.
      </div>
    );
  return (
    <div className="flex-1 min-h-0 overflow-y-auto font-mono py-1 leading-[1.5]" style={style}>
      {STAT_GROUPS.map((group, i) => (
        <div key={i} className={cn(i > 0 && 'mt-1.5')}>
          {group.map((s) => (
            <StatRow
              key={s.name}
              stat={s}
              now={now[s.name]}
              usual={usual?.[s.name]}
              since={since[s.name]}
            />
          ))}
        </div>
      ))}
      <div className="px-3 pt-2 pb-1 text-text-dim">
        {allUsual(stats) ? (
          'All as usual'
        ) : (
          <MudButton
            size="sm"
            accent="green"
            variant={usual ? 'ghost' : 'accent'}
            onClick={onUsual}
            title={
              usual
                ? 'Take these stats as your usual ones from now on, say for a new body'
                : 'Press this while no spell is on you. From then on, what is above or below it is marked'
            }
          >
            This is my usual
          </MudButton>
        )}
      </div>
    </div>
  );
}

function StatRow({
  stat,
  now,
  usual,
  since,
}: {
  stat: Stat;
  now: string;
  usual: string | undefined;
  since: number | undefined;
}) {
  const change = statChange(stat.name, now, usual);
  const mark = change && MARKS[change];
  const title = [
    `${stat.label}: ${stat.about}`,
    change && `Now: ${now}\nUsually: ${usual}`,
    change && since && `Changed ${when(since)}`,
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <div
      data-stat={stat.name}
      data-change={change ?? undefined}
      title={title}
      className={cn('flex gap-3 pl-2.5 pr-3 border-l-2', mark ? mark.row : 'border-transparent')}
    >
      <span className="shrink-0 text-text-label">{stat.label}</span>
      <span
        className={cn(
          'flex-1 min-w-0 text-right break-words',
          mark ? mark.words : 'text-text-primary'
        )}
      >
        {mark?.sign}
        {now}
      </span>
    </div>
  );
}

function when(at: number): string {
  const day = new Date(at);
  const time = day.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return day.toDateString() === new Date().toDateString()
    ? `at ${time}`
    : `${day.toLocaleDateString()} ${time}`;
}
