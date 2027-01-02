import { memo } from 'react';
import { useGameClock } from '../hooks/useGameClock';
import { cn } from '../lib/cn';
import { sayHour } from '../lib/dartDate';
import { SunIcon, MoonIcon, SunriseIcon, SunsetIcon } from './icons';

function TimeIcon({ hour }: { hour: number }) {
  if (hour >= 4 && hour < 6) return <SunriseIcon size={12} />;
  if (hour >= 6 && hour < 18) return <SunIcon size={12} />;
  if (hour >= 18 && hour < 20) return <SunsetIcon size={12} />;
  return <MoonIcon size={12} />;
}

interface GameClockProps {
  compact?: boolean;
  onToggleCompact?: () => void;
}

export const GameClock = memo(function GameClock({ compact, onToggleCompact }: GameClockProps) {
  const {
    formattedDate,
    hour,
    timeOfDay,
    holiday,
    reckoningLabel,
    accent,
    allDates,
    cycleReckoning,
  } = useGameClock();

  return (
    <button
      onClick={cycleReckoning}
      onContextMenu={
        onToggleCompact
          ? (e) => {
              e.preventDefault();
              onToggleCompact();
            }
          : undefined
      }
      title={`${timeOfDay}\n${allDates}`}
      data-help-id="game-clock"
      className={cn(
        'relative flex items-center gap-2.5 h-5 rounded-[5px] select-none cursor-pointer hover:bg-white/5',
        compact ? 'px-1.5' : 'px-2'
      )}
    >
      {/* Always visible, folded too */}
      <span className="flex items-center gap-1.5">
        <span className="flex items-center" style={{ color: accent }}>
          <TimeIcon hour={hour} />
        </span>
        <span
          data-hour
          className="text-[11px] leading-none text-text-label whitespace-nowrap tabular-nums"
        >
          {sayHour(hour)}
        </span>
      </span>

      {/* (Not laid out when compact: its gaps made the button lopsided) */}
      <span className={cn('items-center gap-2.5 whitespace-nowrap', compact ? 'hidden' : 'flex')}>
        <span className="text-[11px] text-text-disabled leading-none">&middot;</span>

        {/* Date */}
        <span className="text-[11px] leading-none text-text-label whitespace-nowrap tracking-[0.01em]">
          {formattedDate}
        </span>

        {/* Holiday badge */}
        <span
          className={cn(
            'flex items-center gap-2.5 transition-all duration-500 overflow-hidden',
            holiday ? 'max-w-[300px] opacity-100' : 'max-w-0 opacity-0'
          )}
        >
          <span className="text-[11px] text-text-disabled leading-none">&middot;</span>
          <span
            className={cn(
              'text-[10px] leading-none px-1.5 py-[2px] rounded-[2px] tracking-wide whitespace-nowrap',
              // Only while there is one: an endless animation keeps the
              // window redrawing even when nobody can see it
              holiday && 'game-clock-holiday'
            )}
            style={{
              color: accent,
              background: `color-mix(in srgb, ${accent} 8%, transparent)`,
              boxShadow: `0 0 6px color-mix(in srgb, ${accent} 15%, transparent)`,
            }}
          >
            {holiday ?? ''}
          </span>
        </span>

        <span className="text-[11px] text-text-disabled leading-none">&middot;</span>

        {/* Reckoning label */}
        <span className="text-[11px] leading-none text-text-dim whitespace-nowrap tracking-[0.02em]">
          {reckoningLabel}
        </span>
      </span>
    </button>
  );
});
