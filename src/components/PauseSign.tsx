import { CHIP_ACCENT } from '../lib/accents';
import { cn } from '../lib/cn';

/** In the place of the command line's ">" while commands wait */
export function PauseSign({ className }: { className: string }) {
  return (
    <span
      data-paused
      className={cn('absolute flex gap-[3px]', className)}
      style={{ color: CHIP_ACCENT.blocked }}
    >
      <i className="w-[3px] h-[11px] rounded-[1px] bg-current" />
      <i className="w-[3px] h-[11px] rounded-[1px] bg-current" />
    </span>
  );
}
