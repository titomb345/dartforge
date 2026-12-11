import { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import { useVariableContext } from '../contexts/VariableContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { charDisplayName } from '../lib/panelUtils';
import type { Variable, VariableId, VariableScope } from '../types/variable';
import { PlusIcon, VariableIcon } from './icons';
import { PanelHeader } from './PanelHeader';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { FilterPill } from './FilterPill';
import { MudInput, MudButton } from './shared';

interface VariablePanelProps {
  onClose: () => void;
}

const VAR_ACCENT = '#4ade80';

// --- Variable Row ---

function VariableRow({
  variable,
  scope,
  onEdit,
}: {
  variable: Variable;
  scope: VariableScope;
  onEdit: (id: VariableId) => void;
}) {
  const { toggleVariable, deleteVariable } = useVariableContext();

  return (
    <div
      className="group flex items-center gap-1.5 px-2 py-1.5 hover:bg-bg-secondary rounded transition-[background] duration-150 cursor-pointer"
      onClick={() => onEdit(variable.id)}
    >
      <ConfirmDeleteButton onDelete={() => deleteVariable(variable.id, scope)} />
      <span
        className="text-[11px] font-mono shrink-0 truncate"
        style={{ color: VAR_ACCENT }}
        title={`$${variable.name}`}
      >
        ${variable.name}
      </span>
      <span className="text-[11px] font-mono text-text-dim shrink-0">=</span>
      <span className="text-[11px] text-text-dim flex-1 truncate font-mono" title={variable.value}>
        {variable.value}
      </span>
      <button
        onClick={(e) => {
          e.stopPropagation();
          toggleVariable(variable.id, scope);
        }}
        title={variable.enabled ? 'Disable variable' : 'Enable variable'}
        className={`text-[9px] font-mono px-1.5 py-px rounded border cursor-pointer transition-colors duration-150 shrink-0 ${
          variable.enabled
            ? 'text-green border-green/40 bg-green/10'
            : 'text-text-dim border-border-dim bg-transparent'
        }`}
      >
        {variable.enabled ? 'on' : 'off'}
      </button>
    </div>
  );
}

// --- Variable Editor ---

function VariableEditor({
  variable,
  scope: initialScope,
  activeCharacter,
  onSave,
  onCancel,
}: {
  variable: Variable | null; // null = creating new
  scope: VariableScope;
  activeCharacter: string | null;
  onSave: (
    data: { name: string; value: string },
    scope: VariableScope,
    existingId?: VariableId
  ) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(variable?.name ?? '');
  const [value, setValue] = useState(variable?.value ?? '');
  const [scope, setScope] = useState<VariableScope>(initialScope);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  // A character variable can only be saved with a character logged in
  const canSave =
    name.trim().length > 0 &&
    value.trim().length > 0 &&
    (scope !== 'character' || !!activeCharacter);

  return (
    <div className="border border-[#4ade80]/30 rounded-lg mx-2 my-2 bg-bg-secondary overflow-hidden flex flex-col min-h-0">
      {/* Editor header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border-subtle shrink-0">
        <span className="text-[11px] font-semibold text-text-heading">
          {variable ? 'Edit Variable' : 'New Variable'}
        </span>
        <div className="flex gap-1">
          <MudButton variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </MudButton>
          <MudButton
            accent="green"
            size="sm"
            onClick={() => {
              if (canSave) onSave({ name: name.trim(), value: value.trim() }, scope, variable?.id);
            }}
            disabled={!canSave}
          >
            Save
          </MudButton>
        </div>
      </div>

      <div className="overflow-y-auto min-h-0">
        <div className="p-3 flex flex-col gap-2.5">
          {/* Name + Scope */}
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="text-[10px] text-text-dim mb-0.5 block">Name</label>
              <div className="relative">
                <span
                  className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[11px] font-mono"
                  style={{ color: VAR_ACCENT, opacity: 0.6 }}
                >
                  $
                </span>
                <MudInput
                  ref={nameRef}
                  accent="green"
                  value={name}
                  onChange={(e) => setName(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                  placeholder="weapon"
                  className="w-full pl-5"
                />
              </div>
            </div>
            <div className="w-[110px]">
              <label className="text-[10px] text-text-dim mb-0.5 block">Scope</label>
              <div className="flex gap-0.5">
                <button
                  onClick={() => setScope('character')}
                  disabled={!activeCharacter}
                  title={activeCharacter ? undefined : 'Log in to a character first'}
                  className={`flex-1 text-[10px] py-1 rounded-l border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150 ${
                    scope === 'character'
                      ? 'border-[#4ade80]/40 text-[#4ade80] bg-[#4ade80]/10'
                      : 'border-border-dim text-text-dim hover:text-text-label'
                  }`}
                >
                  Char
                </button>
                <button
                  onClick={() => setScope('global')}
                  className={`flex-1 text-[10px] py-1 rounded-r border cursor-pointer transition-colors duration-150 ${
                    scope === 'global'
                      ? 'border-[#4ade80]/40 text-[#4ade80] bg-[#4ade80]/10'
                      : 'border-border-dim text-text-dim hover:text-text-label'
                  }`}
                >
                  Global
                </button>
              </div>
            </div>
          </div>

          {/* Value */}
          <div>
            <label className="text-[10px] text-text-dim mb-0.5 block">Value</label>
            <MudInput
              accent="green"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="longsword"
              className="w-full"
            />
          </div>

          {/* Usage hint */}
          <div className="text-[9px] text-text-dim border-t border-[#444] pt-2">
            Use{' '}
            <span className="font-mono" style={{ color: VAR_ACCENT }}>
              ${name || 'name'}
            </span>{' '}
            in commands, aliases, or triggers. Set via terminal:{' '}
            <span className="font-mono" style={{ color: VAR_ACCENT }}>
              /var {name || 'name'} {value || 'value'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

// --- Main Panel ---

export function VariablePanel({ onClose }: VariablePanelProps) {
  const { characterVariables, globalVariables, createVariable, updateVariable, deleteVariable } =
    useVariableContext();
  const { panelFontSize } = useAppSettingsContext();
  const { activeCharacter } = useSkillTrackerContext();

  const [scope, setScope] = useState<VariableScope>('character');
  const [searchText, setSearchText] = useState('');
  const [editingId, setEditingId] = useState<VariableId | null>(null);
  const [creating, setCreating] = useState(false);

  const variables = scope === 'character' ? characterVariables : globalVariables;
  const variableList = useMemo(
    () =>
      Object.values(variables)
        .filter((v) => {
          if (!searchText) return true;
          const q = searchText.toLowerCase();
          return v.name.toLowerCase().includes(q) || v.value.toLowerCase().includes(q);
        })
        .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
    [variables, searchText]
  );

  const editingVariable = editingId ? (variables[editingId] ?? null) : null;

  const handleSave = useCallback(
    (data: { name: string; value: string }, saveScope: VariableScope, existingId?: VariableId) => {
      if (existingId) {
        if (saveScope !== scope) {
          deleteVariable(existingId, scope);
          createVariable(data, saveScope);
        } else {
          updateVariable(existingId, data, saveScope);
        }
      } else {
        createVariable(data, saveScope);
      }
      setEditingId(null);
      setCreating(false);
    },
    [scope, createVariable, updateVariable, deleteVariable]
  );

  const titleText = `Variables${activeCharacter && scope === 'character' ? ` (${charDisplayName(activeCharacter)})` : scope === 'global' ? ' (Global)' : ''}`;

  return (
    <div className="w-[400px] h-full bg-bg-primary border-l border-border-subtle flex flex-col overflow-hidden">
      <PanelHeader icon={<VariableIcon size={12} />} title={titleText} onClose={onClose}>
        <button
          onClick={() => {
            setCreating(true);
            setEditingId(null);
          }}
          title="New variable"
          className="flex items-center gap-1 rounded text-[10px] cursor-pointer px-1.5 py-[2px] border border-border-dim text-text-dim hover:text-[#4ade80] hover:border-[#4ade80]/40 transition-colors duration-150"
        >
          <PlusIcon size={9} />
          New Variable
        </button>
      </PanelHeader>

      {/* Scope toggle */}
      <div className="flex items-center gap-1.5 px-2 py-2 border-b border-border-subtle shrink-0">
        <FilterPill
          label="Character"
          active={scope === 'character'}
          accent="green"
          onClick={() => setScope('character')}
        />
        <FilterPill
          label="Global"
          active={scope === 'global'}
          accent="green"
          onClick={() => setScope('global')}
        />
      </div>

      {/* Search */}
      <div className="px-2 py-1.5 border-b border-border-subtle shrink-0">
        <div className="relative">
          <MudInput
            accent="green"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter variables..."
            className="w-full"
          />
          {searchText && (
            <button
              onClick={() => setSearchText('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-text-dim hover:text-text-label text-[11px] cursor-pointer"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Editor (inline) */}
      {(creating || editingVariable) && (
        <VariableEditor
          // Remount per variable so one variable's text is never saved over another's.
          key={editingId ?? 'new'}
          variable={editingVariable}
          scope={scope}
          activeCharacter={activeCharacter}
          onSave={handleSave}
          onCancel={() => {
            setCreating(false);
            setEditingId(null);
          }}
        />
      )}

      {/* Variable list */}
      <div
        className="panel-content flex-1 overflow-y-auto px-1 py-2"
        style={{ fontSize: panelFontSize + 'px' }}
      >
        {variableList.length === 0 && !creating && (
          <div className="px-2 text-xs text-text-dim">
            {scope === 'character' && !activeCharacter
              ? 'Log in to manage character variables.'
              : 'No variables yet. Click + to create one.'}
          </div>
        )}

        {variableList.map((variable) => (
          <VariableRow
            key={variable.id}
            variable={variable}
            scope={scope}
            onEdit={(id) => {
              setEditingId(editingId === id ? null : id);
              setCreating(false);
            }}
          />
        ))}
      </div>
    </div>
  );
}
