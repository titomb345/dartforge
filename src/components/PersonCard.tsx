import { useState } from 'react';
import { useChatContext } from '../contexts/ChatContext';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import { useSocialContext } from '../contexts/SocialContext';
import { useWhoTitleContext } from '../contexts/WhoTitleContext';
import { useNameColor } from '../hooks/useNameColor';
import { cn } from '../lib/cn';
import {
  castleOf,
  guildOf,
  HOUSES,
  postIn,
  typedName,
  type Belonging,
  type HouseKind,
} from '../lib/social';
import { GuildFlag } from './GuildFlag';
import { MenuDeleteItem, menuClass, menuItemClass, menuLineClass } from './MenuButton';
import { NameColorPicker } from './NameColorPicker';
import type { SoulState } from './PlayerState';
import { PopoverMenu } from './PopoverMenu';
import { MudButton, MudInput, ToggleSwitch } from './shared';

/** Who was clicked, and where on the page */
export interface CardTarget {
  /** Null: a who title nobody is known behind */
  name: string | null;
  /** The who title they are on as */
  title?: string;
  x: number;
  y: number;
}

const FROM: Record<Belonging['from'], string> = {
  you: 'set by you',
  who: 'from the who list',
  plaque: 'from the plaque',
  list: "from the guild's list",
};

/** What is known of a person, and all that can be done with them */
export function PersonCard({
  target,
  state,
  onClose,
}: {
  target: CardTarget;
  /** How they are at this moment, null when not on */
  state: SoulState | null;
  onClose: () => void;
}) {
  const { book, change, forget } = useSocialContext();
  const { resolveTitle, createMapping, updateMapping, deleteMapping } = useWhoTitleContext();
  const { showPerson } = useChatContext();
  const { layout, activePanel, togglePanel } = usePanelContext();
  const colorOf = useNameColor();
  const { title } = target;
  const mapping = title ? resolveTitle(title) : null;
  const name = title ? (mapping?.playerName ?? null) : target.name;
  const [naming, setNaming] = useState(false);
  const [undone, setUndone] = useState(0);

  const box = cn(menuClass, 'w-[232px] max-w-none max-h-[460px]');
  if (!name || naming) {
    return (
      <PopoverMenu
        x={target.x}
        y={target.y}
        onClose={onClose}
        through="[data-who-row], [data-member]"
        className={box}
      >
        <WhoIsThis
          title={title!}
          initial={mapping?.playerName ?? ''}
          sure={mapping?.confirmed ?? true}
          onSave={(playerName, confirmed) => {
            if (mapping) updateMapping(mapping.id, { playerName, confirmed });
            else createMapping(title!, playerName, confirmed);
            onClose();
          }}
          onForget={
            mapping
              ? () => {
                  deleteMapping(mapping.id);
                  onClose();
                }
              : undefined
          }
        />
      </PopoverMenu>
    );
  }

  const person = book.people[name.toLowerCase()];
  const line = state
    ? `on now${title ? ` as "${title}"` : ''}${state === 'vibrant' ? '' : `, ${state}`}`
    : person?.seen
      ? `last seen ${new Date(person.seen).toLocaleDateString([], { month: 'long', day: 'numeric' })}`
      : 'not seen yet';
  const houseRow = (kind: HouseKind) => {
    const at = (kind === 'castle' ? castleOf : guildOf)(book, name);
    const mine = person?.[kind] !== undefined;
    const field = kind === 'castle' ? 'title' : 'post';
    return (
      <div className="px-2 pt-1 pb-1.5">
        <div className="flex items-center justify-between text-text-dim text-[9.5px]">
          <span>
            {kind === 'castle' ? 'Castle' : 'Guild'}
            {at ? `: ${FROM[at.from]}` : mine ? ': none, set by you' : ''}
          </span>
          {mine && (
            <button
              onClick={() => change(name, { [kind]: undefined, [field]: undefined })}
              className="hover:text-text-primary cursor-pointer"
              title="Back to what the game shows"
            >
              Undo
            </button>
          )}
        </div>
        <div className="flex items-center gap-1 mt-0.5 mb-0.5 -mx-1">
          {HOUSES.filter((h) => h.kind === kind).map((h) => (
            <button
              key={h.tag}
              // (A title typed for the old one says nothing of this one)
              onClick={() =>
                change(name, { [kind]: at?.tag === h.tag ? null : h.tag, [field]: undefined })
              }
              aria-pressed={at?.tag === h.tag}
              title={at?.tag === h.tag ? `Not in ${h.name}` : `In ${h.name}`}
              className={cn(
                'px-1 py-0.5 rounded cursor-pointer transition-opacity',
                at?.tag === h.tag ? 'bg-text-primary/15' : 'opacity-65 hover:opacity-100'
              )}
            >
              <GuildFlag tag={h.tag} size={10} />
            </button>
          ))}
        </div>
        {at && (
          <TextRow
            // Another one after a click on a flag or Undo, so it shows what holds now
            key={`${at.tag}-${undone}`}
            label={kind === 'castle' ? 'Title' : 'Office'}
            value={postIn(book, at.tag, name)}
            onSave={(text) => change(name, { [field]: text })}
            onUndo={
              person?.[field] !== undefined
                ? () => {
                    change(name, { [field]: undefined });
                    setUndone((n) => n + 1);
                  }
                : undefined
            }
          />
        )}
      </div>
    );
  };

  return (
    <PopoverMenu
      x={target.x}
      y={target.y}
      onClose={onClose}
      through="[data-who-row], [data-member]"
      className={box}
    >
      <div className="px-2 pb-1.5">
        <div>
          <span className="font-bold text-text-primary" style={{ color: colorOf(name) }}>
            {name}
            {mapping && !mapping.confirmed && '?'}
          </span>
          {person?.race && <span className="text-text-dim"> the {person.race}</span>}
        </div>
        <div className="text-[9.5px] text-text-dim">{line}</div>
      </div>
      <div className={menuLineClass} />
      <button
        onClick={() => {
          onClose();
          showPerson(name);
          const pinned = layout.left.includes('chat') || layout.right.includes('chat');
          if (!pinned && activePanel !== 'chat') togglePanel('chat');
        }}
        className={menuItemClass}
      >
        Our chat
      </button>
      {title && mapping && !mapping.confirmed && (
        <button
          onClick={() => updateMapping(mapping.id, { confirmed: true })}
          className={menuItemClass}
        >
          Yes, this is {name}
        </button>
      )}
      {title && (
        <button onClick={() => setNaming(true)} className={menuItemClass}>
          This title is someone else
        </button>
      )}
      <div className={menuLineClass} />
      {/* (Above what grows and shrinks with a click on a flag) */}
      <div className="px-2 pt-0.5">
        <TextRow
          key={`note-${name}`}
          label="Note"
          value={person?.note ?? ''}
          onSave={(note) => change(name, { note: note || undefined })}
        />
      </div>
      <NameColorPicker name={name} current={colorOf(name)} />
      {houseRow('castle')}
      {houseRow('guild')}
      {person && !state && (
        <>
          <div className={menuLineClass} />
          <MenuDeleteItem
            label={`Forget ${name}`}
            onDelete={() => {
              forget(name);
              onClose();
            }}
          />
        </>
      )}
    </PopoverMenu>
  );
}

/** A line of text of the player's own, saved on leaving it */
function TextRow({
  label,
  value,
  onSave,
  onUndo,
}: {
  label: string;
  value: string;
  onSave: (text: string) => void;
  /** Given when the text is the player's over one that is worked out */
  onUndo?: () => void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <label className="flex items-center gap-2 py-0.5 text-text-dim">
      <span className="w-[40px] shrink-0">{label}</span>
      <MudInput
        accent="cyan"
        size="sm"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        // On each key too: a click outside closes the card before the field is left
        onInput={(e) => onSave(e.currentTarget.value.trim())}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        placeholder="none"
        aria-label={label}
        className="flex-1 min-w-0"
      />
      {onUndo && (
        <button
          onClick={(e) => {
            e.preventDefault();
            onUndo();
          }}
          className="text-[9.5px] hover:text-text-primary cursor-pointer"
          title="Back to what the game shows"
        >
          Undo
        </button>
      )}
    </label>
  );
}

function WhoIsThis({
  title,
  initial,
  sure: wasSure,
  onSave,
  onForget,
}: {
  title: string;
  initial: string;
  sure: boolean;
  onSave: (name: string, sure: boolean) => void;
  onForget?: () => void;
}) {
  const { book } = useSocialContext();
  const [name, setName] = useState(initial);
  const [sure, setSure] = useState(wasSure);
  const typed = name.trim();
  const known = Object.values(book.people).map((p) => p.name);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const who = typedName(typed);
        if (who) onSave(who, sure);
        else onForget?.();
      }}
      className="px-2 py-1 flex flex-col gap-1.5"
    >
      <div>
        <div className="font-semibold text-text-primary">Who is this?</div>
        <div className="text-[9.5px] text-text-dim">&quot;{title}&quot;</div>
      </div>
      <MudInput
        autoFocus
        accent="cyan"
        value={name}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setName(e.target.value)}
        list="social-names"
        placeholder="Name"
        aria-label="Name"
      />
      <datalist id="social-names">
        {typed.length > 0 && known.sort().map((n) => <option key={n} value={n} />)}
      </datalist>
      <label
        className="flex items-center justify-between text-text-label cursor-pointer"
        title="A guess is shown with a question mark"
      >
        I am sure
        <ToggleSwitch checked={sure} onChange={setSure} accent="#50fa7b" />
      </label>
      <div className="flex items-center justify-between">
        <MudButton type="submit" size="sm" disabled={!typed && !onForget}>
          Save
        </MudButton>
        {onForget && (
          <button
            type="button"
            onClick={onForget}
            className="text-[10px] text-text-dim hover:text-text-primary cursor-pointer"
          >
            Take the name away
          </button>
        )}
      </div>
    </form>
  );
}
