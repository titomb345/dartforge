interface HelpRow {
  token: string;
  desc: string;
  example?: string;
}

interface SyntaxHelpTableProps {
  rows: HelpRow[];
  footer?: React.ReactNode;
}

export type { HelpRow };

/** Script API rows shared by both TriggerPanel and AliasPanel script help */
export const SCRIPT_API_HELP_ROWS: HelpRow[] = [
  { token: 'await send(text)', desc: 'Send command to MUD (goes through alias expansion)' },
  { token: 'echo(text)', desc: 'Print text locally (not sent to MUD)' },
  { token: 'await delay(ms)', desc: 'Wait N milliseconds' },
  { token: 'setVar(name, val)', desc: 'Set a character variable' },
  { token: "setVar(n, v, 'global')", desc: 'Set a global variable' },
  { token: 'getVar(name)', desc: 'Get variable value (returns string)' },
  { token: 'await spam(n, text)', desc: 'Send command n times (max 1000)' },
  { token: 'enableTrigger(name)', desc: 'Enable a trigger by name' },
  { token: 'disableTrigger(name)', desc: 'Disable a trigger by name' },
  { token: 'enableAlias(name)', desc: 'Enable an alias by name' },
  { token: 'disableAlias(name)', desc: 'Disable an alias by name' },
  { token: 'enableTimer(name)', desc: 'Enable a timer by name (restarts its full interval)' },
  { token: 'disableTimer(name)', desc: 'Disable a timer by name' },
  { token: 'enableTriggerGroup(g)', desc: 'Enable all triggers in a group' },
  { token: 'disableTriggerGroup(g)', desc: 'Disable all triggers in a group' },
  { token: 'enableAliasGroup(g)', desc: 'Enable all aliases in a group' },
  { token: 'disableAliasGroup(g)', desc: 'Disable all aliases in a group' },
  { token: 'enableTimerGroup(g)', desc: 'Enable all timers in a group' },
  { token: 'disableTimerGroup(g)', desc: 'Disable all timers in a group' },
];

export function SyntaxHelpTable({ rows, footer }: SyntaxHelpTableProps) {
  return (
    <div className="text-[11.5px] leading-[16px]">
      <table className="w-full">
        <tbody>
          {rows.map((row) => (
            <tr key={row.token} className="border-b border-[#2a2724] last:border-b-0">
              <td className="pl-2 pr-3 py-1 font-mono text-[11px] whitespace-nowrap align-top text-[#e8e2d8]">
                {row.token}
              </td>
              <td className="pr-2 py-1 align-top font-sans text-[#b5aea4]">
                {row.desc}
                {row.example && (
                  <div className="font-mono text-[11px] text-[#8f887e]">{row.example}</div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {footer && (
        <div className="px-2 py-1.5 border-t border-[#2a2724] font-sans text-[#8f887e]">
          {footer}
        </div>
      )}
    </div>
  );
}
