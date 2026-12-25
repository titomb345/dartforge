import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { TrashIcon } from './icons';

/**
 * "Del?" appears right where the trash icon was, so the second click of a
 * double-click landed on it and deleted with no real confirmation. Clicks on
 * it this soon after it appears are ignored (Windows' double-click window is
 * 500ms).
 */
export const CONFIRM_GUARD_MS = 500;

interface ConfirmDeleteButtonProps {
  onDelete: () => void;
  size?: number;
  className?: string;
  variant?: 'row' | 'fixed';
  /** Override the default "Del?" confirmation label. */
  confirmText?: string;
  /** Override the default trash icon (pre-rendered ReactNode). */
  icon?: ReactNode;
  /** Tooltip for the default (non-confirming) state. */
  title?: string;
}

export function ConfirmDeleteButton({
  onDelete,
  size = 9,
  className,
  variant = 'row',
  confirmText = 'Del?',
  icon,
  title: titleProp,
}: ConfirmDeleteButtonProps) {
  const [confirming, setConfirming] = useState(false);
  const armedAtRef = useRef(0);
  const arm = () => {
    armedAtRef.current = Date.now();
    setConfirming(true);
  };

  const defaultTitle = titleProp ?? 'Delete';
  const renderedIcon = icon ?? <TrashIcon size={size} />;

  if (confirming) {
    return (
      <button
        onClick={(e) => {
          if (variant === 'row') e.stopPropagation();
          if (Date.now() - armedAtRef.current < CONFIRM_GUARD_MS) return;
          onDelete();
          setConfirming(false);
        }}
        onBlur={() => setConfirming(false)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault(); // only this, not the panel too
          setConfirming(false);
        }}
        className={`text-[11px] leading-[14px] font-sans text-[#f08a80] border border-red/40 rounded px-1 cursor-pointer hover:bg-red/10 shrink-0 transition-colors duration-150 ${className ?? ''}`}
      >
        {confirmText}
      </button>
    );
  }

  if (variant === 'fixed') {
    return (
      <button
        onClick={arm}
        className={`flex items-center justify-center w-[18px] h-[18px] rounded text-text-dim hover:text-red cursor-pointer transition-colors ${className ?? ''}`}
        title={defaultTitle}
      >
        {renderedIcon}
      </button>
    );
  }

  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        arm();
      }}
      title={defaultTitle}
      className={`w-0 overflow-hidden opacity-0 group-hover:w-4 group-hover:opacity-100 shrink-0 flex items-center justify-center text-text-dim hover:text-red cursor-pointer transition-all duration-150 ${className ?? ''}`}
    >
      {renderedIcon}
    </button>
  );
}
