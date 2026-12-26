import { memo, useState, useRef, useCallback } from 'react';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { QuickButton } from '../types';
import { cn } from '../lib/cn';
import { focusCommandInput } from '../lib/commandFocus';
import {
  nextStep,
  quickButtonFace,
  sharedName,
  splitLabel,
  toggleSteps,
} from '../lib/quickButtons';
import { QuickButtonEditor } from './QuickButtonEditor';
import { QuickButtonFace, quickButtonClass } from './QuickButtonFace';
import { PopoverMenu } from './PopoverMenu';
import { CheckIcon, PlusIcon } from './icons';

const EDIT_HINT = 'Right click to edit';

/** `toStep`: a toggle's step to go to, instead of the next one */
type FireQuickButton = (
  body: string,
  bodyMode: 'commands' | 'script',
  toggleBtn?: QuickButton,
  toStep?: number
) => void;

interface QuickButtonBarProps {
  buttons: QuickButton[];
  onFire: FireQuickButton;
  onAdd: (data: Omit<QuickButton, 'id'>) => void;
  onUpdate: (id: string, data: Partial<QuickButton>) => void;
  onDelete: (id: string) => void;
  onReorder: (newButtons: QuickButton[]) => void;
  getVariable: (name: string) => string;
  onSetVariable: (name: string, value: string) => void;
  /** At the right end of the line */
  children?: React.ReactNode;
}

function SortableQuickButton({
  btn,
  onFire,
  onContextMenu,
  isDragging: isAnyDragging,
  getVariable,
}: {
  btn: QuickButton;
  onFire: FireQuickButton;
  onContextMenu: (e: React.MouseEvent, btn: QuickButton) => void;
  isDragging: boolean;
  getVariable: (name: string) => string;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging: isSelfDragging,
  } = useSortable({ id: btn.id });

  const { label: displayLabel, color: displayColor, step } = quickButtonFace(btn, getVariable);
  const isToggle = step !== null;

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isSelfDragging ? 50 : undefined,
    opacity: isSelfDragging ? 0.8 : 1,
    cursor: isAnyDragging ? 'grabbing' : undefined,
  };

  const enabled = btn.enabled;
  const summary = enabled
    ? isToggle
      ? `${displayLabel}. A click: ${toggleSteps(btn.toggle!)[nextStep(btn.toggle!, String(step))].label}`
      : btn.body.trim().split('\n')[0] || 'Does nothing yet'
    : `${displayLabel} (disabled)`;

  return (
    <div ref={setNodeRef} style={style} className="flex" {...attributes} {...listeners}>
      <button
        data-qb-id={btn.id}
        aria-disabled={!enabled}
        onClick={() => {
          if (btn.enabled) {
            if (isToggle) {
              onFire('', 'commands', btn);
            } else {
              onFire(btn.body, btn.bodyMode);
            }
          }
        }}
        onContextMenu={(e) => onContextMenu(e, btn)}
        className={cn(quickButtonClass, !enabled && 'qb-key-off')}
        title={`${summary}\n${EDIT_HINT}`}
      >
        {enabled ? (
          <QuickButtonFace label={displayLabel} color={displayColor} isToggle={isToggle} />
        ) : (
          (splitLabel(displayLabel) ?? [displayLabel]).map((part) => (
            <span key={part} className="line-through decoration-1">
              {part}
            </span>
          ))
        )}
      </button>
    </div>
  );
}

export const QuickButtonBar = memo(function QuickButtonBar({
  buttons,
  onFire,
  onAdd,
  onUpdate,
  onDelete,
  onReorder,
  getVariable,
  onSetVariable,
  children,
}: QuickButtonBarProps) {
  const [editorState, setEditorState] = useState<{
    mode: 'add' | 'edit';
    button: QuickButton | null;
    anchorRect: DOMRect | null;
  } | null>(null);

  const [contextMenu, setContextMenu] = useState<{
    button: QuickButton;
    x: number;
    y: number;
  } | null>(null);

  const [draggingId, setDraggingId] = useState<string | null>(null);

  const addBtnRef = useRef<HTMLButtonElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  );

  const openAdd = useCallback(() => {
    const rect = addBtnRef.current?.getBoundingClientRect() ?? null;
    setEditorState({ mode: 'add', button: null, anchorRect: rect });
    setContextMenu(null);
  }, []);

  const openEdit = useCallback((btn: QuickButton, rect: DOMRect) => {
    setEditorState({ mode: 'edit', button: btn, anchorRect: rect });
    setContextMenu(null);
  }, []);

  const closeEditor = useCallback(() => {
    setEditorState(null);
    focusCommandInput();
  }, []);

  const handleContextMenu = useCallback((e: React.MouseEvent, btn: QuickButton) => {
    e.preventDefault();
    setContextMenu({ button: btn, x: e.clientX, y: e.clientY });
  }, []);

  const closeContextMenu = useCallback(() => setContextMenu(null), []);

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setDraggingId(String(event.active.id));
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setDraggingId(null);
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const oldIndex = buttons.findIndex((b) => b.id === active.id);
      const newIndex = buttons.findIndex((b) => b.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return;

      onReorder(arrayMove(buttons, oldIndex, newIndex));
    },
    [buttons, onReorder]
  );

  const buttonIds = buttons.map((b) => b.id);

  return (
    <div className="flex flex-wrap items-start shrink-0 gap-x-2 gap-y-1 px-[5px] pt-1">
      <div data-help-id="quick-buttons" className="flex flex-wrap items-center gap-1 max-w-full">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={buttonIds} strategy={horizontalListSortingStrategy}>
            {buttons.map((btn) => (
              <SortableQuickButton
                key={btn.id}
                btn={btn}
                onFire={onFire}
                onContextMenu={handleContextMenu}
                isDragging={draggingId != null}
                getVariable={getVariable}
              />
            ))}
          </SortableContext>
        </DndContext>

        {/* Add button */}
        <button
          ref={addBtnRef}
          onClick={openAdd}
          className="w-5 h-[22px] rounded-[5px] text-text-dim hover:text-text-heading hover:bg-white/5 flex items-center justify-center cursor-pointer"
          title="Add quick button"
        >
          <PlusIcon size={10} />
        </button>
      </div>
      {children}

      {/* Context menu */}
      {contextMenu && (
        <ContextMenuOverlay
          button={contextMenu.button}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={closeContextMenu}
          onEdit={(btn) => {
            const el = document.querySelector(`[data-qb-id="${btn.id}"]`);
            const rect = el?.getBoundingClientRect() ?? new DOMRect(contextMenu.x, contextMenu.y);
            openEdit(btn, rect);
          }}
          onDelete={onDelete}
          onFire={onFire}
          getVariable={getVariable}
          onToggleEnabled={(btn) => onUpdate(btn.id, { enabled: !btn.enabled })}
        />
      )}

      {/* Editor popover */}
      {editorState && (
        <QuickButtonEditor
          button={editorState.button}
          anchorRect={editorState.anchorRect}
          startStep={editorState.button && quickButtonFace(editorState.button, getVariable).step}
          onSave={(data, stepNow) => {
            if (editorState.mode === 'edit' && editorState.button) {
              onUpdate(editorState.button.id, data);
              // The step it is on (it may have moved on meanwhile) may have a
              // new number, or a new variable
              const was = editorState.button.toggle;
              const step = quickButtonFace(editorState.button, getVariable).step;
              const now = step === null ? null : stepNow(step);
              if (
                data.toggle &&
                now !== null &&
                (now !== step || data.toggle.variable !== was?.variable)
              )
                onSetVariable(data.toggle.variable, String(now));
            } else {
              onAdd(data);
            }
            closeEditor();
          }}
          onCancel={closeEditor}
        />
      )}
    </div>
  );
});

/* ── Context Menu ─────────────────────────────────────────────── */

interface ContextMenuOverlayProps {
  button: QuickButton;
  x: number;
  y: number;
  onClose: () => void;
  onEdit: (btn: QuickButton) => void;
  onDelete: (id: string) => void;
  onFire: FireQuickButton;
  getVariable: (name: string) => string;
  onToggleEnabled: (btn: QuickButton) => void;
}

function ContextMenuOverlay({
  button,
  x,
  y,
  onClose,
  onEdit,
  onDelete,
  onFire,
  getVariable,
  onToggleEnabled,
}: ContextMenuOverlayProps) {
  // Two-step delete, mirroring ConfirmDeleteButton: first click arms the
  // row as "Delete?", second click deletes. Closing the menu disarms it.
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const face = quickButtonFace(button, getVariable);
  // With two steps a click goes to the other one anyway
  const steps = button.toggle && button.enabled ? toggleSteps(button.toggle) : [];
  // The title says the name all steps share, the rows what differs
  const name = steps.length > 2 ? sharedName(steps) : null;

  const itemClass = 'w-full px-3 py-1.5 text-[11px] text-left transition-colors cursor-pointer';
  const activeClass = `${itemClass} text-text-label hover:bg-bg-secondary/60`;
  const dangerClass = `${itemClass} text-red hover:bg-red/10`;
  const confirmClass = `${itemClass} text-red bg-red/10 hover:bg-red/20 font-semibold`;

  return (
    <PopoverMenu
      x={x}
      y={y}
      onClose={onClose}
      className="bg-bg-primary border border-border rounded shadow-lg py-1 min-w-[140px]"
    >
      {/* Header — button name */}
      <div
        className="px-3 py-1 text-[10px] font-mono font-semibold truncate border-b border-border-dim mb-0.5"
        style={name ? undefined : { color: face.color }}
      >
        {name ?? face.label}
      </div>
      {steps.length > 2 && (
        <>
          {steps.map((s, i) => (
            <button
              key={i}
              onClick={() => {
                onFire('', 'commands', button, i);
                onClose();
              }}
              className={`${activeClass} flex items-center gap-1.5`}
              title={`Go straight to ${s.label}`}
            >
              <span className="shrink-0 w-2 h-2 rounded-full" style={{ background: s.color }} />
              <span className="flex-1">{(name && splitLabel(s.label)?.[1]) || s.label}</span>
              {i === face.step && <CheckIcon size={10} />}
            </button>
          ))}
          <div className="h-px bg-border-dim mx-1.5 my-0.5" />
        </>
      )}
      <button
        onClick={() => {
          onEdit(button);
          onClose();
        }}
        className={activeClass}
      >
        Edit
      </button>
      <button
        onClick={() => {
          onToggleEnabled(button);
          onClose();
        }}
        className={activeClass}
      >
        {button.enabled ? 'Disable' : 'Enable'}
      </button>
      <div className="h-px bg-border-dim mx-1.5 my-0.5" />
      {confirmingDelete ? (
        <button
          onClick={() => {
            onDelete(button.id);
            onClose();
          }}
          className={confirmClass}
          title="Click again to delete"
        >
          Delete?
        </button>
      ) : (
        <button onClick={() => setConfirmingDelete(true)} className={dangerClass}>
          Delete
        </button>
      )}
    </PopoverMenu>
  );
}
