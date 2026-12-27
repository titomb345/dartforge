/** The player's variables: one list, the character's own first, each changed where it stands */

import { useState } from 'react';
import { useVariableContext } from '../contexts/VariableContext';
import { cn } from '../lib/cn';
import { variableNameError } from '../lib/variableEngine';
import type { Source } from '../lib/whoUses';
import type { Variable, VariableScope } from '../types/variable';
import { Dot, fieldClass, FootButton, Found, Pick, TONE } from './AutomationParts';
import { GroupHead, More, rowClass } from './AutomationList';
import { MudInput } from './shared';

/** What is being typed; `part` is where the cursor starts */
export interface VariableEdit {
  /** Null: a new one */
  id: string | null;
  name: string;
  value: string;
  scope: VariableScope;
  part: 'name' | 'value';
  /** What it was at opening: only what the player changed is saved, since a
   *  trigger may set the variable meanwhile */
  was?: { name: string; value: string };
}

const said = ({ kind, name }: Source) =>
  kind === 'alias' ? name : name ? `${kind} ${name}` : kind;

export function VariableRow({
  variable,
  scope,
  users,
  search,
  cursor,
  hidden,
  edit,
  onEdit,
  onSave,
  onMenu,
}: {
  variable: Variable;
  scope: VariableScope;
  users: Source[];
  search: string;
  cursor: boolean;
  /** Everyone's, and the character has one of the same name: that one counts */
  hidden: boolean;
  edit: VariableEdit | null;
  onEdit: (edit: VariableEdit | null) => void;
  onSave: () => void;
  onMenu: (x: number, y: number) => void;
}) {
  const { toggleVariable } = useVariableContext();
  const { id, name, value, enabled } = variable;
  const start = (part: 'name' | 'value') =>
    onEdit({ id, name, value, scope, part, was: { name, value } });
  const field = (part: 'name' | 'value') => (
    <input
      autoFocus={edit?.part === part}
      value={edit![part]}
      onFocus={(e) => e.target.select()}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onEdit({ ...edit!, [part]: e.target.value })}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Enter') onSave();
        else onEdit(null);
      }}
      onBlur={onSave}
      aria-label={part === 'name' ? 'Name' : `Value of $${name}`}
      spellCheck={false}
      className="w-full h-[20px] px-1 -mx-1 rounded border border-[#8f887e] bg-[#141414] text-[#e8e2d8] focus:outline-none"
    />
  );
  const bad = edit?.part === 'name' ? variableNameError(edit.name) : null;
  return (
    <>
      <div
        data-row={id}
        onClick={() => !edit && start('value')}
        onContextMenu={(e) => {
          e.preventDefault();
          onMenu(e.clientX, e.clientY);
        }}
        title={edit ? undefined : `$${name} is ${value || 'empty'}. Click to change it`}
        className={cn(
          rowClass,
          'bg-bg-primary hover:bg-[#1d1b19]',
          cursor && 'outline-1 -outline-offset-1 outline-[#6b645b]'
        )}
      >
        <Dot
          on={enabled}
          title={enabled ? 'On. Click to turn it off' : 'Off. Click to turn it on'}
          onClick={() => toggleVariable(id, scope)}
        />
        <span className={cn('w-[36%] shrink-0 truncate', enabled ? TONE.mid : TONE.off)}>
          {edit?.part === 'name' ? (
            field('name')
          ) : (
            <>
              $<Found text={name} search={search} />
            </>
          )}
        </span>
        <span className={cn('flex-1 min-w-0 truncate', enabled ? TONE.text : TONE.off)}>
          {edit?.part === 'value' ? field('value') : <Found text={value} search={search} />}
        </span>
        {hidden ? (
          <span
            className={cn('shrink-0 w-[30%] truncate', TONE.warn)}
            title="Your character has one of the same name, which goes first"
          >
            not used now
          </span>
        ) : (
          <span
            className={cn('shrink-0 w-[30%] truncate', users.length > 0 ? TONE.dim : TONE.warn)}
            title={
              users.length > 0
                ? `Used by: ${users.map(said).join(', ')}`
                : 'No alias, trigger, timer, macro, button or script has it. You can still type it'
            }
          >
            {users.length > 0 ? users.map(said).join(', ') : 'nothing uses it'}
          </span>
        )}
        <More title="More" onOpen={onMenu} />
      </div>
      {bad && <div className={cn('pl-7 pb-1 text-[12px] font-sans', TONE.bad)}>{bad}</div>}
      {!bad && edit?.part === 'name' && edit.name !== name && users.length > 0 && (
        <div className={cn('pl-7 pr-3 pb-1 text-[12px] font-sans', TONE.warn)}>
          Change it there too: {users.map(said).join(', ')}
        </div>
      )}
    </>
  );
}

/** The line for a new one, at the top of the list */
export function NewVariable({
  edit,
  character,
  problem,
  onEdit,
  onSave,
}: {
  edit: VariableEdit;
  /** Null when nobody is logged in */
  character: string | null;
  problem: string | null;
  onEdit: (edit: VariableEdit | null) => void;
  onSave: () => void;
}) {
  const [tried, setTried] = useState(false);
  const save = () => (problem ? setTried(true) : onSave());
  return (
    <div
      className="px-3 py-2 flex flex-col gap-2 border-b border-[#2a2724] font-sans"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
          e.preventDefault();
          save();
        }
      }}
    >
      <div className="flex items-center gap-1.5 font-mono text-[12px]">
        <span className={TONE.dim}>$</span>
        <MudInput
          autoFocus
          value={edit.name}
          onChange={(e) => onEdit({ ...edit, name: e.target.value.replace(/^\$/, '') })}
          aria-label="Name"
          placeholder="weapon"
          className={cn(fieldClass, 'h-6 w-[130px]')}
        />
        <span className={TONE.dim}>is</span>
        <MudInput
          value={edit.value}
          onChange={(e) => onEdit({ ...edit, value: e.target.value })}
          aria-label="Value"
          placeholder="longsword"
          className={cn(fieldClass, 'h-6 flex-1 min-w-0')}
        />
      </div>
      <div className="flex items-center gap-1.5">
        <Pick
          label="Works for"
          value={edit.scope}
          onChange={(scope) => onEdit({ ...edit, scope })}
          options={[
            {
              value: 'character',
              label: character ?? 'One character',
              disabled: !character,
              title: character ? undefined : 'Log in to a character first',
            },
            { value: 'global', label: 'Everyone' },
          ]}
        />
        <span className="flex-1" />
        <FootButton onClick={() => onEdit(null)}>Cancel</FootButton>
        <FootButton go disabled={!!problem} onClick={save}>
          Add
        </FootButton>
      </div>
      {problem && (tried || edit.name) && (
        <div className={cn('text-[12px]', TONE.warn)}>{problem}</div>
      )}
    </div>
  );
}

export const VariableHead = ({
  label,
  count,
  folded,
  onFold,
}: {
  label: string;
  count: number;
  folded: boolean;
  onFold: () => void;
}) => (
  <GroupHead
    label={label}
    state={folded ? String(count) : ''}
    on={null}
    off={false}
    folded={folded}
    onFold={onFold}
  />
);
