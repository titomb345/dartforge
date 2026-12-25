/** The editor of one alias, trigger or timer. It takes the place of the list. */

import { useEffect, useRef, useState } from 'react';
import { useAliasContext } from '../contexts/AliasContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { useAutomationApp } from '../hooks/useAutomationTools';
import { isChanged, whyNot, type Draft } from '../lib/automationDraft';
import type { AutoItem, AutoKind, ItemScope } from '../lib/automationItems';
import { flatBody, looksRegex, regexError, rivals, withDraft } from '../lib/automationList';
import { cn } from '../lib/cn';
import { CHIMES, soundTitle } from '../lib/sounds';
import { sayTime } from '../lib/commandUtils';
import { charDisplayName } from '../lib/panelUtils';
import {
  readHighlight,
  TEXT_COLORS,
  textCode,
  textHex,
  writeHighlight,
} from '../lib/triggerColors';
import type { Alias, AliasMatchMode } from '../types/alias';
import type { Timer } from '../types/timer';
import type { Trigger, TriggerMatchMode } from '../types/trigger';
import {
  chipClass,
  Field,
  fieldClass,
  Fold,
  GrowingText,
  headIconClass,
  Note,
  Pick,
  selectClass,
  TONE,
} from './AutomationParts';
import { DoThis, EditorFoot, LinkButton } from './AutomationBody';
import { TryIt } from './AutomationTry';
import { PlayIcon, XIcon } from './icons';
import { MudInput, MudNumberInput } from './shared';

/** The longest a timer can wait: what a browser's clock holds */
const MAX_MINUTES = 35_000;
const NEW_GROUP = '\0new';

const ALIAS_MODES: [AliasMatchMode, string][] = [
  ['prefix', 'and more after it'],
  ['exact', 'and nothing after it'],
  ['regex', 'matches (regex)'],
];
const TRIGGER_MODES: [TriggerMatchMode, string][] = [
  ['substring', 'contains'],
  ['exact', 'is exactly'],
  ['regex', 'matches (regex)'],
];

type Set = (
  change: Partial<Omit<Alias & Trigger & Timer, 'matchMode'>> & {
    matchMode?: AliasMatchMode | TriggerMatchMode;
  }
) => void;

interface EditorProps {
  kind: AutoKind;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  groups: string[];
  /** Which of the folded parts are open (kept from one to the next) */
  open: { line: boolean; name: boolean };
  onOpen: (open: { line: boolean; name: boolean }) => void;
  onSave: () => void;
  onDelete: () => void;
  onCopy: () => void;
  /** Leave without saving; asks first when something changed */
  onBack: () => void;
  /** The question under it: changes, and something else to do */
  asking: boolean;
  onThrowAway: () => void;
  onKeep: () => void;
}

export function AutomationEditor(props: EditorProps) {
  const { kind, draft, onDraft, open, onOpen, onSave, onDelete, onBack } = props;
  const { item, scope } = draft;
  const { activeCharacter } = useSkillTrackerContext();
  const set: Set = (change) => onDraft({ ...draft, item: { ...item, ...change } as AutoItem });
  const why = whyNot(kind, draft, activeCharacter);
  const changed = isChanged(draft);
  const canSave = !why && (changed || draft.isNew);
  const [tried, setTried] = useState(false);

  const save = () => {
    if (canSave) onSave();
    else if (why) setTried(true);
    else onBack();
  };
  const bodyRef = useRef<HTMLDivElement>(null);
  // The first field, where a new one starts
  useEffect(() => {
    const first = bodyRef.current?.querySelector<HTMLElement>('[data-first]');
    first?.focus();
    if (first instanceof HTMLTextAreaElement || first instanceof HTMLInputElement)
      first.setSelectionRange(first.value.length, first.value.length);
  }, []);

  const name = item.name?.trim();
  const who =
    scope === 'character'
      ? charDisplayName(draft.owner ?? activeCharacter ?? '')
      : 'all characters';
  const filed = [
    kind === 'timer' ? null : name || 'no name',
    props.groups.find((g) => g.toLowerCase() === item.group.trim().toLowerCase()) ??
      (item.group.trim() || 'General'),
    who,
    item.temporary && 'until you close DartForge',
  ];

  return (
    <div
      className="flex-1 min-h-0 flex flex-col"
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.defaultPrevented) return;
        const at = e.target as HTMLElement;
        // Ctrl+Enter anywhere; Enter alone in a field of one line
        if (e.ctrlKey || e.metaKey || (at.tagName === 'INPUT' && !at.dataset.noSave)) {
          e.preventDefault();
          save();
        }
      }}
    >
      <div
        ref={bodyRef}
        className="flex-1 min-h-0 overflow-y-auto px-3 py-3 flex flex-col gap-[9px]"
      >
        {kind === 'alias' && <AliasWhen alias={item as Alias} scope={scope} set={set} />}
        {kind === 'trigger' && <TriggerWhen trigger={item as Trigger} set={set} />}
        {kind === 'timer' && <TimerWhen timer={item as Timer} set={set} />}
        <DoThis
          kind={kind}
          item={item}
          set={set}
          title={name || (item as Alias).pattern}
          onSave={save}
        >
          <TryIt
            kind={kind}
            item={item}
            scope={scope}
            line={draft.line}
            onLine={(line) => onDraft({ ...draft, line })}
          />
        </DoThis>
        <Field label="Try it" top>
          <TryIt
            kind={kind}
            item={item}
            scope={scope}
            line={draft.line}
            onLine={(line) => onDraft({ ...draft, line })}
          />
        </Field>
        {kind === 'timer' && (
          <Field label="Countdown">
            <Pick
              label="Countdown"
              value={(item as Timer).showInStatusBar === false ? 'no' : 'yes'}
              onChange={(v) => set({ showInStatusBar: v === 'no' ? false : undefined })}
              options={[
                { value: 'yes', label: 'Above the command line' },
                { value: 'no', label: 'Only in this list' },
              ]}
            />
          </Field>
        )}
        {kind === 'trigger' && (
          <Fold
            label="The line"
            says={lineSays(item as Trigger)}
            open={open.line}
            onToggle={() => onOpen({ ...open, line: !open.line })}
          >
            <TheLine trigger={item as Trigger} set={set} />
          </Fold>
        )}
        <Fold
          label={kind === 'timer' ? 'Group' : 'Name, group'}
          says={filed.filter(Boolean).join(', ')}
          open={open.name}
          onToggle={() => onOpen({ ...open, name: !open.name })}
        >
          <NameAndGroup {...props} set={set} />
        </Fold>
      </div>

      <EditorFoot
        what={kind}
        isNew={draft.isNew}
        why={why}
        loud={tried}
        changed={changed}
        canSave={canSave}
        asking={props.asking}
        onSave={onSave}
        onDelete={onDelete}
        onCopy={props.onCopy}
        onBack={onBack}
        onThrowAway={props.onThrowAway}
        onKeep={props.onKeep}
      />
    </div>
  );
}

function AliasWhen({ alias, scope, set }: { alias: Alias; scope: ItemScope; set: Set }) {
  const store = useAliasContext();
  const { commandSeparator } = useAppSettingsContext();
  const { activeCharacter } = useSkillTrackerContext();
  const { pattern, matchMode } = alias;
  const bad = matchMode === 'regex' && pattern ? regexError(pattern) : null;

  // Another one for the same words: a character's own goes first, then the oldest
  const [rival] = pattern.trim() ? rivals(alias, store.merged) : [];
  const rivalOwn = rival && rival.id in store.character;
  const order = rival ? withDraft(alias, scope, store) : [];
  const goesFirst = order.indexOf(rival) < order.indexOf(alias);

  return (
    <>
      <Field label="When I type">
        <div className="flex gap-2">
          <MudInput
            data-first
            value={pattern}
            onChange={(e) => set({ pattern: e.target.value })}
            aria-label="When I type"
            placeholder="gt"
            className={cn(fieldClass, 'h-6 min-w-0', matchMode === 'regex' ? 'flex-1' : 'w-[96px]')}
          />
          <select
            value={matchMode}
            onChange={(e) => set({ matchMode: e.target.value as AliasMatchMode })}
            aria-label="And after it"
            className={cn(selectClass, matchMode === 'regex' ? 'w-[130px]' : 'flex-1')}
          >
            {ALIAS_MODES.map(([mode, label]) => (
              <option key={mode} value={mode}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </Field>
      {bad !== null && <Note tone="bad">This regex is not valid: {bad}</Note>}
      {matchMode !== 'regex' && pattern.includes(commandSeparator) && (
        <Note tone="warn">
          It can never run: {commandSeparator} cuts what you type into two commands
        </Note>
      )}
      {matchMode !== 'regex' && looksRegex(pattern) && (
        <LooksRegex onPick={() => set({ matchMode: 'regex' })} />
      )}
      {matchMode === 'prefix' && (
        <Note>
          <Code>$*</Code> is all you type after it, <Code>$1</Code> the first word
        </Note>
      )}
      {matchMode === 'regex' && bad === null && (
        <Note>
          <Code>$1</Code> is what the first ( ) finds, <Code>$2</Code> the second. Put{' '}
          <Code>^</Code> in front to look only at the start
        </Note>
      )}
      {rival && (
        <Note tone="warn">
          {rivalOwn ? charDisplayName(activeCharacter ?? '') : 'There'} {rivalOwn ? 'has' : 'is'}{' '}
          another “{rival.pattern}”
          {goesFirst
            ? ', which goes first, so this one does not run: '
            : ', which does not run while this one is on: '}
          {rival.bodyMode === 'script'
            ? 'a script'
            : flatBody(rival.body, commandSeparator).slice(0, 80)}
        </Note>
      )}
    </>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <span className={cn('font-mono text-[11.5px]', TONE.mid)}>{children}</span>
);

const LooksRegex = ({ onPick }: { onPick: () => void }) => (
  <Note tone="warn">
    This looks like a regex. <LinkButton onClick={onPick}>Use it as one</LinkButton>
  </Note>
);

function TriggerWhen({ trigger, set }: { trigger: Trigger; set: Set }) {
  const { pattern, matchMode, multiLine, endPattern = '' } = trigger;
  const bad = matchMode === 'regex' && pattern ? regexError(pattern) : null;
  const badEnd = multiLine && endPattern ? regexError(endPattern) : null;
  return (
    <>
      <Field label="When a line">
        <select
          value={matchMode}
          onChange={(e) => set({ matchMode: e.target.value as TriggerMatchMode })}
          aria-label="How the line is matched"
          className={cn(selectClass, 'w-[170px]')}
        >
          {TRIGGER_MODES.map(([mode, label]) => (
            <option key={mode} value={mode}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="">
        <GrowingText
          data-first
          value={pattern}
          max={6}
          onChange={(e) => set({ pattern: e.target.value.replace(/\n/g, ' ') })}
          onKeyDown={(e) => {
            // One line of the game: Enter has no other use here
            if (e.key === 'Enter' && !e.ctrlKey) e.preventDefault();
          }}
          aria-label="The line"
          placeholder={matchMode === 'regex' ? "(\\w+) tells you, '(.+)'" : 'You are hungry'}
        />
      </Field>
      {bad !== null && <Note tone="bad">This regex is not valid: {bad}</Note>}
      {matchMode !== 'regex' && looksRegex(pattern) && (
        <LooksRegex onPick={() => set({ matchMode: 'regex' })} />
      )}
      {matchMode === 'exact' && <Note>All of the line, with the same capitals</Note>}
      {matchMode === 'regex' && bad === null && (
        <Note>
          <Code>$1</Code> is what the first ( ) finds, <Code>$2</Code> the second
        </Note>
      )}
      {multiLine ? (
        <>
          <Field label="Until a line">
            <div className="flex items-center gap-1">
              <MudInput
                value={endPattern}
                onChange={(e) => set({ endPattern: e.target.value })}
                aria-label="Until a line (regex)"
                placeholder="matches (regex), for example '$"
                className={cn(fieldClass, 'h-6 flex-1 min-w-0')}
              />
              <button
                type="button"
                onClick={() => set({ multiLine: undefined })}
                title="Back to one line"
                className={headIconClass}
              >
                <XIcon size={10} />
              </button>
            </div>
          </Field>
          {badEnd !== null && <Note tone="bad">This regex is not valid: {badEnd}</Note>}
          <Note>
            All lines from the first to the last are taken as one, 20 at most. Hiding hides every
            one of them
          </Note>
        </>
      ) : (
        <div className="pl-20 -mt-1">
          <LinkButton onClick={() => set({ multiLine: true })}>Several lines at once…</LinkButton>
        </div>
      )}
    </>
  );
}

function TimerWhen({ timer, set }: { timer: Timer; set: Set }) {
  const seconds = timer.intervalSeconds;
  const [unit, setUnit] = useState<60 | 1>(seconds >= 60 && seconds % 60 === 0 ? 60 : 1);
  return (
    <>
      <Field label="Name">
        <MudInput
          data-first
          value={timer.name}
          onChange={(e) => set({ name: e.target.value })}
          aria-label="Name"
          placeholder="Smoke pipe"
          className={cn(fieldClass, 'h-6 w-full')}
        />
      </Field>
      <Field label="Every">
        <div className="flex items-center gap-2">
          <MudNumberInput
            live
            value={seconds / unit}
            min={1}
            max={unit === 60 ? MAX_MINUTES : MAX_MINUTES * 60}
            onChange={(n) => set({ intervalSeconds: n * unit })}
            className={cn(fieldClass, 'h-6 w-[72px]')}
          />
          <Pick
            label="Seconds or minutes"
            value={unit === 60 ? 'min' : 's'}
            onChange={(v) => {
              const to = v === 'min' ? 60 : 1;
              if (to === unit) return;
              setUnit(to);
              // The number stays: 5 seconds become 5 minutes
              set({ intervalSeconds: Math.max(1, Math.round(seconds / unit)) * to });
            }}
            options={[
              { value: 's', label: 'seconds' },
              { value: 'min', label: 'minutes' },
            ]}
          />
        </div>
      </Field>
      <Note>Only while you are logged in. The clock starts when you log in</Note>
    </>
  );
}

function lineSays(trigger: Trigger): string {
  const { text, behind } = readHighlight(trigger.highlight);
  const known = TEXT_COLORS.find((c) => c.code === text)?.label.toLowerCase();
  const colored = text || behind ? (known && !behind ? `in ${known}` : 'in your colors') : null;
  const shown = trigger.gag
    ? 'hidden'
    : [trigger.replacement ? 'shown as other text' : colored ? 'shown' : 'shown as it is', colored]
        .filter(Boolean)
        .join(' ');
  const sound = trigger.soundName ?? (trigger.soundAlert ? 'chime1' : null);
  return [
    shown,
    sound ? `♪ ${soundTitle(sound)}` : 'no sound',
    trigger.cooldownMs > 0 ? `waits ${sayTime(trigger.cooldownMs)}` : 'no wait',
  ].join(', ');
}

function TheLine({ trigger, set }: { trigger: Trigger; set: Set }) {
  const { customSounds, customChime1, customChime2 } = useAppSettingsContext();
  const { playSound } = useAutomationApp();
  const sounds = [...new Set([...Object.keys(CHIMES), ...customSounds.map((s) => s.name)])];
  const sound = trigger.soundName ?? (trigger.soundAlert ? 'chime1' : '');
  const color = readHighlight(trigger.highlight);
  const [other, setOther] = useState(!!trigger.replacement);
  const known = TEXT_COLORS.some((c) => c.code === color.text);
  const own = color.text && !known ? textHex(color.text) : null;
  const paint = (change: Partial<typeof color>) =>
    set({ highlight: writeHighlight({ ...color, ...change }) });
  const swatch = (on: boolean) =>
    cn(
      'w-4 h-4 rounded-[3px] cursor-pointer',
      on && 'outline-2 outline-offset-1 outline-[#e8e2d8]'
    );

  return (
    <>
      <Field label="Show it">
        <Pick
          label="Show it"
          value={trigger.gag ? 'hide' : other ? 'other' : 'as'}
          onChange={(v) => {
            setOther(v === 'other');
            // (The other text is kept while the line is hidden, not once it shows as it is)
            set({ gag: v === 'hide', ...(v === 'as' ? { replacement: null } : {}) });
          }}
          options={[
            { value: 'as', label: 'As it is' },
            { value: 'hide', label: 'Hide it' },
            { value: 'other', label: 'Other text' },
          ]}
        />
      </Field>
      {other && !trigger.gag && (
        <Field label="" top>
          <GrowingText
            autoFocus={!trigger.replacement}
            value={trigger.replacement ?? ''}
            max={4}
            onChange={(e) => set({ replacement: e.target.value.replace(/\n/g, ' ') })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.ctrlKey) e.preventDefault();
            }}
            aria-label="The text shown instead"
            placeholder="*** $1 has arrived ***"
          />
          <div className={cn('text-[12px] mt-1', TONE.dim)}>
            <Code>$line</Code> is the line as it was, <Code>$0</Code> the part that matched,{' '}
            <Code>$1</Code> what the first ( ) of a regex found
          </div>
        </Field>
      )}
      {!trigger.gag && (
        <Field label="Color">
          <span className="flex items-center gap-[7px]">
            <button
              type="button"
              title="No color"
              aria-label="No color"
              onClick={() => paint({ text: null, behind: null })}
              className={cn(
                swatch(!trigger.highlight),
                'border border-[#4a443e] bg-[linear-gradient(135deg,transparent_46%,#8f887e_46%,#8f887e_54%,transparent_54%)]'
              )}
            />
            {TEXT_COLORS.map((c) => (
              <button
                key={c.code}
                type="button"
                title={c.label}
                aria-label={c.label}
                onClick={() => paint({ text: c.code })}
                className={swatch(color.text === c.code)}
                style={{ background: c.hex }}
              />
            ))}
            <OwnColor
              label="Text…"
              title="Any other color for the text"
              value={own}
              start={textHex(color.text) ?? '#ffffff'}
              onChange={(hex) => paint({ text: textCode(hex) })}
              onClear={() => paint({ text: null })}
            />
            <OwnColor
              label="Behind…"
              title="A color behind the text"
              value={color.behind}
              start="#3a2a00"
              onChange={(behind) => paint({ behind })}
              onClear={() => paint({ behind: null })}
            />
          </span>
        </Field>
      )}
      <Field label="Sound">
        <span className="flex items-center gap-1.5">
          <select
            value={sound}
            aria-label="Sound"
            onChange={(e) => {
              const name = e.target.value || null;
              set({ soundName: name, soundAlert: undefined });
              if (name) playSound(name);
            }}
            className={cn(selectClass, 'w-[150px]')}
          >
            <option value="">None</option>
            {sound && !sounds.includes(sound) && <option value={sound}>{sound} (gone)</option>}
            {sounds.map((s) => (
              <option key={s} value={s}>
                {soundTitle(s, { chime1: customChime1, chime2: customChime2 })}
              </option>
            ))}
          </select>
          {sound && (
            <button
              type="button"
              onClick={() => playSound(sound)}
              title="Play it"
              className={headIconClass}
            >
              <PlayIcon size={11} />
            </button>
          )}
        </span>
      </Field>
      <Field label="Then wait">
        <span className={cn('flex items-center gap-2 text-[12px]', TONE.dim)}>
          <MudNumberInput
            live
            value={trigger.cooldownMs / 1000}
            parse={parseFloat}
            min={0}
            max={86_400}
            step={0.5}
            onChange={(s) => set({ cooldownMs: Math.round(s * 1000) })}
            className={cn(fieldClass, 'h-6 w-[60px]')}
          />
          seconds before it can go off again
        </span>
      </Field>
    </>
  );
}

/** A chip that opens the color dialog, and shows the color once there is one */
function OwnColor({
  label,
  title,
  value,
  start,
  onChange,
  onClear,
}: {
  label: string;
  title: string;
  value: string | null;
  start: string;
  onChange: (hex: string) => void;
  onClear: () => void;
}) {
  return (
    <span className="flex items-center">
      <label title={title} className={cn(chipClass, 'relative gap-1.5 px-1.5!')}>
        {value && <i className="w-2.5 h-2.5 rounded-[2px]" style={{ background: value }} />}
        {label}
        <input
          type="color"
          value={value ?? start}
          onChange={(e) => onChange(e.target.value)}
          style={{ colorScheme: 'dark' }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </label>
      {value && (
        <button
          type="button"
          onClick={onClear}
          title="Without it"
          className="px-1 text-[#8f887e] hover:text-white cursor-pointer"
        >
          <XIcon size={8} />
        </button>
      )}
    </span>
  );
}

function NameAndGroup({ kind, draft, onDraft, groups, set }: EditorProps & { set: Set }) {
  const { item, scope } = draft;
  const { activeCharacter } = useSkillTrackerContext();
  const group = item.group.trim() || 'General';
  const known = groups.find((g) => g.toLowerCase() === group.toLowerCase());
  const [typing, setTyping] = useState(!known && group !== 'General');
  const list = [...new Set([...groups, known ?? group])];
  const own = charDisplayName(activeCharacter ?? '') || 'One character';
  return (
    <>
      {kind !== 'timer' && (
        <Field label="Name">
          <MudInput
            value={item.name ?? ''}
            onChange={(e) => set({ name: e.target.value || undefined })}
            aria-label="Name"
            placeholder="Can stay empty. Scripts go by it"
            className={cn(fieldClass, 'h-6 w-full')}
          />
        </Field>
      )}
      <Field label="Group">
        {typing ? (
          <div className="flex items-center gap-1">
            <MudInput
              autoFocus
              value={item.group}
              onChange={(e) => set({ group: e.target.value })}
              aria-label="New group"
              placeholder="Name of the new group"
              className={cn(fieldClass, 'h-6 flex-1 min-w-0')}
            />
            <button
              type="button"
              onClick={() => {
                setTyping(false);
                set({ group: known ?? 'General' });
              }}
              title="Back to the list of groups"
              className={headIconClass}
            >
              <XIcon size={10} />
            </button>
          </div>
        ) : (
          <select
            value={known ?? group}
            aria-label="Group"
            onChange={(e) => {
              if (e.target.value === NEW_GROUP) {
                setTyping(true);
                set({ group: '' });
              } else set({ group: e.target.value });
            }}
            className={cn(selectClass, 'w-full')}
          >
            {list.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
            <option value={NEW_GROUP}>New group…</option>
          </select>
        )}
      </Field>
      <Field label="Works for">
        <Pick
          label="Works for"
          value={scope}
          onChange={(to) => onDraft({ ...draft, scope: to })}
          options={[
            { value: 'global', label: 'All characters' },
            {
              value: 'character',
              label: own,
              disabled: !activeCharacter,
              title: activeCharacter ? undefined : 'Log in to a character first',
            },
          ]}
        />
      </Field>
      <Field label="Keep">
        <Pick
          label="Keep"
          value={item.temporary ? 'now' : 'always'}
          onChange={(v) => set({ temporary: v === 'now' || undefined })}
          options={[
            { value: 'always', label: 'Always' },
            { value: 'now', label: 'Until I close DartForge' },
          ]}
        />
      </Field>
    </>
  );
}
