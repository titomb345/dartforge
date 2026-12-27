import { memo, useMemo, useState } from 'react';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { cn } from '../lib/cn';
import { charDisplayName, panelRootClass } from '../lib/panelUtils';
import { CATEGORY_LABELS } from '../lib/skillCategories';
import {
  findSkills,
  skillGroups,
  skillSections,
  typedCount,
  type SkillRow,
  type SkillSection,
  type SkillSort,
  type SkillView,
} from '../lib/skillBoard';
import {
  getImprovesToNextTier,
  getTierForCount,
  getTierProgress,
  SKILL_TIERS,
} from '../lib/skillTiers';
import type { PinnablePanelProps } from '../types';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  PlusIcon,
  SearchIcon,
  TrendingUpIcon,
  XIcon,
} from './icons';
import {
  MenuDeleteItem,
  menuClass,
  menuItemClass,
  menuLineClass,
  panelIconClass,
} from './MenuButton';
import { PanelHeader } from './PanelHeader';
import { PowercastBoard } from './PowercastBoard';
import { menuPoint, PopoverMenu } from './PopoverMenu';
import { MudButton, MudInput, ToggleSwitch } from './shared';

const TABS: { view: SkillView; label: string; title: string }[] = [
  { view: 'combat', label: 'Combat', title: 'Combat skills' },
  { view: 'magic', label: 'Magic', title: 'Magic skills and spells' },
  { view: 'crafting', label: 'Craft', title: 'Crafting skills' },
];
/** Behind "More", which has no room to say which: the list has headings then */
const MORE: SkillView[] = ['lately', 'all', 'movement', 'thief', 'language', 'pets', 'other'];

/** Beside the groups of skills, the powercast journal */
type View = SkillView | 'powercasts';

const viewLabel = (v: View) =>
  v === 'powercasts'
    ? 'Powercasts'
    : v === 'lately'
      ? 'Lately'
      : v === 'all'
        ? 'All skills'
        : CATEGORY_LABELS[v];

const VIEW_KEY = 'skillView';
const SORT_KEY = 'skillSort';
const FOLD_KEY = 'skillFolded';
const SPLIT_KEY = 'skillSplitCombat';

/** From here on a rank is written in gold */
const LEGENDARY = SKILL_TIERS.find((t) => t.name === 'legendary')!.level;

/** "a grand master" as the list has room for it: "grand master" */
const rankWord = (name: string) => name.replace(/^an? /, '');

const COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_7.3em_3.8em_2.9em] gap-x-[0.6em] items-baseline px-2.5';

/** The skill that was clicked, and where on the page */
interface Target {
  skill: string;
  pet?: string;
  x: number;
  y: number;
}

function readFolded(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

export const SkillPanel = memo(function SkillPanel({ mode = 'slideout' }: PinnablePanelProps) {
  const { activeCharacter, skillData } = useSkillTrackerContext();
  const { panelFontSize } = useAppSettingsContext();
  const [picked, setPicked] = useState(() => localStorage.getItem(VIEW_KEY) ?? 'combat');
  const [sort, setSort] = useState<SkillSort>(() => {
    const saved = localStorage.getItem(SORT_KEY);
    return saved === 'name' || saved === 'next' ? saved : 'count';
  });
  const [folded, setFolded] = useState(readFolded);
  const [split, setSplit] = useState(() => localStorage.getItem(SPLIT_KEY) !== 'false');
  /** What is searched for; null: not searching */
  const [search, setSearch] = useState<string | null>(null);
  const [moreAt, setMoreAt] = useState<{ x: number; y: number } | null>(null);
  const [target, setTarget] = useState<Target | null>(null);

  const groups = useMemo(() => skillGroups(skillData), [skillData]);
  // (A group picked for another character may be empty here)
  const skillView: SkillView =
    [...TABS.map((t) => t.view), ...MORE].find(
      (v) => v === picked && (v === 'lately' || TABS.some((t) => t.view === v) || groups.has(v))
    ) ?? 'all';
  const view: View = picked === 'powercasts' ? picked : skillView;
  const inMore = view === 'powercasts' || MORE.includes(view);
  const journal = view === 'powercasts' && search === null;

  const sections = useMemo<SkillSection[]>(() => {
    if (search) return [{ id: 'found', label: '', rows: findSkills(skillData, search, sort) }];
    return skillSections(skillData, skillView, sort, Date.now(), split);
  }, [skillData, skillView, sort, split, search]);

  const choose = (next: View) => {
    setPicked(next);
    setSearch(null);
    localStorage.setItem(VIEW_KEY, next);
  };
  const tabClass = (on: boolean) =>
    cn(
      'flex items-center gap-1 border-b cursor-pointer',
      on && !search
        ? 'text-text-heading border-green'
        : 'text-text-dim border-transparent hover:text-text-label'
    );
  const chooseSort = (next: SkillSort) => {
    setSort(next);
    localStorage.setItem(SORT_KEY, next);
  };
  const fold = (id: string) => {
    const next = folded.includes(id) ? folded.filter((f) => f !== id) : [...folded, id];
    setFolded(next);
    localStorage.setItem(FOLD_KEY, JSON.stringify(next));
  };

  const column = (key: SkillSort, label: string, title: string, className?: string) => (
    <button
      onClick={() => chooseSort(key)}
      title={title}
      className={cn(
        'relative cursor-pointer hover:text-text-label',
        sort === key && 'text-text-label',
        className
      )}
    >
      {label}
      {/* (Beside the word, which stays where it is) */}
      {sort === key && <span className="absolute">▾</span>}
    </button>
  );

  return (
    <div className={panelRootClass(mode === 'pinned')}>
      <PanelHeader
        icon={<TrendingUpIcon size={12} />}
        title={
          <span className="flex items-center gap-2.5">
            {TABS.map((t) => (
              <button
                key={t.view}
                onClick={() => choose(t.view)}
                aria-pressed={view === t.view}
                title={t.title}
                className={tabClass(view === t.view)}
              >
                {t.label}
              </button>
            ))}
            <button
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                setMoreAt({ x: box.left, y: box.bottom });
              }}
              aria-pressed={inMore}
              title={inMore ? `${viewLabel(view)}. Click for the other groups` : 'The other groups'}
              className={tabClass(inMore)}
            >
              {view === 'powercasts' ? 'Pcasts' : 'More'}
              <ChevronDownIcon size={9} />
            </button>
          </span>
        }
        panel="skills"
        mode={mode}
        badge={
          activeCharacter && (
            <button
              onClick={() => setSearch(search === null ? '' : null)}
              className={cn(panelIconClass, search !== null && 'text-text-primary')}
              title="Find a skill, spell or language"
            >
              <SearchIcon size={12} />
            </button>
          )
        }
      />

      {!activeCharacter ? (
        <div className="px-3 py-3 text-xs text-text-dim">Log in to see your skills.</div>
      ) : journal ? (
        <PowercastBoard />
      ) : (
        <>
          {search !== null ? (
            <div className="shrink-0 flex items-center gap-1 px-2 h-[25px] border-b border-border-dim">
              <MudInput
                autoFocus
                size="sm"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return;
                  e.preventDefault(); // only this, not the panel too
                  setSearch(null);
                }}
                placeholder="Name or short form, like 2hs"
                className="flex-1 min-w-0"
              />
              <button
                onClick={() => setSearch(null)}
                className={panelIconClass}
                title="Close (Esc)"
              >
                <XIcon size={10} />
              </button>
            </div>
          ) : (
            <div
              className={cn(
                COLUMNS,
                'shrink-0 h-[25px] content-center border-b border-border-dim font-mono text-text-dim text-left'
              )}
              style={{ fontSize: `${panelFontSize}px` }}
            >
              {view === 'lately' ? (
                <>
                  <span>Skill</span>
                  <span>Rank</span>
                  <span className="text-right">Imps</span>
                  <span className="text-right">Next</span>
                </>
              ) : (
                <>
                  {column('name', 'Skill', 'Sort by name', 'text-left')}
                  <span>Rank</span>
                  {column('count', 'Imps', 'Sort by improves', 'text-right')}
                  {column('next', 'Next', 'Closest to the next rank first', 'text-right')}
                </>
              )}
            </div>
          )}
          <div
            className="flex-1 min-h-0 overflow-y-auto font-mono pb-1"
            style={{ fontSize: `${panelFontSize}px` }}
          >
            {sections.every((s) => s.rows.length === 0) && (
              <div className="px-3 py-3 text-text-dim">
                {search
                  ? 'No skill like that.'
                  : view === 'lately'
                    ? 'Nothing improved in the last 30 days.'
                    : 'Nothing here yet. The game sends your skills when you log in.'}
              </div>
            )}
            {sections.map((s) => {
              const closed = folded.includes(s.id);
              const alone = !s.label || (sections.length === 1 && !inMore);
              return (
                <div key={s.id}>
                  {!alone && (
                    <button
                      onClick={() => fold(s.id)}
                      className="sticky top-0 z-10 w-full flex items-center gap-1 px-2.5 pt-1.5 pb-0.5 bg-bg-primary text-left text-text-dim hover:text-text-label cursor-pointer"
                      title={`${s.rows.length} skill${s.rows.length === 1 ? '' : 's'}, ${total(s)} improves`}
                    >
                      {closed ? <ChevronRightIcon size={8} /> : <ChevronDownIcon size={8} />}
                      <span className="font-semibold">{s.label}</span>
                      <span className="flex-1 h-px bg-border-dim ml-1" />
                      {closed && <span>{s.rows.length}</span>}
                    </button>
                  )}
                  {(alone || !closed) &&
                    s.rows.map((row) => (
                      <Row
                        key={`${row.pet ?? ''}/${row.record.skill}`}
                        row={row}
                        showPet={!s.label}
                        onOpen={setTarget}
                      />
                    ))}
                </div>
              );
            })}
          </div>
        </>
      )}
      {moreAt && (
        <PopoverMenu
          x={moreAt.x}
          y={moreAt.y}
          onClose={() => setMoreAt(null)}
          className={cn(menuClass, 'w-[210px] max-h-[80vh]')}
        >
          <button
            onClick={() => {
              choose('powercasts');
              setMoreAt(null);
            }}
            className={cn(menuItemClass, view === 'powercasts' && 'text-green')}
            title="Each powercast, and which modifier works best"
          >
            Powercasts
          </button>
          {MORE.filter((v) => v === 'lately' || v === 'all' || groups.has(v)).map((v) => (
            <button
              key={v}
              onClick={() => {
                choose(v);
                setMoreAt(null);
              }}
              className={cn(menuItemClass, v === view && 'text-green')}
            >
              <span className="flex-1">{viewLabel(v)}</span>
              <span className="text-[9px] text-text-dim">{groups.get(v)}</span>
            </button>
          ))}
          <div className={menuLineClass} />
          <Options
            split={split}
            onSplit={(on) => {
              setSplit(on);
              localStorage.setItem(SPLIT_KEY, String(on));
            }}
            show={(name) => {
              setMoreAt(null);
              setSearch(name);
            }}
          />
        </PopoverMenu>
      )}
      {target && (
        <SkillCard
          key={`${target.pet ?? ''}/${target.skill}`}
          target={target}
          onClose={() => setTarget(null)}
        />
      )}
    </div>
  );
});

const total = (s: SkillSection) =>
  s.rows.reduce((sum, r) => sum + r.record.count, 0).toLocaleString();

const Row = memo(function Row({
  row: { record, name, pet },
  showPet,
  onOpen,
}: {
  row: SkillRow;
  showPet: boolean;
  onOpen: (target: Target) => void;
}) {
  const { count } = record;
  const tier = getTierForCount(count);
  const next = getImprovesToNextTier(count);
  const gold = tier.level >= LEGENDARY;
  return (
    <button
      data-skill-row={record.skill}
      onClick={(e) => onOpen({ skill: record.skill, pet, ...menuPoint(e) })}
      className={cn(
        COLUMNS,
        'group/row relative w-full py-[2.5px] text-left cursor-pointer hover:bg-bg-secondary/60 focus-visible:outline-offset-[-1px]!'
      )}
      title={name}
    >
      <span className="truncate text-text-primary">
        {showPet && pet && <span className="text-text-dim">{charDisplayName(pet)} </span>}
        {name}
      </span>
      <span className={cn('truncate', gold ? 'text-amber' : 'text-text-label')}>
        {rankWord(tier.name)}
      </span>
      <span className="text-right text-text-heading">{count.toLocaleString()}</span>
      <span className="text-right text-text-dim">{next > 0 ? next.toLocaleString() : ''}</span>
      {/* How far through the rank */}
      {count > 0 && next > 0 && (
        <span className="absolute left-2.5 right-2.5 bottom-0 h-px bg-white/[0.06] group-hover/row:h-[2px]">
          <span
            className={cn('block h-full', gold ? 'bg-amber/60' : 'bg-green/50')}
            style={{ width: `${getTierProgress(count)}%` }}
          />
        </span>
      )}
    </button>
  );
});

function Options({
  split,
  onSplit,
  show,
}: {
  split: boolean;
  onSplit: (on: boolean) => void;
  /** Close the menu and find this skill in the list */
  show: (skill: string) => void;
}) {
  const { addSkill, skillData } = useSkillTrackerContext();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [count, setCount] = useState('');
  const skill = name.trim().toLowerCase();
  const known = skillData.skills[skill];
  const typed = count.trim() ? typedCount(count, 0) : 0;
  return (
    <>
      <div className="flex items-center justify-between gap-2 px-2 py-1 text-text-label">
        Split up combat
        <ToggleSwitch checked={split} onChange={onSplit} accent="#50fa7b" />
      </div>
      {adding ? (
        <form
          className="flex flex-col gap-1.5 px-2 py-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (!skill || (!known && typed === null)) return;
            if (!known) addSkill(skill, typed ?? 0);
            show(skill);
          }}
        >
          <MudInput
            autoFocus
            size="sm"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Skill, as the game names it"
          />
          {known && (
            <span className="text-text-dim">
              You have it already: {known.count.toLocaleString()} improves.
            </span>
          )}
          <span className="flex gap-1.5">
            <MudInput
              size="sm"
              inputMode="numeric"
              value={count}
              onChange={(e) => setCount(e.target.value)}
              disabled={!!known}
              placeholder="Improves"
              className="flex-1 min-w-0 disabled:opacity-40"
            />
            <MudButton
              type="submit"
              size="sm"
              accent="green"
              disabled={!skill || (!known && typed === null)}
            >
              {known ? 'Show it' : 'Add'}
            </MudButton>
          </span>
        </form>
      ) : (
        <button className={menuItemClass} onClick={() => setAdding(true)}>
          <PlusIcon size={9} />
          Add a skill
        </button>
      )}
    </>
  );
}

/** One skill in full: how far along, when it last improved; correct or delete it */
function SkillCard({ target, onClose }: { target: Target; onClose: () => void }) {
  const { skillData, updateSkillCount, deleteSkill } = useSkillTrackerContext();
  const { skill, pet } = target;
  const record = pet === undefined ? skillData.skills[skill] : skillData.pets[pet]?.[skill];
  const [draft, setDraft] = useState<string | null>(null);
  if (!record) return null;
  const tier = getTierForCount(record.count);
  const next = SKILL_TIERS[SKILL_TIERS.indexOf(tier) + 1];
  const typed = draft === null ? null : typedCount(draft, record.count);
  const improved = new Date(record.lastImproveAt);
  return (
    <PopoverMenu
      x={target.x}
      y={target.y}
      onClose={onClose}
      through="[data-skill-row]"
      className={cn(menuClass, 'w-[230px] max-w-none font-mono')}
    >
      <div className="px-2 pb-1">
        <div className="text-[12px] font-semibold text-text-heading break-words">
          {pet !== undefined && `${charDisplayName(pet)}: `}
          {skill}
        </div>
        <div className={tier.level >= LEGENDARY ? 'text-amber' : 'text-text-label'}>
          {tier.name}
        </div>
        {next && (
          <>
            <div className="mt-1 h-1 rounded-full bg-white/[0.07]">
              <div
                className={cn(
                  'h-full rounded-full',
                  tier.level >= LEGENDARY ? 'bg-amber' : 'bg-green'
                )}
                style={{ width: `${getTierProgress(record.count)}%` }}
              />
            </div>
            <div className="mt-1 text-text-dim">
              {(next.min - record.count).toLocaleString()} more to {rankWord(next.name)}
            </div>
          </>
        )}
        {!isNaN(improved.getTime()) && (
          <div className="text-text-dim">
            Last improved{' '}
            {improved.toLocaleDateString([], {
              month: 'short',
              day: 'numeric',
              ...(improved.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
            })}
          </div>
        )}
      </div>
      <div className={menuLineClass} />
      <form
        className="flex items-center gap-1.5 px-2 py-1 text-text-label"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed !== null) updateSkillCount(skill, typed, pet);
          if (typed !== null || draft === null) onClose();
        }}
      >
        Improves
        <MudInput
          size="sm"
          inputMode="numeric"
          value={draft ?? record.count.toLocaleString()}
          title="A number, or +3 or -1 to change it by that"
          onChange={(e) => setDraft(e.target.value)}
          className="flex-1 min-w-0 text-right"
        />
        <MudButton
          type="submit"
          size="sm"
          accent="green"
          disabled={typed === null || typed === record.count}
        >
          {/* ("+3": to what) */}
          Set{typed !== null && /^[+-]/.test(draft!.trim()) && ` ${typed.toLocaleString()}`}
        </MudButton>
      </form>
      <MenuDeleteItem
        label="Delete this skill"
        onDelete={() => {
          deleteSkill(skill, pet);
          onClose();
        }}
      />
    </PopoverMenu>
  );
}
