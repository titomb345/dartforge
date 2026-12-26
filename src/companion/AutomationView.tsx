/**
 * Triggers and aliases on the phone: on and off, and the basics of each. What
 * is written as a script stays with the computer (itemFromPhone).
 */

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ToggleSwitch } from '../components/shared';
import { ChevronLeftIcon, PlayIcon, PlusIcon, SearchIcon, XIcon } from '../components/icons';
import {
  groupsOf,
  groupState,
  itemTitle,
  looksRegex,
  matchesSearch,
  regexError,
  whatItDoes,
} from '../lib/automationList';
import type { AutoItem, ItemScope } from '../lib/automationItems';
import type { PhoneItem, PhoneKind } from '../lib/companion';
import { cn } from '../lib/cn';
import { charDisplayName } from '../lib/panelUtils';
import { soundTitle } from '../lib/sounds';
import { link, useTold } from './link';
import { Choice, IconTap, SearchField, TextButton } from './parts';
import { sounds } from './sounds';

const WORDS = {
  trigger: { many: 'Triggers', one: 'trigger' },
  alias: { many: 'Aliases', one: 'alias' },
} as const;
const MATCHES: Record<PhoneKind, [mode: string, words: string][]> = {
  trigger: [
    ['substring', 'has these words'],
    ['exact', 'is exactly this'],
    ['regex', 'matches this regex'],
  ],
  alias: [
    ['prefix', 'and more after it'],
    ['exact', 'and nothing after it'],
    ['regex', 'as a regex'],
  ],
};
const FIELD =
  'w-full bg-[#111] border border-[#2a2a2a] focus:border-[#4a4a4a] rounded-lg px-3 outline-none text-text-primary placeholder:text-[#666]';

/** As the computer's lists read it */
const asItem = (item: PhoneItem): PhoneItem & AutoItem =>
  ({
    ...item,
    bodyMode: item.script ? 'script' : 'commands',
    body: item.script ? 'script' : item.body,
  }) as unknown as PhoneItem & AutoItem;

/** What was being changed when the lists were closed: it is still there when
 *  they are opened again */
let kept: { opened: PhoneItem; item: PhoneItem; key: string } | null = null;

const EMPTY: Omit<PhoneItem, 'kind'> = {
  id: '',
  scope: 'global',
  name: '',
  pattern: '',
  matchMode: '',
  body: '',
  script: false,
  enabled: true,
  group: 'General',
  soundName: null,
  gag: false,
  multiLine: false,
};

/** The phone's own Back does what the page's arrow does while this is open:
 *  it would leave the page, and what was half typed with it */
function usePhoneBack(back: () => void) {
  const now = useRef(back);
  now.current = back;
  useEffect(() => {
    const step = () => history.pushState({ dfBack: true }, '');
    const onPop = () => {
      step();
      now.current();
    };
    step();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (history.state?.dfBack) history.back();
    };
  }, []);
}

export function AutomationView({
  kind,
  onKind,
  onClose,
}: {
  kind: PhoneKind;
  onKind: (kind: PhoneKind) => void;
  onClose: () => void;
}) {
  const { automation } = useTold();
  useEffect(() => {
    link.show('automation', true);
    return () => link.show('automation', false);
  }, []);
  const [search, setSearch] = useState<string | null>(null);
  const [editing, setEditing] = useState<PhoneItem | null>(() => kept?.opened ?? null);

  const items = useMemo(
    () => (automation?.items ?? []).filter((item) => item.kind === kind).map(asItem),
    [automation, kind]
  );
  const leave = useRef<(() => void) | null>(null);
  usePhoneBack(() => (editing && leave.current ? leave.current() : onClose()));
  // A new one goes to the end of its group: shown once it is there
  const [made, setMade] = useState<string | null>(null);
  const rows = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = made && rows.current?.querySelector(`[data-item="${CSS.escape(made)}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'center' });
    setMade(null);
  }, [made, items]);
  const separator = automation?.separator ?? ';';
  const groups = useMemo(
    () => groupsOf(kind, search ? items.filter((item) => matchesSearch(item, search)) : items),
    [kind, items, search]
  );

  const list = (
    <div data-stay className={cn('h-full flex flex-col', editing && 'invisible')}>
      <div className="shrink-0 flex items-center px-1 border-b border-border-subtle">
        {search !== null ? (
          <SearchField
            text={search}
            onText={setSearch}
            onClose={() => setSearch(null)}
            placeholder="A name, a word, a command"
          />
        ) : (
          <>
            {(['trigger', 'alias'] as const).map((k) => (
              <Choice key={k} on={k === kind} onClick={() => onKind(k)}>
                {WORDS[k].many}
              </Choice>
            ))}
            <span className="flex-1" />
            <IconTap label="Search" onClick={() => setSearch('')}>
              <SearchIcon size={16} />
            </IconTap>
            <IconTap
              label={`New ${WORDS[kind].one}`}
              onClick={() => setEditing({ ...EMPTY, kind, matchMode: MATCHES[kind][0][0] })}
            >
              <PlusIcon size={17} />
            </IconTap>
            <IconTap label="Close" onClick={onClose}>
              <XIcon size={16} />
            </IconTap>
          </>
        )}
      </div>
      <div ref={rows} className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-3">
        {!automation && (
          <p className="p-4 text-[12px] text-text-dim text-center">Waiting for the computer…</p>
        )}
        {automation && groups.length === 0 && (
          <p className="p-4 text-[12px] text-text-dim text-center">
            {search ? 'Nothing found' : `No ${WORDS[kind].many.toLowerCase()} yet`}
          </p>
        )}
        {groups.map((group) => (
          <section key={group.key}>
            <h3 className="flex justify-between px-3 pt-3 pb-1 text-[11px] text-text-dim">
              <span>{group.label}</span>
              <span>{groupState(group.items, false)}</span>
            </h3>
            {group.items.map((item) => (
              <div key={item.id} data-item={item.id} className="flex items-stretch">
                <button
                  onClick={() => setEditing(item)}
                  className="flex-1 min-w-0 text-left pl-3 py-1.5 active:bg-white/5"
                >
                  <span
                    className={cn('block truncate text-[13px]', !item.enabled && 'text-text-dim')}
                  >
                    {itemTitle(kind, item)}
                  </span>
                  <span className="block truncate text-[11px] text-text-dim">
                    {whatItDoes(kind, item, separator)}
                  </span>
                </button>
                <OnOff
                  on={item.enabled}
                  label={itemTitle(kind, item)}
                  onChange={(on) => link.ask({ do: 'switch', kind, id: item.id, on })}
                />
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
  // (The list stays where it was scrolled to, behind the editor)
  return (
    <div className="h-full relative">
      {list}
      {editing && (
        <div className="absolute inset-0 bg-bg-primary">
          <Editor
            key={editing.id}
            item={editing}
            character={automation?.character ?? null}
            leave={leave}
            onDone={(id) => {
              kept = null;
              if (id && !editing.id) setMade(id);
              setEditing(null);
            }}
          />
        </div>
      )}
    </div>
  );
}

/** A switch, with room around it for a thumb */
function OnOff({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <span onClick={() => onChange(!on)} className="shrink-0 w-14 grid place-items-center">
      <ToggleSwitch checked={on} onChange={onChange} accent="#46a865" title={label} />
    </span>
  );
}

function Editor({
  item: opened,
  character,
  leave,
  onDone,
}: {
  item: PhoneItem;
  character: string | null;
  /** Where the way out goes, for the phone's Back */
  leave: RefObject<(() => void) | null>;
  /** `id`: of what was saved */
  onDone: (id?: string) => void;
}) {
  const { kind } = opened;
  const isNew = opened.id === '';
  const [item, setItem] = useState(() => kept?.item ?? opened);
  const [key] = useState(() => kept?.key ?? `${Date.now()} ${Math.random()}`);
  const [why, setWhy] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (change: Partial<PhoneItem>) => {
    setItem((i) => ({ ...i, ...change }));
    setWhy(null);
  };
  const changed = JSON.stringify(item) !== JSON.stringify(opened);
  useEffect(() => {
    kept = changed ? { opened, item, key } : null;
  });
  const [leaving, setLeaving] = useState(false);
  const { pattern, matchMode, script } = item;
  const bad = matchMode === 'regex' && pattern ? regexError(pattern) : null;

  const goBack = () => (changed ? setLeaving(true) : onDone());
  useEffect(() => {
    leave.current = goBack;
    return () => void (leave.current = null);
  });

  const save = async () => {
    setSaving(true);
    const answer = await link.save({
      kind,
      id: isNew ? null : item.id,
      ...(isNew && { key }),
      scope: item.scope,
      fields: {
        name: item.name,
        pattern,
        matchMode,
        ...(!script && { body: item.body }),
        ...(kind === 'trigger' && { soundName: item.soundName, gag: item.gag }),
      },
    });
    setSaving(false);
    if (answer && !answer.why) onDone(answer.id ?? undefined);
    else setWhy(answer?.why ?? 'The computer did not answer. Try again.');
  };

  return (
    <div data-stay className="h-full flex flex-col">
      <div className="shrink-0 flex items-center border-b border-border-subtle">
        <IconTap label="Back" onClick={goBack}>
          <ChevronLeftIcon size={16} />
        </IconTap>
        <span className="flex-1 text-[13px] font-semibold">
          {isNew ? 'New ' : 'Edit '}
          {WORDS[kind].one}
        </span>
        {changed && (
          <span className="mr-1">
            <TextButton tone="good" disabled={saving} onClick={() => void save()}>
              Save
            </TextButton>
          </span>
        )}
      </div>
      {leaving && changed && (
        <div className="shrink-0 pl-3 pr-1 py-1 flex items-center gap-1.5 text-[12.5px] bg-red/10">
          <span className="flex-1">Leave without saving?</span>
          <TextButton onClick={() => setLeaving(false)}>Stay</TextButton>
          <TextButton tone="bad" onClick={() => onDone()}>
            Leave
          </TextButton>
        </div>
      )}
      {why && <p className="shrink-0 px-3 py-2 text-[12.5px] text-[#f08a80] bg-red/10">{why}</p>}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 flex flex-col gap-4">
        <Labeled label={kind === 'alias' ? 'When you type' : 'When a line comes that'}>
          <select
            value={matchMode}
            onChange={(e) => set({ matchMode: e.target.value })}
            className={cn(FIELD, 'h-11', kind === 'alias' ? 'order-2 mt-2' : 'mb-2')}
          >
            {MATCHES[kind].map(([mode, words]) => (
              <option key={mode} value={mode}>
                {words}
              </option>
            ))}
          </select>
          <textarea
            rows={kind === 'alias' ? 1 : 2}
            value={pattern}
            onChange={(e) => set({ pattern: e.target.value.replace(/\n/g, '') })}
            placeholder={kind === 'alias' ? 'cc' : 'You are hungry'}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className={cn(FIELD, 'py-2.5 resize-none')}
          />
          {bad && <Hint bad>{bad}</Hint>}
          {matchMode !== 'regex' && looksRegex(pattern) && <Hint>This looks like a regex.</Hint>}
          {item.multiLine && <Hint>Goes on over several lines, as set on the computer.</Hint>}
        </Labeled>

        <Labeled label={kind === 'alias' ? 'Send this' : 'Do this'}>
          {script ? (
            <Hint>It runs a script. Change that on the computer.</Hint>
          ) : (
            <textarea
              rows={4}
              value={item.body}
              onChange={(e) => set({ body: e.target.value })}
              placeholder={kind === 'alias' ? 'close circle' : 'One command on each line'}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className={cn(FIELD, 'py-2.5 resize-y')}
            />
          )}
        </Labeled>

        {kind === 'trigger' && (
          <>
            <Labeled label="Play a sound">
              <div className="flex">
                <select
                  value={item.soundName ?? ''}
                  onChange={(e) => set({ soundName: e.target.value || null })}
                  className={cn(FIELD, 'h-11')}
                >
                  <option value="">None</option>
                  {[...new Set([...sounds.all(), ...(item.soundName ? [item.soundName] : [])])].map(
                    (name) => (
                      <option key={name} value={name}>
                        {soundTitle(name)}
                      </option>
                    )
                  )}
                </select>
                {item.soundName && (
                  <IconTap label="Hear it" onClick={() => sounds.play(item.soundName!)}>
                    <PlayIcon size={14} />
                  </IconTap>
                )}
              </div>
            </Labeled>
            <div className="flex items-center text-[13px]">
              <span className="flex-1">Hide the line from the game</span>
              <OnOff
                on={item.gag}
                label="Hide the line from the game"
                onChange={(gag) => set({ gag })}
              />
            </div>
          </>
        )}

        <Labeled label="Name (you can leave it out)">
          <input
            value={item.name}
            onChange={(e) => set({ name: e.target.value })}
            className={cn(FIELD, 'h-11')}
          />
        </Labeled>
        {isNew && character && (
          <Labeled label="For">
            <div className="flex">
              {(['global', 'character'] as ItemScope[]).map((scope) => (
                <Choice key={scope} on={item.scope === scope} onClick={() => set({ scope })}>
                  {scope === 'global' ? 'All characters' : charDisplayName(character)}
                </Choice>
              ))}
            </div>
          </Labeled>
        )}
        {!isNew && (
          <div className="flex justify-between items-center text-[11px] text-text-dim">
            <span>
              {item.group}
              {item.scope === 'character' && character
                ? `, only for ${charDisplayName(character)}`
                : ''}
            </span>
            <TextButton
              tone="bad"
              sure="Delete it?"
              onClick={() => {
                link.ask({ do: 'remove', kind, id: item.id });
                onDone();
              }}
            >
              Delete
            </TextButton>
          </div>
        )}
      </div>
    </div>
  );
}

const Labeled = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-col">
    <span className="pb-1.5 text-[12px] text-text-label">{label}</span>
    {children}
  </div>
);
const Hint = ({ bad, children }: { bad?: boolean; children: React.ReactNode }) => (
  <p className={cn('pt-1.5 text-[11.5px]', bad ? 'text-[#f08a80]' : 'text-text-dim')}>{children}</p>
);
