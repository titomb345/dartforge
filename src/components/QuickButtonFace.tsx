import { splitLabel } from '../lib/quickButtons';

/** The box of a quick button, on the bar and in its editor */
export const quickButtonClass =
  'qb-key inline-flex items-center gap-1.5 h-[22px] px-[9px] rounded-[5px] text-[11px] font-mono whitespace-nowrap cursor-pointer select-none';

/**
 * What stands on a quick button. Only what changes has color: a toggle's
 * value. A plain button is text with a hint of its color.
 */
export function QuickButtonFace({
  label,
  color,
  isToggle,
}: {
  label: string;
  color: string;
  isToggle: boolean;
}) {
  const parts = isToggle ? splitLabel(label) : null;
  if (parts)
    return (
      <>
        <span className="text-text-muted">{parts[0]}</span>
        <span style={{ color }}>{parts[1]}</span>
      </>
    );
  return (
    <span
      style={{
        color: isToggle ? color : `color-mix(in srgb, ${color} 30%, var(--color-text-heading))`,
      }}
    >
      {label}
    </span>
  );
}
