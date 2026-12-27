/**
 * NameInput — a name typed in a menu. Kept on Enter, when clicking away, and
 * when the menu goes by itself (the player walked on); dropped on Escape.
 * Give it the key of what it names, or a draft would move on to the next one.
 */

import { useEffect, useRef, useState } from 'react';
import { MudInput } from './shared';

interface NameInputProps {
  value: string;
  onName: (name: string) => void;
  /** After Enter */
  onDone?: () => void;
  /** Escape ends the typing and leaves the menu open */
  staysOpen?: boolean;
  /** Empty is a name too (it takes the player's own away) */
  mayBeEmpty?: boolean;
  placeholder?: string;
  title?: string;
  label: string;
  maxLength?: number;
  className?: string;
}

export function NameInput({
  value,
  onName,
  onDone,
  staysOpen = false,
  mayBeEmpty = false,
  placeholder,
  title,
  label,
  maxLength,
  className,
}: NameInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  /** What was typed and not kept yet */
  const typed = useRef<string | null>(null);
  const type = (text: string | null) => {
    typed.current = text;
    setDraft(text);
  };
  const keep = () => {
    const name = typed.current?.trim();
    type(null);
    if (name === undefined || name === value || (!name && !mayBeEmpty)) return;
    onName(name);
  };
  const keepRef = useRef(keep);
  keepRef.current = keep;
  useEffect(() => () => keepRef.current(), []);

  return (
    <MudInput
      size="sm"
      accent="orange"
      className={className}
      value={draft ?? value}
      maxLength={maxLength}
      placeholder={placeholder}
      title={title}
      aria-label={label}
      onChange={(e) => type(e.target.value)}
      onBlur={keep}
      onKeyDown={(e) => {
        // (No key is for the map or a macro; Escape closes the menu, unless
        // it is to stay)
        if (e.key === 'Escape') type(null);
        if (e.key !== 'Escape' || staysOpen) e.stopPropagation();
        if (e.key === 'Escape' && staysOpen) e.currentTarget.blur();
        if (e.key !== 'Enter') return;
        keep();
        if (onDone) onDone();
        else e.currentTarget.blur();
      }}
    />
  );
}
