/**
 * The "temporary" flag shared by aliases, triggers and timers: a checkbox for
 * their editors and a tag for their list rows. A temporary entry is never
 * written to disk (see lib/temporaryRecords.ts).
 */

const TEMPORARY_HINT = 'Temporary: not saved, gone the next time DartForge opens';

export function TemporaryCheckbox({
  checked,
  onChange,
  accent,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  /** The panel's accent color (hex) */
  accent: string;
}) {
  return (
    <label className="flex items-center gap-1.5 cursor-pointer select-none" title={TEMPORARY_HINT}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-3 h-3 cursor-pointer"
        style={{ accentColor: accent }}
      />
      <span className="text-[10px] text-text-dim">
        Temporary (not saved, gone the next time DartForge opens)
      </span>
    </label>
  );
}

export function TemporaryBadge() {
  return (
    <span
      title={TEMPORARY_HINT}
      className="text-[8px] font-mono px-1 py-px rounded border border-dashed border-text-dim text-text-label shrink-0"
    >
      TEMP
    </span>
  );
}
