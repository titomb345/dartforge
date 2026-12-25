import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { cn } from '../lib/cn';
import { fitTabs } from '../lib/counterPeriods';
import { menuClass, menuItemClass } from './MenuButton';
import { PopoverMenu } from './PopoverMenu';

const GAP = 10;
/** "+12" and its space */
const MORE_WIDTH = 26;

/** One tab: a counter, a note */
export interface TitleTab {
  id: string;
  name: string;
  /** Before the name */
  mark?: React.ReactNode;
  title: string;
  /** Beside the name in the list behind "+3" */
  extra?: React.ReactNode;
  /** Runs: "+3" says so when it is behind it */
  running?: boolean;
}

function TabLabel({ tab }: { tab: TitleTab }) {
  return (
    <>
      {tab.mark && <span className="shrink-0 opacity-70">{tab.mark}</span>}
      <span className="truncate max-w-[130px]">{tab.name}</span>
    </>
  );
}

const tabClass = 'flex items-center gap-1 whitespace-nowrap border-b';

function Tab({
  tab,
  current,
  accent,
  onSelect,
  onRename,
  onMenu,
}: {
  tab: TitleTab;
  current: boolean;
  accent: string;
  onSelect: () => void;
  onRename: () => void;
  onMenu?: (x: number, y: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tab.id,
  });
  return (
    <button
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={onSelect}
      onDoubleClick={onRename}
      onContextMenu={(e) => {
        if (!onMenu) return;
        e.preventDefault();
        const box = e.currentTarget.getBoundingClientRect();
        onMenu(box.left, box.bottom + 2);
      }}
      aria-pressed={current}
      title={tab.title}
      style={{
        transform: CSS.Transform.toString(transform ? { ...transform, y: 0 } : null),
        transition,
        zIndex: isDragging ? 50 : undefined,
        opacity: isDragging ? 0.8 : 1,
      }}
      className={cn(
        tabClass,
        'min-w-0 cursor-pointer',
        current
          ? cn('text-text-heading', accent)
          : 'text-text-dim border-transparent hover:text-text-label'
      )}
    >
      <TabLabel tab={tab} />
    </button>
  );
}

/** Tabs as a panel's title: those that fit on its line, the rest behind "+3" */
export function TitleTabs({
  tabs,
  currentId,
  accent,
  onSelect,
  onRename,
  onMenu,
  onReorder,
}: {
  tabs: TitleTab[];
  currentId: string | null;
  /** The line under the current one, as a class ("border-amber") */
  accent: string;
  onSelect: (id: string) => void;
  /** Double-clicked */
  onRename: (id: string) => void;
  /** Right-clicked */
  onMenu?: (id: string, x: number, y: number) => void;
  onReorder: (ids: string[]) => void;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const sizer = useRef<HTMLSpanElement>(null);
  const [room, setRoom] = useState(Infinity);
  const [widths, setWidths] = useState<number[]>([]);
  const [more, setMore] = useState<{ x: number; y: number } | null>(null);
  const closeMore = useCallback(() => setMore(null), []);

  const labels = tabs.map((t) => `${t.name}/${!!t.mark}`).join('\n');
  useLayoutEffect(() => {
    if (!box.current || !sizer.current) return;
    const measure = () => {
      setRoom(box.current?.clientWidth ?? Infinity);
      const next = [...(sizer.current?.children ?? [])].map((el) =>
        Math.ceil(el.getBoundingClientRect().width)
      );
      setWidths((now) => (now.join() === next.join() ? now : next));
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(box.current);
    sizes.observe(sizer.current); // the font can arrive late
    return () => sizes.disconnect();
  }, [labels]);

  const [shown, hidden] = useMemo(() => {
    const current = tabs.findIndex((c) => c.id === currentId);
    const fit = new Set(
      fitTabs(
        tabs.map((_, i) => widths[i] ?? 0),
        GAP,
        MORE_WIDTH,
        room,
        current
      )
    );
    return [tabs.filter((_, i) => fit.has(i)), tabs.filter((_, i) => !fit.has(i))];
  }, [tabs, currentId, widths, room]);

  const runs = hidden.filter((c) => c.running).map((c) => c.name);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = tabs.map((c) => c.id);
    onReorder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };

  return (
    <span ref={box} className="relative flex-1 min-w-0 flex items-center" style={{ gap: GAP }}>
      {/* Every tab at its full width, to measure; never seen */}
      <span aria-hidden className="absolute inset-0 overflow-hidden invisible pointer-events-none">
        <span ref={sizer} className="w-max flex">
          {tabs.map((c) => (
            <span key={c.id} className={tabClass}>
              <TabLabel tab={c} />
            </span>
          ))}
        </span>
      </span>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={shown.map((c) => c.id)} strategy={horizontalListSortingStrategy}>
          {shown.map((c) => (
            <Tab
              key={c.id}
              tab={c}
              current={c.id === currentId}
              accent={accent}
              onSelect={() => onSelect(c.id)}
              onRename={() => onRename(c.id)}
              onMenu={onMenu && ((x, y) => onMenu(c.id, x, y))}
            />
          ))}
        </SortableContext>
      </DndContext>
      {hidden.length > 0 && (
        <button
          onClick={(e) => {
            const at = e.currentTarget.getBoundingClientRect();
            setMore({ x: at.left, y: at.bottom + 2 });
          }}
          title={`${hidden.length} more: ${hidden.map((c) => c.name).join(', ')}${runs.length > 0 ? `\nRunning: ${runs.join(', ')}` : ''}`}
          className={cn(
            'shrink-0 min-w-[20px] h-[20px] text-[11px] rounded hover:text-text-primary hover:bg-bg-secondary cursor-pointer',
            runs.length > 0 ? 'text-green' : 'text-text-dim'
          )}
        >
          +{hidden.length}
        </button>
      )}
      {more && (
        <PopoverMenu x={more.x} y={more.y} onClose={closeMore} className={menuClass}>
          {hidden.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                onSelect(c.id);
                closeMore();
              }}
              className={menuItemClass}
            >
              <TabLabel tab={c} />
              <span className="ml-auto pl-3 text-text-dim tabular-nums">{c.extra}</span>
            </button>
          ))}
        </PopoverMenu>
      )}
    </span>
  );
}

/** The title while a tab is renamed. `onDone` with null: nothing else was
 *  typed, leave it as it is (it may have changed meanwhile) */
export function RenameInput({
  value,
  label,
  maxLength,
  placeholder,
  className,
  onDone,
}: {
  value: string;
  label: string;
  maxLength?: number;
  placeholder?: string;
  /** The border's color */
  className: string;
  onDone: (name: string | null) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [start] = useState(value);
  return (
    <input
      autoFocus
      type="text"
      aria-label={label}
      maxLength={maxLength}
      placeholder={placeholder}
      value={draft}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onDone(draft === start ? null : draft.trim() || null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') {
          e.preventDefault(); // (it closes the panel otherwise)
          onDone(null);
        }
      }}
      className={cn(
        'flex-1 min-w-0 h-6 px-1.5 bg-bg-secondary border rounded outline-none text-text-heading',
        className
      )}
    />
  );
}
