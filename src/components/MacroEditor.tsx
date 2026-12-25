/** The editor of one macro, and the field that takes its keys. It takes the place of the list. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAutomationTools } from '../hooks/useAutomationTools';
import { tryMacro } from '../lib/automationPreview';
import { cn } from '../lib/cn';
import { judgeKeys, macroTitle } from '../lib/macroKeys';
import {
  formatHotkey,
  hotkeyFromEvent,
  hotkeyParts,
  type HotkeyCombo,
  type Macro,
} from '../types/macro';
import { DoThis, EditorFoot } from './AutomationBody';
import { Field, fieldClass, Note, TONE } from './AutomationParts';
import { TrialResult } from './AutomationTry';
import { MudInput } from './shared';

/** What the macro editor holds until it is saved */
export interface MacroDraft {
  macro: Omit<Macro, 'hotkey'> & { hotkey: HotkeyCombo | null };
  isNew: boolean;
  /** As it was opened, to tell whether anything changed */
  opened: string;
}

/** All of it but on and off, which act at once */
const print = ({ enabled: _on, ...macro }: MacroDraft['macro']) => JSON.stringify(macro);
export const macroDraftOf = (macro: MacroDraft['macro'], isNew = false): MacroDraft => ({
  macro,
  isNew,
  opened: print(macro),
});
export const isMacroChanged = ({ macro, opened }: MacroDraft) => print(macro) !== opened;

/** Why it cannot be saved yet; null when it can */
export function whyNotMacro({ macro }: MacroDraft, macros: readonly Macro[]): string | null {
  if (!macro.hotkey) return 'Press its keys first';
  const { ok, note } = judgeKeys(macro.hotkey, macros, macro.id);
  if (!ok) return note;
  return macro.body.trim() ? null : 'Say what it does first';
}

/** Keys as they look on the keyboard */
export const Keys = ({ keys, off = false }: { keys: string[]; off?: boolean }) => (
  <span className="inline-flex items-center gap-1 shrink-0">
    {keys.map((key) => (
      <kbd
        key={key}
        className={cn(
          'h-[18px] min-w-[18px] px-1.5 inline-flex items-center justify-center rounded border border-b-2 bg-[#1d1b19] font-sans text-[11px] leading-none',
          off ? 'border-[#3a3530] text-[#8a847a]' : 'border-[#4a443e] text-[#e8e2d8]'
        )}
      >
        {key}
      </kbd>
    ))}
  </span>
);

/** Takes whatever keys are pressed while it has the focus; Tab and Escape leave it */
function KeyCatcher({
  hotkey,
  macros,
  id,
  onKeys,
}: {
  hotkey: HotkeyCombo | null;
  macros: readonly Macro[];
  id: string;
  onKeys: (hotkey: HotkeyCombo) => void;
}) {
  const [on, setOn] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const taken = hotkey ? judgeKeys(hotkey, macros, id) : null;
  return (
    <>
      <Field label="When I press">
        <button
          type="button"
          data-first
          data-key-catcher
          aria-label={hotkey ? `When I press ${formatHotkey(hotkey)}` : 'When I press'}
          onFocus={() => setOn(true)}
          onBlur={() => {
            setOn(false);
            setRefused(null);
          }}
          onKeyDown={(e) => {
            const plain = !e.ctrlKey && !e.altKey && !e.metaKey;
            if (plain && (e.key === 'Tab' || e.key === 'Escape')) return;
            e.preventDefault();
            e.stopPropagation();
            const combo = hotkeyFromEvent(e.nativeEvent);
            if (!combo) return;
            const { ok, note } = judgeKeys(combo, macros, id);
            setRefused(ok ? null : note);
            if (ok) onKeys(combo);
          }}
          onKeyUp={(e) => e.key === ' ' && e.preventDefault()}
          className={cn(
            'w-full min-h-[26px] px-1.5 py-[3px] flex items-center gap-2 rounded border bg-[#141414] text-left text-[12px] cursor-pointer focus:outline-none',
            on ? 'border-[#8f887e]' : 'border-[#4a443e]'
          )}
        >
          {hotkey && <Keys keys={hotkeyParts(hotkey)} />}
          <span className={on ? TONE.mid : TONE.dim}>
            {on
              ? hotkey
                ? 'press other keys to change it'
                : 'now press the keys you want'
              : hotkey
                ? ''
                : 'click here, then press the keys'}
          </span>
        </button>
      </Field>
      {refused ? (
        <Note tone="bad">{refused}</Note>
      ) : (
        taken?.note && <Note tone={taken.ok ? 'warn' : 'bad'}>{taken.note}</Note>
      )}
    </>
  );
}

export function MacroEditor({
  draft,
  macros,
  onDraft,
  asking,
  onSave,
  onDelete,
  onCopy,
  onBack,
  onThrowAway,
  onKeep,
}: {
  draft: MacroDraft;
  macros: readonly Macro[];
  onDraft: (draft: MacroDraft) => void;
  asking: boolean;
  onSave: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onBack: () => void;
  onThrowAway: () => void;
  onKeep: () => void;
}) {
  const { macro } = draft;
  const tools = useAutomationTools();
  const set = (change: Partial<MacroDraft['macro']>) =>
    onDraft({ ...draft, macro: { ...macro, ...change } });
  const why = whyNotMacro(draft, macros);
  const changed = isMacroChanged(draft);
  const canSave = !why && (changed || draft.isNew);
  const [tried, setTried] = useState(false);
  const save = () => {
    if (canSave) onSave();
    else if (why) setTried(true);
    else onBack();
  };
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // (An old one opens on what it does: any key would change its keys)
    const first = draft.isNew ? '[data-first]' : 'textarea, .cm-content';
    bodyRef.current?.querySelector<HTMLElement>(first)?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when it opens
  }, []);

  const { body, bodyMode } = macro;
  const trial = useMemo(() => tryMacro(body, bodyMode, tools), [body, bodyMode, tools]);
  const tryIt = (
    <div
      className={cn(
        'font-mono text-[11.5px] leading-[18px] pt-[3px] select-text max-h-[220px] overflow-y-auto',
        TONE.text
      )}
    >
      {trial ? (
        <TrialResult trial={trial} lead="Sends" />
      ) : (
        <div className={TONE.dim}>Say what it does first</div>
      )}
    </div>
  );

  return (
    <div
      className="flex-1 min-h-0 flex flex-col"
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.defaultPrevented) return;
        const at = e.target as HTMLElement;
        if (e.ctrlKey || e.metaKey || at.tagName === 'INPUT') {
          e.preventDefault();
          save();
        }
      }}
    >
      <div
        ref={bodyRef}
        className="flex-1 min-h-0 overflow-y-auto px-3 py-3 flex flex-col gap-[9px]"
      >
        <KeyCatcher
          hotkey={macro.hotkey}
          macros={macros}
          id={macro.id}
          onKeys={(hotkey) => set({ hotkey })}
        />
        <DoThis
          kind="macro"
          item={macro}
          set={({ body: text = body, ...mode }) =>
            set({
              body: text,
              ...('bodyMode' in mode && {
                bodyMode: mode.bodyMode === 'script' ? 'script' : 'commands',
              }),
            })
          }
          title={macro.hotkey ? macroTitle(macro as Macro) : ''}
          onSave={save}
        >
          {tryIt}
        </DoThis>
        <Field label="Try it" top>
          {tryIt}
        </Field>
        <Field label="Name">
          <MudInput
            value={macro.name}
            onChange={(e) => set({ name: e.target.value })}
            aria-label="Name"
            placeholder="Can stay empty"
            maxLength={40}
            className={cn(fieldClass, 'h-6 w-full')}
          />
        </Field>
      </div>
      <EditorFoot
        what="macro"
        isNew={draft.isNew}
        why={why}
        loud={tried}
        changed={changed}
        canSave={canSave}
        asking={asking}
        onSave={onSave}
        onDelete={onDelete}
        onCopy={onCopy}
        onBack={onBack}
        onThrowAway={onThrowAway}
        onKeep={onKeep}
      />
    </div>
  );
}
