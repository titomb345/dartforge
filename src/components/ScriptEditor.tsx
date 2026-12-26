import { useRef, useEffect, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { Decoration, EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import { indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { basicSetup } from 'codemirror';
import { syntaxHighlighting } from '@codemirror/language';
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark';
import { ExpandIcon } from './icons';
import { SyntaxHelpTable, SCRIPT_API_HELP_ROWS } from './SyntaxHelpTable';
import type { HelpRow } from './SyntaxHelpTable';
import { useKeepPanelLive } from '../contexts/PanelLiveContext';

/** One Dark's colors for the code, on the client's own dark gray */
const editorTheme = [
  EditorView.theme(
    {
      '&': { fontSize: '12px', backgroundColor: '#141414', color: '#e8e2d8' },
      '.cm-content': {
        fontFamily: "'Cascadia Code', ui-monospace, Consolas, monospace",
        caretColor: '#e8e2d8',
      },
      '.cm-cursor': { borderLeftColor: '#e8e2d8' },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
        backgroundColor: '#5a534b88 !important',
      },
      '.cm-gutters': {
        backgroundColor: '#141414',
        color: '#6d675f',
        border: 'none',
        minWidth: '32px',
      },
      '.cm-activeLineGutter': { backgroundColor: '#ffffff0a' },
      '.cm-activeLine': { backgroundColor: '#ffffff08' },
      '&.cm-focused': { outline: 'none' },
      '.cm-line': { padding: '0 4px' },
      '.cm-placeholder': { color: '#8a847a' },
      '.cm-panels': { backgroundColor: '#1d1b19', color: '#e8e2d8' },
      '.cm-tooltip': { backgroundColor: '#1d1b19', borderColor: '#4a443e' },
      '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        backgroundColor: '#3a352f',
        color: '#e8e2d8',
      },
    },
    { dark: true }
  ),
  syntaxHighlighting(oneDarkHighlightStyle),
];

interface ScriptEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  /** If provided, Ctrl+S triggers this callback */
  onSave?: () => void;
  /** Hide the expand button (used internally by the popout modal) */
  popout?: boolean;
  /** Extra help rows to show in popout (panel-specific variables like $0-$9) */
  extraHelpRows?: HelpRow[];
  /** The large window's title */
  title?: React.ReactNode;
  /** The large window's last rows, under the text */
  below?: React.ReactNode;
  /** A line with an error in it (the first is 1) */
  errorLine?: number | null;
  /** As tall as its text, up to this CSS height; without it, as tall as its place */
  grow?: string;
  /** Commands, not JavaScript */
  plain?: boolean;
  /** The keyboard goes to it when it opens */
  focus?: boolean;
  /** Each new object puts the cursor on its line (the first is 1), at the top */
  goTo?: { line: number } | null;
}

/** The line with an error, in red */
function markLine(state: EditorState, line: number | null | undefined) {
  if (!line || line > state.doc.lines) return [];
  const mark = Decoration.line({ attributes: { style: 'background: rgba(255,123,114,.14)' } });
  return EditorView.decorations.of(Decoration.set([mark.range(state.doc.line(line).from)]));
}

function InnerEditor({
  value,
  onChange,
  placeholder,
  className,
  onSave,
  errorLine,
  plain,
  grow,
  focus,
  goTo,
}: Omit<ScriptEditorProps, 'popout' | 'extraHelpRows' | 'title' | 'below'>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  // Read once, when the view is created: later value changes are synced by
  // the effect below, and recreating the view per keystroke would lose the
  // cursor, focus and undo history
  const valueRef = useRef(value);
  valueRef.current = value;
  const placeholderRef = useRef(placeholder);
  placeholderRef.current = placeholder;

  const externalUpdate = useRef(false);
  const plainRef = useRef(plain);
  const growRef = useRef(grow);
  const focusRef = useRef(focus);
  const marks = useRef(new Compartment());

  const createView = useCallback(() => {
    if (!containerRef.current) return;
    if (viewRef.current) {
      viewRef.current.destroy();
      viewRef.current = null;
    }

    const saveKeymap = keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          onSaveRef.current?.();
          return true;
        },
      },
    ]);

    // (The editor itself would start a new line on it)
    const saveOnEnter = Prec.highest(
      keymap.of([
        {
          key: 'Mod-Enter',
          run: () => {
            onSaveRef.current?.();
            return true;
          },
        },
      ])
    );

    const updateListener = EditorView.updateListener.of((update) => {
      if (update.docChanged && !externalUpdate.current) {
        onChangeRef.current(update.state.doc.toString());
      }
    });

    const sizeTheme = EditorView.theme({
      '&': growRef.current ? { maxHeight: growRef.current } : { height: '100%' },
      '.cm-scroller': { overflow: 'auto' },
      ...(growRef.current && { '.cm-content, .cm-gutter': { minHeight: '92px' } }),
    });

    const initialPlaceholder = placeholderRef.current;
    const state = EditorState.create({
      doc: valueRef.current,
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        marks.current.of([]),
        ...(plainRef.current ? [] : [javascript()]),
        editorTheme,
        sizeTheme,
        saveKeymap,
        saveOnEnter,
        updateListener,
        EditorView.lineWrapping,
        ...(initialPlaceholder ? [cmPlaceholder(initialPlaceholder)] : []),
      ],
    });

    viewRef.current = new EditorView({
      state,
      parent: containerRef.current,
    });
    if (focusRef.current) {
      viewRef.current.dispatch({ selection: { anchor: state.doc.length } });
      viewRef.current.focus();
    }
  }, []); // Only create once

  useEffect(() => {
    createView();
    return () => {
      viewRef.current?.destroy();
      viewRef.current = null;
    };
  }, [createView]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      externalUpdate.current = true;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
      externalUpdate.current = false;
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    view?.dispatch({ effects: marks.current.reconfigure(markLine(view.state, errorLine)) });
  }, [errorLine, value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !goTo || goTo.line > view.state.doc.lines) return;
    const { from } = view.state.doc.line(goTo.line);
    view.dispatch({
      selection: { anchor: from },
      effects: EditorView.scrollIntoView(from, { y: 'start' }),
    });
    view.focus();
  }, [goTo]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        borderRadius: '4px',
        overflow: 'hidden',
        border: '1px solid #4a443e',
        height: growRef.current ? undefined : '100%',
      }}
    />
  );
}

/* ── Popout Modal ── */

const modalButtonClass =
  'h-[25px] px-3.5 rounded border border-[#4a443e] text-[12px] text-[#e8e2d8] hover:bg-white/5 cursor-pointer shrink-0';

/** The large window. Escape closes it and nothing else. */
export function PopoutModal({
  value,
  onChange,
  placeholder,
  onSave,
  onClose,
  extraHelpRows,
  title = 'Script Editor',
  below,
  errorLine,
  plain,
}: Omit<ScriptEditorProps, 'popout' | 'className'> & { onClose: () => void }) {
  useKeepPanelLive();
  const modalRef = useRef<HTMLDivElement>(null);
  const [showHelp, setShowHelp] = useState(false);

  const handleSave = useCallback(() => {
    onSave?.();
  }, [onSave]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // (The editor's own search box closes on it first)
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[data-popover-menu]')) return; // closes that one
      e.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  // (Asked while it is drawn: by the time of an effect its own editor has the focus)
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => () => before?.focus({ preventScroll: true }), [before]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const at = e.target as Element;
      if (at.closest?.('[data-popover-menu]')) return;
      if (modalRef.current && !modalRef.current.contains(at)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  const helpRows = [...(extraHelpRows ?? []), ...(plain ? [] : SCRIPT_API_HELP_ROWS)];

  return createPortal(
    <div
      data-script-window
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-[9999]"
    >
      <div
        ref={modalRef}
        className="w-[70vw] min-w-[480px] border border-[#4a443e] rounded-lg bg-bg-primary flex flex-col overflow-hidden"
        style={{ height: '60vh', minHeight: '320px' }}
      >
        <div className="flex items-center gap-3 h-10 pl-3 pr-2 border-b border-[#2a2724] shrink-0 font-sans">
          <span className="flex-1 min-w-0 truncate text-[13px] font-semibold text-text-heading">
            {title}
          </span>
          <button
            onClick={() => setShowHelp((v) => !v)}
            className="text-[12px] text-[#b5aea4] underline decoration-[#4a443e] underline-offset-2 hover:text-white cursor-pointer"
          >
            {showHelp ? 'Hide the help' : 'What can I write?'}
          </button>
          {onSave && (
            <button onClick={handleSave} className={modalButtonClass} title="Ctrl+S">
              Save
            </button>
          )}
          <button onClick={onClose} className={modalButtonClass} title="Close (Esc)">
            {below ? 'Done' : 'Close'}
          </button>
        </div>
        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 overflow-hidden">
            <InnerEditor
              value={value}
              onChange={onChange}
              placeholder={placeholder}
              onSave={onSave ? handleSave : undefined}
              errorLine={errorLine}
              plain={plain}
              focus
            />
          </div>
          {showHelp && (
            <div className="w-[300px] shrink-0 overflow-y-auto border-l border-[#2a2724]">
              <SyntaxHelpTable
                rows={helpRows}
                footer={plain ? null : 'Write await before send, delay and spam.'}
              />
            </div>
          )}
        </div>
        {below}
      </div>
    </div>,
    document.body
  );
}

/* ── Exported ScriptEditor ── */

export function ScriptEditor({
  value,
  onChange,
  placeholder,
  className,
  onSave,
  popout = true,
  extraHelpRows,
  title,
  below,
  errorLine,
  grow,
  goTo,
}: ScriptEditorProps) {
  const [expanded, setExpanded] = useState(false);

  if (!popout) {
    return (
      <InnerEditor
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={className}
        onSave={onSave}
        errorLine={errorLine}
        grow={grow}
        goTo={goTo}
      />
    );
  }

  return (
    <div className="se-wrapper" style={{ position: 'relative', height: '100%' }}>
      <style>{`
        .se-wrapper .se-expand-btn {
          opacity: 0;
          transition: opacity 0.15s;
        }
        .se-wrapper:hover .se-expand-btn {
          opacity: 1;
        }
      `}</style>
      <InnerEditor
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={className}
        onSave={onSave}
        errorLine={errorLine}
      />
      <button
        onClick={() => setExpanded(true)}
        title="Expand editor"
        className="se-expand-btn absolute top-1 right-1 bg-bg-primary/80 border border-cyan/20 rounded text-cyan/40 hover:text-cyan hover:border-cyan/40 cursor-pointer p-0.5 flex items-center z-10 transition-colors duration-150"
      >
        <ExpandIcon size={11} />
      </button>
      {expanded && (
        <PopoutModal
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          onSave={onSave}
          onClose={() => setExpanded(false)}
          extraHelpRows={extraHelpRows}
          title={title}
          below={below}
          errorLine={errorLine}
        />
      )}
    </div>
  );
}
