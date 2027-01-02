/**
 * Some regexes never come to an end: in `^(\w+\s?)+$` there are millions of
 * ways to share a line among the repeats, and all of them are tried before it
 * is found not to match. That freezes the window, and a saved one does it
 * again after every start. A running match cannot be stopped, so a regex is
 * tried here first, on lines made from it that grow letter by letter: the time
 * grows with them, and is seen long before it gets out of hand.
 */

/** A match that takes this long on a line of the game would soon take forever */
const TOO_LONG_MS = 20;
/** The game's lines have 78 letters at most */
const LINE_LENGTH = 80;
/** All of the trying: one that is merely slow is let through */
const ENOUGH_MS = 300;
/** Different lines tried for each repeat */
const LINES = 32;
/** Fewer repeats one after another than this do no harm */
const MANY = 5;
/** A repeat of fewer rounds than this does no harm */
const ROUNDS = 6;

type Node =
  | { is: 'text'; text: string }
  | { is: 'class'; source: string }
  /** Takes up no room: ^, $, \b, a look ahead or behind */
  | { is: 'nothing' }
  | { is: 'back'; to: string }
  | { is: 'group'; name: string[]; inside: Node }
  | { is: 'either'; ways: Node[] }
  | { is: 'row'; parts: Node[] }
  | { is: 'repeat'; inside: Node; min: number; max: number };

/** Reads a regex that is known to be valid */
function read(pattern: string): Node {
  let at = 0;
  let groups = 0;
  const take = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = at;
    const found = re.exec(pattern);
    if (found) at = re.lastIndex;
    return found;
  };

  const either = (): Node => {
    const ways = [row()];
    while (pattern[at] === '|') {
      at++;
      ways.push(row());
    }
    return ways.length === 1 ? ways[0] : { is: 'either', ways };
  };

  const row = (): Node => {
    const parts: Node[] = [];
    while (at < pattern.length && pattern[at] !== '|' && pattern[at] !== ')') {
      const inside = one();
      const times = take(/(?:([*+?])|\{(\d+)(,?)(\d*)\})\??/y);
      if (!times) {
        parts.push(inside);
        continue;
      }
      const [, sign, from, comma, to] = times;
      const min = sign ? (sign === '+' ? 1 : 0) : Number(from);
      const max = sign ? (sign === '?' ? 1 : Infinity) : to ? Number(to) : comma ? Infinity : min;
      parts.push({ is: 'repeat', inside, min, max });
    }
    return parts.length === 1 ? parts[0] : { is: 'row', parts };
  };

  const one = (): Node => {
    const look = take(/\(\?<?[=!]/y);
    const open = look ?? take(/\((?:\?(?:<(\w+)>|[\w-]*:))?/y);
    if (open) {
      const name = look || (open[0] !== '(' && !open[1]) ? [] : [String(++groups)];
      if (open[1]) name.push(open[1]);
      const inside = either();
      at++;
      return look ? { is: 'nothing' } : { is: 'group', name, inside };
    }
    if (take(/[\^$]|\\[bB]/y)) return { is: 'nothing' };
    const set = take(/\[(?:\\.|[^\]\\])*\]|\.|\\[dDwWsS]/y);
    if (set) return { is: 'class', source: set[0] };
    const back = take(/\\(?:([1-9]\d*)|k<(\w+)>)/y);
    if (back) return { is: 'back', to: back[1] ?? back[2] };
    const code = take(/\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4}))/y);
    if (code) return { is: 'text', text: String.fromCharCode(parseInt(code[1] ?? code[2], 16)) };
    const plain = take(/\\?([^])/y)!;
    return { is: 'text', text: plain[1] };
  };

  return either();
}

const insideOf = (node: Node): Node[] =>
  node.is === 'row'
    ? node.parts
    : node.is === 'either'
      ? node.ways
      : node.is === 'group' || node.is === 'repeat'
        ? [node.inside]
        : [];

const some = (node: Node, test: (node: Node) => boolean): boolean =>
  test(node) || insideOf(node).some((n) => some(n, test));

/** Can match the same text in more than one way when it is repeated */
const varies = (node: Node): boolean =>
  some(node, (n) => n.is === 'either' || n.is === 'back' || (n.is === 'repeat' && n.min !== n.max));

const isRisky = (node: Node): boolean =>
  node.is === 'repeat' && node.max >= ROUNDS && varies(node.inside);

/** The same numbers each time: a regex is not fine today and refused tomorrow */
function dice(): (below: number) => number {
  let seed = 20_25;
  return (below) => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    return ((seed >>> 8) * below) >>> 24;
  };
}

/** Makes up lines that a regex, or its beginning, matches */
class Lines {
  private readonly roll = dice();
  /** Letters that tell the regex's classes apart */
  private readonly letters: string[];
  private readonly ofClass = new Map<string, string[]>();
  private readonly found = new Map<string, string>();

  constructor(pattern: string) {
    this.letters = [...new Set(`aZ5 .,'!-_é${pattern}`)];
  }

  one<T>(of: readonly T[]): T {
    return of[this.roll(of.length)];
  }

  letter(): string {
    return this.one(this.letters);
  }

  /** Something the node matches; `more`: with some rounds more than it needs */
  matching(node: Node, more = 0): string {
    switch (node.is) {
      case 'text':
        return node.text;
      case 'class': {
        let fit = this.ofClass.get(node.source);
        if (!fit) {
          const re = new RegExp(`^${node.source}$`, 'i');
          fit = this.letters.filter((l) => re.test(l));
          this.ofClass.set(node.source, fit);
        }
        return fit.length > 0 ? this.one(fit) : '';
      }
      case 'nothing':
        return '';
      case 'back':
        return this.found.get(node.to) ?? '';
      case 'group': {
        const text = this.matching(node.inside, more);
        for (const name of node.name) this.found.set(name, text);
        return text;
      }
      case 'either':
        return this.matching(this.one(node.ways), more);
      case 'row':
        return node.parts.map((n) => this.matching(n, more)).join('');
      case 'repeat': {
        const times = Math.min(node.min + this.roll(more + 1), node.max, LINE_LENGTH);
        return Array.from({ length: times }, () => this.matching(node.inside, more)).join('');
      }
    }
  }

  /** What comes before a node and after it. Null: it is not in there */
  around(whole: Node, node: Node): { before: string; after: string } | null {
    if (whole === node) return { before: '', after: '' };
    const parts = insideOf(whole);
    for (const [i, part] of parts.entries()) {
      const at = this.around(part, node);
      if (!at) continue;
      if (whole.is !== 'row') return at;
      return {
        before:
          parts
            .slice(0, i)
            .map((n) => this.matching(n))
            .join('') + at.before,
        after:
          at.after +
          parts
            .slice(i + 1)
            .map((n) => this.matching(n))
            .join(''),
      };
    }
    return null;
  }
}

/** Whether the time runs away as the line grows: `start`, then `again` over and over */
function runsAway(re: RegExp, start: string, again: string, end: string): boolean {
  const all = (start + again.repeat(Math.ceil(LINE_LENGTH / again.length))).slice(0, LINE_LENGTH);
  const takes = (line: string) => {
    const from = performance.now();
    re.test(line);
    return performance.now() - from;
  };
  for (let length = 1; length <= all.length; length++) {
    const line = all.slice(0, length) + end;
    // (Twice: the computer can be busy with something else for a moment)
    if (takes(line) >= TOO_LONG_MS && takes(line) >= TOO_LONG_MS) return true;
  }
  return false;
}

function tryOut(pattern: string): boolean {
  const re = new RegExp(pattern, 'i');
  const whole = read(pattern);
  const risky: Node[] = [];
  let repeats = 0;
  some(whole, (n) => {
    if (n.is === 'repeat' && n.min !== n.max) repeats++;
    if (isRisky(n)) risky.push(n);
    return false;
  });
  // Many in a row are slow by themselves
  const row = repeats >= MANY;
  if (risky.length === 0 && !row) return false;

  const lines = new Lines(pattern);
  /** What may keep the line from matching in the end */
  const ends = ['', '!', 'é', ' ', 'a', '5', 'éa', 'aé'];
  const from = performance.now();
  for (let i = 0; i < LINES; i++) {
    for (const node of [...risky, ...(row ? [null] : [])]) {
      if (performance.now() - from > ENOUGH_MS) return false;
      let around = { before: '', after: '' };
      let again = '';
      if (node) {
        around = lines.around(whole, node)!;
        const inside = (node as Extract<Node, { is: 'repeat' }>).inside;
        for (let n = i % 3; n >= 0; n--) again += lines.matching(inside, i % 4);
      } else again = lines.letter() + (i % 2 ? lines.letter() : '');
      if (!again) continue;
      const own = [`${around.after}é`, around.after.slice(0, -1), lines.letter() + lines.letter()];
      for (const end of [...ends, ...own])
        if (runsAway(re, around.before, again.slice(0, LINE_LENGTH), end)) return true;
    }
  }
  return false;
}

/** Asked for the same ones again and again: at every letter typed in an editor */
const known = new Map<string, boolean>();

/** Whether a (valid) regex can keep DartForge busy for good */
export function canFreeze(pattern: string): boolean {
  let freezes = known.get(pattern);
  if (freezes === undefined) {
    freezes = tryOut(pattern);
    if (known.size >= 2000) known.clear();
    known.set(pattern, freezes);
  }
  return freezes;
}

/** A player's regex, ready to use. Null: it is not valid, or could freeze DartForge */
export function safeRegex(pattern: string): RegExp | null {
  try {
    const re = new RegExp(pattern, 'i');
    if (!canFreeze(pattern)) return re;
    console.warn(`[Regex] Not used, since it could freeze DartForge: "${pattern}"`);
  } catch (e) {
    console.warn(`[Regex] Invalid pattern "${pattern}":`, e);
  }
  return null;
}
