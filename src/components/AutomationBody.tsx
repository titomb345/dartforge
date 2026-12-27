/** What the editors of aliases, triggers, timers and macros have in common */

import { useMemo, useState } from 'react';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { commandHelp, scriptWords } from '../lib/automationHelp';
import type { AutoItem } from '../lib/automationItems';
import { strayWords, type BodyKind } from '../lib/automationPreview';
import { cn } from '../lib/cn';
import { checkScript } from '../lib/scriptEngine';
import { Field, FootButton, GrowingText, LINE, Pick, TONE } from './AutomationParts';
import { MenuDeleteItem } from './MenuButton';
import { ExpandIcon } from './icons';
import { PopoutModal, ScriptEditor } from './ScriptEditor';
import { SCRIPT_API_HELP_ROWS, SyntaxHelpTable } from './SyntaxHelpTable';

export const LinkButton = ({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    onClick={onClick}
    className="text-[12px] text-[#b5aea4] underline decoration-[#4a443e] underline-offset-2 hover:text-white cursor-pointer"
  >
    {children}
  </button>
);

export function DoThis({
  kind,
  item,
  set,
  title,
  onSave,
  children,
}: {
  kind: BodyKind;
  item: { body: string; bodyMode?: AutoItem['bodyMode'] | 'commands' };
  set: (change: { body?: string; bodyMode?: AutoItem['bodyMode'] }) => void;
  title: string;
  onSave: () => void;
  /** "Try it", for the large window */
  children: React.ReactNode;
}) {
  const { commandSeparator } = useAppSettingsContext();
  const [help, setHelp] = useState(false);
  const [large, setLarge] = useState(false);
  const script = item.bodyMode === 'script';
  const bad = useMemo(
    () => (script && item.body.trim() ? checkScript(item.body) : null),
    [script, item.body]
  );
  const stray = script ? null : strayWords(kind, item as AutoItem, commandSeparator);
  const rows = useMemo(() => commandHelp(kind, commandSeparator), [kind, commandSeparator]);
  const words = useMemo(() => scriptWords(kind), [kind]);
  const change = (body: string) => set({ body });
  const optional = kind === 'trigger';

  return (
    <Field label="Do this" top>
      <div className="flex items-center mb-1.5">
        <Pick
          label="Commands or a script"
          value={script ? 'script' : 'text'}
          onChange={(v) => set({ bodyMode: v === 'script' ? 'script' : undefined })}
          options={[
            { value: 'text', label: 'Commands' },
            { value: 'script', label: 'Script', title: 'JavaScript' },
          ]}
        />
        <span className="flex-1" />
        <LinkButton onClick={() => setHelp((v) => !v)}>
          {help ? 'Hide the help' : 'What can I write?'}
        </LinkButton>
      </div>
      <div className="relative group/body">
        {script ? (
          <ScriptEditor
            popout={false}
            grow="45vh"
            onSave={onSave}
            value={item.body}
            onChange={change}
            errorLine={bad?.line}
            placeholder={SCRIPT_START[kind]}
          />
        ) : (
          <GrowingText
            value={item.body}
            min={2}
            max={14}
            onChange={(e) => change(e.target.value)}
            aria-label="Do this"
            placeholder={optional ? 'Commands, one a line, or nothing' : 'Commands, one a line'}
            className="pr-6!"
          />
        )}
        <button
          type="button"
          onClick={() => setLarge(true)}
          title="Large window"
          className="absolute right-1 bottom-1 p-1 rounded text-[#8f887e] hover:text-white bg-[#141414]/80 cursor-pointer"
        >
          <ExpandIcon size={11} />
        </button>
      </div>
      {bad && <div className={cn('text-[12px] mt-1', TONE.bad)}>{bad.message}</div>}
      {stray && <div className={cn('text-[12px] leading-[17px] mt-1', TONE.warn)}>{stray}</div>}
      {help && (
        <div className={cn('max-h-[200px] overflow-y-auto mt-1.5 rounded border', LINE)}>
          <SyntaxHelpTable rows={script ? [...words, ...SCRIPT_API_HELP_ROWS] : rows} />
        </div>
      )}
      {large && (
        <PopoutModal
          title={
            <span className="font-sans text-[13px]">
              <span className={TONE.dim}>{kind.charAt(0).toUpperCase() + kind.slice(1)}</span>{' '}
              {title}
            </span>
          }
          value={item.body}
          onChange={change}
          plain={!script}
          errorLine={bad?.line}
          extraHelpRows={script ? words : rows}
          onClose={() => setLarge(false)}
          below={
            <div className={cn('px-3 py-2 border-t flex gap-3 shrink-0', LINE)}>
              <span className={cn('font-sans text-[12px] pt-1', TONE.dim)}>Try it</span>
              <div className="flex-1 min-w-0">
                {bad && <div className={cn('text-[12px] mb-1', TONE.bad)}>{bad.message}</div>}
                {children}
              </div>
            </div>
          }
        />
      )}
    </Field>
  );
}

const SCRIPT_START: Record<BodyKind, string> = {
  alias: "await send('get ' + $1);",
  trigger: "await send('drink waterskin');",
  timer: "await send('hp');",
  macro: "await send('stop');",
};

/** Save and the rest; or, on leaving with changes, the question about them */
export function EditorFoot({
  what,
  isNew,
  why,
  loud,
  changed,
  canSave,
  asking,
  onSave,
  onDelete,
  onCopy,
  onBack,
  onThrowAway,
  onKeep,
}: {
  what: BodyKind;
  isNew: boolean;
  /** Why it cannot be saved yet */
  why: string | null;
  /** Saving was tried: say it louder */
  loud: boolean;
  changed: boolean;
  canSave: boolean;
  asking: boolean;
  onSave: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onBack: () => void;
  onThrowAway: () => void;
  onKeep: () => void;
}) {
  return asking ? (
    <div className="flex items-center gap-1.5 px-3 py-2 border-t border-[#f5b041] bg-[#f5b041]/10">
      <span className={cn('text-[12px] flex-1', TONE.text)}>
        {why ? `Not saved. ${why}.` : 'Save the changes?'}
      </span>
      <FootButton onClick={onThrowAway}>Throw away</FootButton>
      <FootButton onClick={onKeep} autoFocus={!!why}>
        Keep editing
      </FootButton>
      {!why && (
        <FootButton go autoFocus onClick={onSave}>
          Save
        </FootButton>
      )}
    </div>
  ) : (
    <div className={cn('flex items-center gap-2 px-3 py-2 border-t', LINE)}>
      {!isNew && (
        <span className="text-[12px] -ml-2 rounded overflow-hidden">
          <MenuDeleteItem label="Delete" onDelete={onDelete} />
        </span>
      )}
      {!isNew && (
        <button
          type="button"
          onClick={onCopy}
          title={`A new ${what} that starts out the same`}
          className="text-[12px] text-[#b5aea4] hover:text-white cursor-pointer"
        >
          Copy
        </button>
      )}
      <span className={cn('text-[12px] flex-1 text-right', loud && why ? TONE.warn : TONE.dim)}>
        {why && (changed || loud) ? why : ''}
      </span>
      <FootButton onClick={onBack}>Cancel</FootButton>
      <FootButton go disabled={!canSave} onClick={onSave} title={why ?? 'Ctrl+Enter'}>
        Save
      </FootButton>
    </div>
  );
}
