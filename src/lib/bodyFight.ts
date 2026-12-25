/**
 * What a fight does to the body, for the Body panel: where each hit lands
 * (from the text: "Skeleton gouged your upper right hand terribly with its
 * cutlass!"), who the player fights and how they are (GMCP Char.Combat), and
 * whether the player is on their feet (Char.Status).
 *
 *   Char.Combat { "opponents": [ { "condition": "not too bad",
 *     "name": "a large, red pitfiend (attacking you)" } ], "in_combat": 1 }
 *   Char.Status { "posture": "supine", "in_combat": 0 }
 */
import { parseBody } from './gmcpBody';

export interface PartHits {
  /** Since the last quiet time */
  count: number;
  /** The last one in the game's word ("gouged") */
  word: string;
  light: boolean;
  /** Another number for every hit, so each one flashes */
  id: number;
}

export interface Foe {
  name: string;
  /** In the health words, null when the game doesn't say */
  condition: string | null;
}

export interface BodyFightState {
  hits: Readonly<Record<string, PartHits>>;
  foes: readonly Foe[];
  /** null while standing or not known */
  posture: string | null;
}

export const PEACE: BodyFightState = { hits: {}, foes: [], posture: null };

/** The counts start again after this long without a hit */
export const QUIET_MS = 60_000;

const LIGHT_HITS = new Set(['tapped', 'grazed', 'nicked', 'nipped']);
/** Every other hit word in the logs that doesn't end in "-ed" */
const HIT_WORDS = new Set(['hit', 'cut', 'froze', 'struck', 'bit', 'tore', 'stung', 'split']);
const NO_HIT = new Set(['missed', 'healed', 'touched']);

/** Where a line says the player was hit; `parts` are the names the body has */
export function parseHit(
  line: string,
  parts: readonly string[]
): { part: string; word: string } | null {
  const at = line.indexOf(' your ');
  if (at < 0 || line.includes(", '")) return null;
  // "Huma slashed right through your upper left hand ..."
  const before = line
    .slice(0, at)
    .replace(/^(?:> )+/, '')
    .replace(/ (?:right |clean )?through$/, '');
  const word = before.slice(before.lastIndexOf(' ') + 1);
  // Someone or something has to do it: "Your ...", "You ..." is no hit
  if (word === before || /^you\b/i.test(before) || NO_HIT.has(word)) return null;
  if (!HIT_WORDS.has(word) && !/^[a-z]+ed$/.test(word)) return null;
  const rest = line.slice(at + ' your '.length);
  const part = parts.find((p) => rest.startsWith(p) && !/^[\w'-]/.test(rest.slice(p.length)));
  if (!part) return null;
  // "The rain soaked your body." is no hit either; a long one goes on in the next line
  const after = rest.slice(part.length);
  return line.endsWith('!') || /^(?: \w+)?(?: with [^.]*)?$/.test(after) ? { part, word } : null;
}

function json(data: string): Record<string, unknown> | null {
  try {
    const raw: unknown = JSON.parse(data);
    return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Those attacking the player first */
export function parseFoes(data: string): Foe[] | null {
  const raw = json(data);
  if (!Array.isArray(raw?.opponents)) return null;
  const foes: (Foe & { attacks: boolean })[] = [];
  for (const o of raw.opponents as (Record<string, unknown> | null)[]) {
    if (typeof o?.name !== 'string' || !o.name) continue;
    foes.push({
      name: o.name.replace(/ *\([^)]*\)$/, ''),
      condition: typeof o.condition === 'string' && o.condition ? o.condition : null,
      attacks: /\(attacking you\)$/.test(o.name),
    });
  }
  return foes
    .sort((a, b) => Number(b.attacks) - Number(a.attacks))
    .map(({ name, condition }) => ({ name, condition }));
}

/** Kept outside the app's state: a hit then redraws the Body panel and nothing else */
export class BodyFight {
  private state = PEACE;
  private parts: string[] = [];
  private nextId = 1;
  private quiet: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();

  readonly get = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  feedLine(line: string): void {
    const hit = parseHit(line, this.parts);
    if (!hit) return;
    const { part, word } = hit;
    const count = (this.state.hits[part]?.count ?? 0) + 1;
    const light = LIGHT_HITS.has(word);
    this.change({
      hits: { ...this.state.hits, [part]: { count, word, light, id: this.nextId++ } },
    });
    if (this.quiet) clearTimeout(this.quiet);
    this.quiet = setTimeout(() => this.change({ hits: {} }), QUIET_MS);
  }

  feedGmcp(pkg: string, data: string): void {
    if (pkg === 'Char.Body') {
      this.parts = parseBody(data)?.parts.map((p) => p.name) ?? this.parts;
    } else if (pkg === 'Char.Combat') {
      const foes = parseFoes(data);
      if (foes && JSON.stringify(foes) !== JSON.stringify(this.state.foes)) this.change({ foes });
    } else if (pkg === 'Char.Status') {
      const said = json(data)?.posture;
      if (typeof said !== 'string') return;
      const posture = said === 'standing' || !said ? null : said;
      if (posture !== this.state.posture) this.change({ posture });
    }
  }

  reset(): void {
    if (this.quiet) clearTimeout(this.quiet);
    this.quiet = null;
    this.parts = [];
    if (this.state !== PEACE) this.change(PEACE);
  }

  private change(to: Partial<BodyFightState>): void {
    this.state = { ...this.state, ...to };
    for (const listener of [...this.listeners]) listener();
  }
}
