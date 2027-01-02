import { GuildFlag } from '../components/GuildFlag';
import { PlayerDot, type SoulState } from '../components/PlayerState';
import type { PhonePlayer } from '../lib/companion';
import type { WhoPlayer } from '../lib/whoPatterns';
import { useTold } from './link';

function Player({ player: p }: { player: PhonePlayer }) {
  const tag = p.guild ?? p.likelyFlag;
  // "Kymber the human": the race is no part of the name
  const [, name, race] = /^(.+?)( the \w+)$/.exec(p.name) ?? [null, p.name, ''];
  return (
    <div className="flex items-center gap-2 min-h-[31px] px-3 text-[13px]">
      <span className="w-[42px] shrink-0 text-right">
        {tag && (
          <GuildFlag tag={tag} drawn={(p.guild ? p.flag : null) as WhoPlayer['flag']} size={11} />
        )}
      </span>
      <span className="flex-1 min-w-0 truncate">
        {p.isTitle ? (
          <>
            {p.knownAs && <span className="mr-1.5">{p.knownAs}</span>}
            {(p.drawn ?? [{ text: p.name }]).map((part, i) => (
              <span
                key={i}
                style={{ color: part.color ?? undefined, background: part.bg ?? undefined }}
              >
                {part.text}
              </span>
            ))}
          </>
        ) : (
          <>
            <span style={{ color: p.color ?? undefined }}>{name}</span>
            <span className="text-text-dim">{race}</span>
          </>
        )}
      </span>
      <PlayerDot state={p.state as SoulState} />
    </div>
  );
}

export function WhoView() {
  const { who } = useTold('who');
  const players = who?.players ?? [];
  return (
    <div className="h-full flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-1.5">
        {players.map((p, i) => (
          <Player key={`${p.name} ${i}`} player={p} />
        ))}
        {players.length === 0 && (
          <p className="p-4 text-[12px] text-text-dim text-center">Nobody seen yet</p>
        )}
      </div>
      {players.length > 0 && (
        <div className="shrink-0 flex justify-between px-3 py-2 border-t border-border-subtle text-[11px] text-text-dim">
          <span>
            {players.length} shown
            {who?.totalEstimated ? ` of about ${who.totalEstimated} on` : ''}
          </span>
          {who?.activeToday ? <span>{who.activeToday} today</span> : null}
        </div>
      )}
    </div>
  );
}
