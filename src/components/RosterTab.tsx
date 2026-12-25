import { useMemo, useState } from 'react';
import { useSocialContext } from '../contexts/SocialContext';
import { useNameColor } from '../hooks/useNameColor';
import { cn } from '../lib/cn';
import {
  houseOf,
  HOUSES,
  houseView,
  typedName,
  type HouseTag,
  type MemberLine,
} from '../lib/social';
import { GuildFlag } from './GuildFlag';
import { ChevronDownIcon, ChevronRightIcon, PlusIcon } from './icons';
import type { CardTarget } from './PersonCard';
import { PlayerDot, type OnNow, type SoulState } from './PlayerState';
import { menuPoint } from './PopoverMenu';
import { MudInput } from './shared';

const HOUSE_KEY = 'socialHouse';

const shortDate = (at: number) => {
  const date = new Date(at);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'today';
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  });
};

/** The castles and guilds with their people */
export function RosterTab({
  online,
  fontSize,
  onOpen,
}: {
  /** Those on now, by name in lower case */
  online: ReadonlyMap<string, OnNow>;
  fontSize: number;
  onOpen: (target: CardTarget) => void;
}) {
  const { book, change } = useSocialContext();
  const [tag, setTag] = useState<HouseTag>(
    () => houseOf(localStorage.getItem(HOUSE_KEY))?.tag ?? HOUSES[0].tag
  );
  const [pastOpen, setPastOpen] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  const views = useMemo(
    () => new Map(HOUSES.map((h) => [h.tag, houseView(book, h.tag)] as const)),
    [book]
  );
  const house = houseOf(tag)!;
  const { groups, readAt } = views.get(tag)!;
  const isOn = (m: MemberLine) => online.has(m.name.toLowerCase());
  const onCount = (t: HouseTag) =>
    views
      .get(t)!
      .groups.filter((g) => !g.past)
      .reduce((sum, g) => sum + g.members.filter(isOn).length, 0);

  const add = () => {
    const name = adding && typedName(adding);
    if (name) change(name, { [house.kind]: tag });
    setAdding(null);
  };

  return (
    <>
      <div className="flex items-center gap-px px-2 py-[3px] border-b border-border-subtle shrink-0">
        {HOUSES.map((h, i) => {
          const count = onCount(h.tag);
          return (
            <button
              key={h.tag}
              onClick={() => {
                setTag(h.tag);
                setAdding(null);
                localStorage.setItem(HOUSE_KEY, h.tag);
              }}
              aria-pressed={h.tag === tag}
              title={`${h.name}: ${count} on now`}
              className={cn(
                'flex items-center gap-[2px] h-[22px] px-[3px] rounded cursor-pointer transition-all',
                h.tag === tag
                  ? 'bg-text-primary/15'
                  : 'opacity-75 hover:opacity-100 hover:bg-bg-secondary',
                // Castles on the left, guilds on the right
                i > 0 && h.kind !== HOUSES[i - 1].kind && 'ml-auto'
              )}
            >
              <GuildFlag tag={h.tag} size={10} />
              <span
                className={cn(
                  'text-[9px] font-mono tabular-nums',
                  count > 0 ? 'text-text-label' : 'text-text-dim'
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div
        className="panel-content flex-1 min-h-0 overflow-y-auto pb-1.5 font-mono"
        style={{ fontSize: fontSize + 'px' }}
      >
        <div className="flex items-baseline px-3 pt-[5px] pb-0.5">
          <span className="flex-1 font-bold text-text-primary">{house.name}</span>
          <span
            className="text-[9.5px] text-text-dim"
            title={
              house.kind === 'castle'
                ? 'The golden plaque in the palace of Soriktos names the nobles. Read it to bring this up to date. The others are known by their flag on the who list.'
                : "Read the member list at the guild to bring this up to date. DartForge takes it in as it's printed."
            }
          >
            {readAt
              ? `${house.kind === 'castle' ? 'plaque' : 'list'} read ${shortDate(readAt)}`
              : house.kind === 'castle'
                ? 'plaque not read yet'
                : 'list not read yet'}
          </span>
        </div>

        {groups.length === 0 && (
          <div className="px-3 py-1.5 text-[11px] text-text-dim">Nobody known yet.</div>
        )}
        {groups.map(({ label, members, past }) => (
          <div key={label ?? ''}>
            {label &&
              (past ? (
                <button
                  onClick={() => setPastOpen((o) => !o)}
                  className="w-full flex items-center gap-1 px-3 pt-[5px] pb-px text-[9.5px] text-text-dim hover:text-text-label cursor-pointer"
                >
                  {pastOpen ? <ChevronDownIcon size={8} /> : <ChevronRightIcon size={8} />}
                  <span className="flex-1 text-left">{label}</span>
                  {members.length}
                </button>
              ) : (
                <div className="px-3 pt-[5px] pb-px text-[9.5px] text-text-dim">{label}</div>
              ))}
            {(!past || pastOpen) &&
              members.map((m) => (
                <MemberRow
                  key={m.name}
                  member={m}
                  on={online.get(m.name.toLowerCase())?.state ?? null}
                  note={book.people[m.name.toLowerCase()]?.note}
                  onOpen={(at) =>
                    onOpen({ name: m.name, title: online.get(m.name.toLowerCase())?.title, ...at })
                  }
                />
              ))}
          </div>
        ))}

        {adding === null ? (
          <button
            onClick={() => setAdding('')}
            className="flex items-center gap-1.5 px-3 pt-1.5 text-[11px] text-cyan/80 hover:text-cyan cursor-pointer"
          >
            <PlusIcon size={8} /> Add someone
          </button>
        ) : (
          <div className="px-3 pt-1.5">
            <MudInput
              autoFocus
              accent="cyan"
              size="sm"
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') add();
                else if (e.key === 'Escape') {
                  e.preventDefault(); // only this, not the panel too
                  setAdding(null);
                }
              }}
              // (Not on switching to another program, in the middle of a name)
              onBlur={() => document.hasFocus() && add()}
              placeholder={`Name, then Enter`}
              aria-label={`Add someone to ${house.name}`}
              className="w-full"
            />
          </div>
        )}
      </div>
    </>
  );
}

function MemberRow({
  member,
  on,
  note,
  onOpen,
}: {
  member: MemberLine;
  /** How they are, null when not on */
  on: SoulState | null;
  note?: string;
  onOpen: (at: { x: number; y: number }) => void;
}) {
  const colorOf = useNameColor();
  return (
    <button
      data-member={member.name}
      onClick={(e) => onOpen(menuPoint(e))}
      title={note}
      className="w-full flex items-center gap-1.5 px-3 py-[2px] text-left hover:bg-bg-secondary/60 focus-visible:outline-offset-[-1px]! cursor-pointer"
    >
      <PlayerDot state={on} />
      <span
        className={cn('flex-1 min-w-0 truncate', on ? 'text-text-primary' : 'text-text-label')}
        style={on ? { color: colorOf(member.name) } : undefined}
      >
        {member.name}
        {note && <span className="text-text-dim text-[10px]"> {note}</span>}
      </span>
      {member.post ? (
        <span className="shrink-0 text-[10px] text-amber/80">{member.post}</span>
      ) : (
        !on &&
        member.seen && (
          <span className="shrink-0 text-[10px] text-text-dim">{shortDate(member.seen)}</span>
        )
      )}
    </button>
  );
}
