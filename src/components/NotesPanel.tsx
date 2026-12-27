import { memo, useLayoutEffect, useRef, useState } from 'react';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { useNotes } from '../hooks/useNotes';
import { cn } from '../lib/cn';
import { enterInBox, MAX_NOTE_NAME, readLine, tick, type Note } from '../lib/notes';
import { charDisplayName, panelRootClass } from '../lib/panelUtils';
import type { PinnablePanelProps } from '../types';
import { CheckIcon, NotesIcon, PlusIcon, WhoIcon } from './icons';
import {
  MenuDeleteItem,
  menuClass,
  menuItemClass,
  menuLineClass,
  panelIconClass,
} from './MenuButton';
import { PanelHeader } from './PanelHeader';
import { PopoverMenu } from './PopoverMenu';
import { RenameInput, TitleTabs } from './TitleTabs';

/** The same on the text and on the field it is edited in, so nothing jumps */
const TEXT_CLASS = 'px-3 py-2 font-mono leading-[1.5] text-text-primary';

const idOf = (note: Note) => `${note.shared ? 'all' : 'own'}/${note.name}`;

const HINT =
  'A line that starts with [ ] gets a box you can tick, one that ends with a colon is a heading. Right-click the name to rename the note.';

/**
 * Notes. Their names are the title; a note shows its boxes to tick and its
 * headings, and turns into plain text while it is edited (a click on it).
 */
export const NotesPanel = memo(function NotesPanel({ mode = 'slideout' }: PinnablePanelProps) {
  const { activeCharacter } = useSkillTrackerContext();
  const { panelFontSize } = useAppSettingsContext();
  const { state, write, select, create, change, remove, reorder } = useNotes(activeCharacter);
  /** Where the cursor goes and how far down the note was; null: not editing */
  const [editing, setEditing] = useState<{ at: number; scroll: number } | null>(null);
  /** How far down the note was when editing ended */
  const [scrolled, setScrolled] = useState(0);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  const notes = state?.notes ?? [];
  const byId = (id: string | null) => notes.find((n) => idOf(n) === id);
  const renamed = byId(renaming);
  const target = byId(menu?.id ?? null);
  const run = (work: Promise<void>) => {
    setMenu(null);
    work.catch(console.error);
  };

  return (
    <div className={panelRootClass(mode === 'pinned')}>
      <PanelHeader
        icon={
          <span className="shrink-0">
            <NotesIcon size={12} />
          </span>
        }
        title={
          renamed ? (
            <RenameInput
              key={renaming}
              value={renamed.name}
              label="Note name"
              maxLength={MAX_NOTE_NAME}
              className="border-cyan/40"
              onDone={(name) => {
                setRenaming(null);
                if (name && name !== renamed.name) run(change(renamed, { name }));
              }}
            />
          ) : state ? (
            <TitleTabs
              tabs={notes.map((n) => ({
                id: idOf(n),
                name: n.name,
                mark: n.shared && <WhoIcon size={9} />,
                title: `${n.name}${n.shared ? ' (for every character)' : ''}\nRight-click to rename, share or delete`,
              }))}
              currentId={idOf(state.current)}
              accent="border-cyan"
              onSelect={(id) => {
                const note = byId(id);
                if (!note || note === state.current) return;
                setEditing(null);
                setScrolled(0);
                run(select(note));
              }}
              onRename={setRenaming}
              onMenu={(id, x, y) => setMenu({ id, x, y })}
              onReorder={(ids) => reorder(ids.map((id) => byId(id)!))}
            />
          ) : (
            'Notes'
          )
        }
        badge={
          state && (
            <button
              onClick={() => run(create().then(() => setEditing({ at: 0, scroll: 0 })))}
              className={panelIconClass}
              title="New note"
            >
              <PlusIcon size={11} />
            </button>
          )
        }
        panel="notes"
        mode={mode}
      />

      {!state ? (
        !activeCharacter && (
          <div className="px-3 py-3 text-xs text-text-dim">Log in to see your notes.</div>
        )
      ) : editing ? (
        <Editor
          key={idOf(state.current)}
          text={state.text}
          fontSize={panelFontSize}
          at={editing.at}
          scroll={editing.scroll}
          onChange={write}
          onDone={(scroll) => {
            setScrolled(scroll);
            setEditing(null);
          }}
        />
      ) : (
        <Reader
          key={idOf(state.current)}
          text={state.text}
          fontSize={panelFontSize}
          scroll={scrolled}
          onTick={(line) => write(tick(state.text, line))}
          onEdit={(at, scroll) => setEditing({ at, scroll })}
        />
      )}

      {menu && target && state && (
        <PopoverMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} className={menuClass}>
          <button
            className={menuItemClass}
            onClick={() => {
              setMenu(null);
              setRenaming(menu.id);
            }}
          >
            Rename
          </button>
          {([-1, 1] as const).map((step) => {
            const at = notes.indexOf(target);
            // (Shared ones stay after one's own)
            if (notes[at + step]?.shared !== target.shared) return null;
            return (
              <button
                key={step}
                className={menuItemClass}
                onClick={() => {
                  const order = notes.filter((n) => n !== target);
                  order.splice(at + step, 0, target);
                  reorder(order);
                  setMenu(null);
                }}
              >
                {step < 0 ? 'Move left' : 'Move right'}
              </button>
            );
          })}
          <button
            className={menuItemClass}
            onClick={() => run(change(target, { shared: !target.shared }))}
          >
            {target.shared
              ? `Only for ${charDisplayName(activeCharacter ?? '')}`
              : 'Show for every character'}
          </button>
          <div className={menuLineClass} />
          <MenuDeleteItem
            label={target.shared ? 'Delete it for every character' : 'Delete this note'}
            onDelete={() => {
              if (target === state.current) setEditing(null);
              run(remove(target));
            }}
          />
        </PopoverMenu>
      )}
    </div>
  );
});

/** Where in the text a click landed: the lines carry where they start */
function clickedAt(e: React.MouseEvent, text: string): number {
  const line = (e.target as Element).closest<HTMLElement>('[data-at]');
  if (!line) return text.length;
  const start = Number(line.dataset.at);
  const range = document.caretRangeFromPoint?.(e.clientX, e.clientY);
  if (range && line.contains(range.startContainer) && range.startContainer.nodeType === 3) {
    return start + range.startOffset;
  }
  const end = text.indexOf('\n', start);
  return end < 0 ? text.length : end;
}

function Reader({
  text,
  fontSize,
  scroll,
  onTick,
  onEdit,
}: {
  text: string;
  fontSize: number;
  scroll: number;
  onTick: (line: number) => void;
  onEdit: (at: number, scroll: number) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const first = useRef(scroll);
  useLayoutEffect(() => {
    if (boxRef.current) boxRef.current.scrollTop = first.current;
  }, []);
  let start = 0;
  return (
    <div
      ref={boxRef}
      onClick={(e) => {
        // (A stretch of text was marked, to copy it)
        if (window.getSelection?.()?.isCollapsed === false) return;
        onEdit(clickedAt(e, text), e.currentTarget.scrollTop);
      }}
      className={cn(TEXT_CLASS, 'flex-1 min-h-0 overflow-y-auto cursor-text')}
      style={{ fontSize }}
    >
      {text === '' && <div className="text-text-dim">Click to write. {HINT}</div>}
      {text !== '' &&
        text.split('\n').map((raw, i) => {
          const line = readLine(raw);
          const at = start;
          start += raw.length + 1;
          if (line.kind !== 'box') {
            return (
              <div
                key={i}
                data-at={at}
                className={cn(
                  'whitespace-pre-wrap break-words',
                  line.kind === 'heading' && 'font-bold text-white'
                )}
                style={{ minHeight: '1.5em' }}
              >
                {line.text}
              </div>
            );
          }
          return (
            <div
              key={i}
              className="flex items-start gap-2"
              style={{ paddingLeft: `${line.indent}ch` }}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={line.done}
                aria-label={line.text || 'Empty box'}
                onClick={(e) => {
                  e.stopPropagation();
                  onTick(i);
                }}
                className={cn(
                  // (Easier to hit than it looks: the space around it counts)
                  'relative before:absolute before:-inset-[4px] before:-left-3 before:-right-2',
                  'shrink-0 mt-[0.2em] flex items-center justify-center w-[1.1em] h-[1.1em] rounded-[3px] border cursor-pointer',
                  line.done
                    ? 'border-green/60 bg-green/20 text-green'
                    : 'border-text-dim hover:border-text-label'
                )}
              >
                {line.done && <CheckIcon size={8} />}
              </button>
              <span
                data-at={at + line.lead}
                className={cn(
                  'flex-1 min-w-0 whitespace-pre-wrap break-words',
                  line.done && 'line-through text-text-dim'
                )}
                style={{ minHeight: '1.5em' }}
              >
                {line.text}
              </span>
            </div>
          );
        })}
    </div>
  );
}

function Editor({
  text,
  fontSize,
  at,
  scroll,
  onChange,
  onDone,
}: {
  text: string;
  fontSize: number;
  at: number;
  scroll: number;
  onChange: (text: string) => void;
  onDone: (scroll: number) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const first = useRef({ at, scroll });
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    field.focus({ preventScroll: true });
    field.setSelectionRange(first.current.at, first.current.at);
    field.scrollTop = first.current.scroll;
  }, []);
  // A line added from the game goes to the end; the cursor stays where it was
  const cursor = useRef<[number, number] | null>(null);
  const typed = useRef(text);
  useLayoutEffect(() => {
    if (text === typed.current) return;
    typed.current = text;
    if (cursor.current) ref.current?.setSelectionRange(...cursor.current);
  }, [text]);
  return (
    <textarea
      ref={ref}
      value={text}
      placeholder={HINT}
      onChange={(e) => {
        typed.current = e.target.value;
        cursor.current = [e.target.selectionStart, e.target.selectionEnd];
        onChange(e.target.value);
      }}
      onSelect={(e) => {
        const { selectionStart, selectionEnd } = e.currentTarget;
        cursor.current = [selectionStart, selectionEnd];
      }}
      onBlur={(e) => onDone(e.currentTarget.scrollTop)}
      onKeyDown={(e) => {
        const field = e.currentTarget;
        if (e.key === 'Escape') {
          e.preventDefault(); // (it closes the panel otherwise)
          field.blur();
        } else if (
          e.key === 'Enter' &&
          !e.shiftKey &&
          field.selectionStart === field.selectionEnd
        ) {
          const next = enterInBox(field.value, field.selectionStart);
          if (!next) return;
          e.preventDefault();
          field.setSelectionRange(next.from, field.selectionStart);
          // (The one way in that Ctrl+Z can take back)
          document.execCommand(next.insert ? 'insertText' : 'delete', false, next.insert);
        }
      }}
      spellCheck={false}
      className={cn(TEXT_CLASS, 'flex-1 min-h-0 w-full bg-transparent resize-none outline-none')}
      style={{ fontSize }}
    />
  );
}
