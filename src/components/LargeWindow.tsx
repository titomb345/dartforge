import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useKeepPanelLive } from '../contexts/PanelLiveContext';
import { XIcon } from './icons';

/** A panel's large window, over everything. Esc or a click beside it closes it. */
export function LargeWindow({
  label,
  title,
  onClose,
  children,
}: {
  label: string;
  /** Left on its bar */
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useKeepPanelLive();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[data-popover-menu]')) return; // closes that one
      e.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => () => before?.focus?.({ preventScroll: true }), [before]);

  return createPortal(
    <div
      data-over-window
      className="fixed inset-0 z-[9990] bg-black/60 flex items-center justify-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label={label}
        className="border border-[#3a3a3a] rounded-lg bg-bg-primary flex flex-col overflow-hidden shadow-2xl"
        style={{ width: '94vw', height: '90vh', maxWidth: 1700, minWidth: 640, minHeight: 400 }}
      >
        <div className="flex items-center gap-3 h-[38px] pl-4 pr-2 border-b border-border-subtle shrink-0">
          <div className="flex-1 min-w-0">{title}</div>
          <button
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close"
            className="flex items-center justify-center w-6 h-6 rounded text-text-dim hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
          >
            <XIcon size={11} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

/** One number with its name, in the row at the top of a large window */
export function Figure({
  label,
  value,
  unit,
  note,
  title,
  onClick,
}: {
  label: string;
  value: string;
  unit?: string;
  note?: string;
  title?: string;
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      title={title}
      onClick={onClick}
      className={`min-w-0 text-left ${onClick ? 'cursor-pointer group/figure' : ''}`}
    >
      <div className="text-[10px] text-text-dim truncate">{label}</div>
      <div className="whitespace-nowrap">
        <span
          className={`text-[20px] leading-[1.25] font-bold text-text-primary ${onClick ? 'group-hover/figure:text-amber' : ''}`}
        >
          {value}
        </span>
        {unit && <span className="ml-1 text-[11px] text-text-label">{unit}</span>}
      </div>
      <div className="text-[10px] text-text-label truncate">{note ?? '\u00a0'}</div>
    </Tag>
  );
}

/** One of the parts side by side at the bottom of a large window */
export function WindowCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 flex flex-col px-4 pt-2 pb-1.5 border-l border-border-subtle first:border-l-0">
      <h3 className="text-[11px] font-semibold text-text-heading mb-1 shrink-0">{title}</h3>
      <div className="flex-1 min-h-0 overflow-y-auto text-[11px]">{children}</div>
    </section>
  );
}
