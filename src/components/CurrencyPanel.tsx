import { memo, useMemo, useState } from 'react';
import type { PinnablePanelProps } from '../types';
import { cn } from '../lib/cn';
import { panelRootClass } from '../lib/panelUtils';
import { PanelHeader } from './PanelHeader';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useBanks } from '../contexts/BankContext';
import { bankName, saidWhen } from '../lib/bank';
import { CoinIcon } from './icons';
import { MudInput } from './shared';
import {
  ALL_SYSTEMS,
  coinWord,
  convertFromBase,
  fromBase,
  parseCoins,
  toBase,
  unknownCoins,
  type CoinBreakdown,
  type Denomination,
} from '../lib/currency';

const METAL_COLORS: Record<Denomination['metal'], string> = {
  copper: '#cd7f32',
  bronze: '#cd7f32',
  silver: '#c0c0c0',
  gold: '#ffd700',
};

type Tab = 'convert' | 'bank';
const TABS: Record<Tab, { label: string; title: string }> = {
  convert: { label: 'Convert', title: 'What coins are worth in every currency' },
  bank: { label: 'Bank', title: 'What the tellers last said you have' },
};
const TAB_KEY = 'currencyTab';

function Coin({ denom, count }: { denom: Denomination; count: number }) {
  return (
    <span className="whitespace-nowrap" title={`${denom.name} (${denom.abbr})`}>
      <span style={{ color: METAL_COLORS[denom.metal] }}>{count.toLocaleString('en-US')}</span>{' '}
      <span className="text-text-label">{coinWord(denom, count)}</span>
    </span>
  );
}

function Coins({ breakdown }: { breakdown: CoinBreakdown }) {
  const { coins, system } = breakdown;
  const smallest = system.denominations[system.denominations.length - 1];
  return (
    <div className="flex flex-wrap gap-x-2.5">
      {coins.length === 0 && <Coin denom={smallest} count={0} />}
      {coins.map(({ denom, count }) => (
        <Coin key={denom.abbr} denom={denom} count={count} />
      ))}
    </div>
  );
}

const headClass = 'text-[0.9em] text-text-dim';

/** With nothing typed: how many of each coin make the largest one */
function CoinTable() {
  return ALL_SYSTEMS.map(({ id, name, denominations }) => (
    <div key={id}>
      <div className={headClass}>{name}</div>
      <div className="flex flex-wrap gap-x-1.5">
        {denominations.map((d, i) => (
          <span key={d.abbr} className="whitespace-nowrap">
            {i > 0 && <span className="text-text-dim">= </span>}
            <Coin denom={d} count={denominations[0].baseValue / d.baseValue} />
          </span>
        ))}
      </div>
    </div>
  ));
}

function ConvertTab({
  input,
  setInput,
  focus,
}: {
  input: string;
  setInput: (v: string) => void;
  focus: boolean;
}) {
  const parsed = useMemo(() => parseCoins(input), [input]);
  const unknown = useMemo(() => unknownCoins(input), [input]);
  const total = Array.isArray(parsed)
    ? parsed.reduce((sum, e) => sum + toBase(e.amount, e.denom), 0)
    : null;
  return (
    <>
      <MudInput
        accent="orange"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="3 rials 5 dinars, or 3ri 5dn"
        aria-label="Coins to convert"
        autoFocus={focus}
        className="w-full mb-2"
      />
      <div className="space-y-1.5">
        {total !== null ? (
          convertFromBase(total).map((b) => (
            <div key={b.system.id}>
              <div className={headClass}>{b.system.name}</div>
              <Coins breakdown={b} />
            </div>
          ))
        ) : (
          <CoinTable />
        )}
        {/* (Below: a line above would push the coins down with every letter) */}
        {input.trim() && unknown && (
          <div className="text-amber">
            {/^[\d.,\s]+$/.test(unknown) ? 'Which coin? ' : 'Not a number and a coin: '}
            {unknown}
          </div>
        )}
      </div>
    </>
  );
}

function BankTab() {
  const banks = useBanks();
  const hour12 = useAppSettingsContext().timestampFormat === '12h';
  const now = Date.now();
  if (banks.length === 0) {
    return (
      <div className="text-text-dim">
        Ask a teller for your balance ("say balance, teller") and it is kept here.
      </div>
    );
  }
  const total = banks.reduce((sum, b) => sum + b.base, 0);
  // Its worth in each currency the banks deal in, in the largest coin
  const worth = ALL_SYSTEMS.filter((s) => banks.some((b) => b.system === s.id)).map((s) => ({
    denom: s.denominations[0],
    count: Math.floor(total / s.denominations[0].baseValue),
  }));
  return (
    <div className="space-y-2.5">
      {banks.map((bank) => (
        <div key={`${bank.place}/${bank.teller}/${bank.system}`}>
          <div className="flex items-baseline gap-2">
            <span className="flex-1 min-w-0 truncate text-text-heading">{bankName(bank)}</span>
            <span
              className={cn(headClass, 'shrink-0')}
              title={`${bank.teller} said so: ${new Date(bank.at).toLocaleString()}`}
            >
              {saidWhen(bank.at, now, hour12)}
            </span>
          </div>
          <Coins breakdown={fromBase(bank.base, ALL_SYSTEMS.find((s) => s.id === bank.system)!)} />
          {bank.nothingAt !== undefined && (
            <div className="text-amber">
              {bank.teller} said "nothing" {saidWhen(bank.nothingAt, now, hour12)}
            </div>
          )}
        </div>
      ))}
      {banks.length > 1 && (
        <div className="border-t border-border-subtle pt-2">
          <div className={headClass}>{banks.length === 2 ? 'Both' : 'All'} together</div>
          {worth.map(({ denom, count }, i) => (
            <span key={denom.abbr}>
              {i > 0 && <span className="text-text-label">, or </span>}
              <Coin denom={denom} count={count} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export const CurrencyPanel = memo(function CurrencyPanel({
  mode = 'slideout',
}: PinnablePanelProps) {
  const { panelFontSize } = useAppSettingsContext();
  const [tab, setTab] = useState<Tab>(() =>
    localStorage.getItem(TAB_KEY) === 'bank' ? 'bank' : 'convert'
  );
  const [input, setInput] = useState('');

  return (
    <div className={panelRootClass(mode === 'pinned')}>
      <PanelHeader
        icon={<CoinIcon size={12} />}
        title={
          <span className="flex items-center gap-2.5">
            {(Object.keys(TABS) as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTab(t);
                  localStorage.setItem(TAB_KEY, t);
                }}
                aria-pressed={tab === t}
                title={TABS[t].title}
                className={cn(
                  'border-b cursor-pointer',
                  tab === t
                    ? 'text-text-heading border-amber'
                    : 'text-text-dim border-transparent hover:text-text-label'
                )}
              >
                {TABS[t].label}
              </button>
            ))}
          </span>
        }
        panel="currency"
        mode={mode}
      />
      <div
        className="panel-content flex-1 overflow-y-auto px-3 py-2 font-mono leading-[1.45]"
        style={{ fontSize: panelFontSize + 'px' }}
      >
        {tab === 'convert' ? (
          // (A pinned one must not take the keyboard from the command line)
          <ConvertTab input={input} setInput={setInput} focus={mode !== 'pinned'} />
        ) : (
          <BankTab />
        )}
      </div>
    </div>
  );
});
