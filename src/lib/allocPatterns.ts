import type { LimbAllocation, AllocSlot, MagicAllocation, MagicSlot } from '../types/alloc';
import {
  ALLOC_SLOTS,
  POINTS_PER_LIMB,
  SLOT_SHORT,
  MAGIC_SLOTS,
  MAGIC_POINTS,
  MAGIC_SLOT_SHORT,
} from '../types/alloc';

/** Regex for a limb name header line, e.g. "upper left hand:" or "tail:" */
const LIMB_HEADER_RE = /^(\w[\w\s]*?)\s*:\s*$/;

/** Regex for the allocation values line */
const VALUES_RE =
  /bonus:\s*(\d+)\s+daring:\s*(\d+)\s+speed:\s*(\d+)\s+aiming:\s*(\d+)\s+parry:\s*(\d+)\s+control:\s*(\d+)\s+null:\s*(\d+)/;

export interface ParsedLimb {
  limb: string;
  alloc: LimbAllocation;
  null: number;
}

export interface AllocParseResult {
  limbs: ParsedLimb[];
}

/**
 * State machine for multi-line allocation parsing.
 * Feed lines one at a time; returns parsed limbs when a non-matching line
 * arrives after accumulating at least one limb.
 *
 * Also supports a deferred flush: after the last values line, if no more
 * allocation data arrives within a short window, the accumulated data is
 * flushed via the onFlush callback.
 */
export class AllocLineParser {
  private pendingLimb: string | null = null;
  private accumulated: ParsedLimb[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private onFlush: ((result: AllocParseResult) => void) | null = null;

  /** True when the parser has seen at least one limb header or has accumulated limbs. */
  get isInBlock(): boolean {
    return this.pendingLimb !== null || this.accumulated.length > 0;
  }

  /** Register a callback for deferred (timer-based) flushes. */
  setFlushCallback(cb: (result: AllocParseResult) => void): void {
    this.onFlush = cb;
  }

  private cancelTimer(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  private startTimer(): void {
    this.cancelTimer();
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      const result = this.flush();
      if (result) {
        this.onFlush?.(result);
      }
    }, 600);
  }

  /** Feed a stripped line. Returns AllocParseResult when the block ends, else null. */
  feedLine(stripped: string): AllocParseResult | null {
    const headerMatch = LIMB_HEADER_RE.exec(stripped);
    if (headerMatch && !MAGIC_HEADER_RE.test(stripped)) {
      this.cancelTimer();
      this.pendingLimb = headerMatch[1].toLowerCase();
      return null;
    }

    if (this.pendingLimb) {
      // Tolerate empty lines between header and values (MUD may insert blank lines)
      if (stripped.trim() === '') return null;

      const valuesMatch = VALUES_RE.exec(stripped);
      if (valuesMatch) {
        this.accumulated.push({
          limb: this.pendingLimb,
          alloc: {
            bonus: parseInt(valuesMatch[1], 10),
            daring: parseInt(valuesMatch[2], 10),
            speed: parseInt(valuesMatch[3], 10),
            aiming: parseInt(valuesMatch[4], 10),
            parry: parseInt(valuesMatch[5], 10),
            control: parseInt(valuesMatch[6], 10),
          },
          null: parseInt(valuesMatch[7], 10),
        });
        this.pendingLimb = null;
        // Start a deferred flush — if no more limb headers arrive, flush after timeout
        this.startTimer();
        return null;
      }
      // Non-matching line after a header — probably end of block
      this.pendingLimb = null;
    }

    // Empty line inside allocation block — don't flush yet, restart timer
    if (stripped.trim() === '' && this.accumulated.length > 0) {
      this.startTimer();
      return null;
    }

    // Non-matching, non-empty line — flush immediately if we have data
    if (this.accumulated.length > 0) {
      this.cancelTimer();
      const result: AllocParseResult = { limbs: [...this.accumulated] };
      this.accumulated = [];
      return result;
    }

    return null;
  }

  /** Force-flush any accumulated limbs (e.g. on disconnect). */
  flush(): AllocParseResult | null {
    this.cancelTimer();
    if (this.accumulated.length > 0) {
      const result: AllocParseResult = { limbs: [...this.accumulated] };
      this.accumulated = [];
      this.pendingLimb = null;
      return result;
    }
    return null;
  }
}

/** Calculate null points for a limb allocation. */
export function calcNull(alloc: LimbAllocation): number {
  const sum = ALLOC_SLOTS.reduce((acc, slot) => acc + alloc[slot], 0);
  return Math.max(0, POINTS_PER_LIMB - sum);
}

/**
 * Build the MUD command to set a single limb's allocation.
 * Format: set combat allocation = <limb>,<slot>,<val>,...,n,300
 *
 * Slots at zero are left out: "n,300" at the end takes every point the named
 * slots do not hold, so the game empties the others (checked in the logs).
 *
 * Defensively keeps the slots within POINTS_PER_LIMB.
 * If the 6 slots already exceed the limit, they're proportionally scaled down.
 */
export function buildAllocCommand(limb: string, alloc: LimbAllocation): string {
  // Work with a safe copy — ensure 6-slot sum doesn't exceed POINTS_PER_LIMB
  const safe = { ...alloc };
  const sum = ALLOC_SLOTS.reduce((acc, s) => acc + safe[s], 0);
  if (sum > POINTS_PER_LIMB) {
    // Proportionally scale down to fit
    const scale = POINTS_PER_LIMB / sum;
    let adjusted = 0;
    for (const s of ALLOC_SLOTS) {
      safe[s] = Math.floor(safe[s] * scale);
      adjusted += safe[s];
    }
    // Distribute rounding remainder to the largest slot
    const remainder = POINTS_PER_LIMB - adjusted;
    if (remainder > 0) {
      const largest = ALLOC_SLOTS.reduce((a, b) => (safe[a] >= safe[b] ? a : b));
      safe[largest] += remainder;
    }
  }
  const parts = ALLOC_SLOTS.filter((slot) => safe[slot] > 0).map(
    (slot) => `${SLOT_SHORT[slot]},${safe[slot]}`
  );
  return `set combat allocation = ${[limb, ...parts, 'n', POINTS_PER_LIMB].join(',')}`;
}

/**
 * A parsed slot update — either absolute (p,140) or relative (p,+1 / c,-5).
 */
export interface SlotUpdate {
  slot: AllocSlot;
  value: number;
  relative: boolean;
}

export interface ParsedAllocCommand {
  limb: string;
  updates: SlotUpdate[];
  /** Ends in "n,300": the slots it does not name go to zero */
  reset: boolean;
}

/**
 * Parse an outgoing "set combat allocation = ..." command string.
 * Handles slots in any order, absolute values (p,140), and relative values (p,+1 / c,-5).
 * Handles both bare commands and "say <target> set combat allocation = ..." format.
 */
const SET_ALLOC_PREFIX_RE = /set combat allocation\s*=\s*(.+)/i;
const SHORT_TO_SLOT: Record<string, AllocSlot> = {
  b: 'bonus',
  d: 'daring',
  s: 'speed',
  a: 'aiming',
  p: 'parry',
  c: 'control',
};

export function parseAllocCommand(cmd: string): ParsedAllocCommand | null {
  const m = SET_ALLOC_PREFIX_RE.exec(cmd);
  if (!m) return null;
  const parts = m[1].split(',').map((s) => s.trim());
  // First part(s) are the limb name — ends where the first slot abbreviation appears
  const limbParts: string[] = [];
  let i = 0;
  while (
    i < parts.length &&
    !SHORT_TO_SLOT[parts[i].toLowerCase()] &&
    parts[i].toLowerCase() !== 'n'
  ) {
    limbParts.push(parts[i]);
    i++;
  }
  if (limbParts.length === 0) return null;
  const limb = limbParts.join(' ').toLowerCase();
  const updates: SlotUpdate[] = [];
  let reset = false;
  // Parse slot,value pairs — value can be "140", "+1", "-5"
  while (i < parts.length - 1) {
    const key = parts[i].toLowerCase();
    const rawVal = parts[i + 1];
    const slot = SHORT_TO_SLOT[key];
    if (slot && rawVal) {
      const relative = rawVal.startsWith('+') || rawVal.startsWith('-');
      const value = parseInt(rawVal, 10);
      if (!isNaN(value)) {
        updates.push({ slot, value, relative });
      }
    }
    // Null itself is not tracked, only that all of it pushes the rest out
    reset = key === 'n' && parseInt(rawVal, 10) >= POINTS_PER_LIMB && !/^[+-]/.test(rawVal);
    i += 2;
  }
  if (updates.length === 0 && !reset) return null;
  return { limb, updates, reset };
}

/**
 * Apply parsed slot updates to an existing allocation.
 * Absolute values replace, relative values add. Result is clamped to POINTS_PER_LIMB.
 * With `reset`, slots without an update go to zero.
 */
export function applyAllocUpdates(
  base: LimbAllocation,
  updates: SlotUpdate[],
  reset = false
): LimbAllocation {
  const result = { ...base };
  if (reset) {
    for (const s of ALLOC_SLOTS) if (!updates.some((u) => u.slot === s)) result[s] = 0;
  }
  for (const u of updates) {
    result[u.slot] = u.relative ? result[u.slot] + u.value : u.value;
    result[u.slot] = Math.max(0, result[u.slot]);
  }
  // If total exceeds the cap and all updates were relative, the MUD rejects
  // the command — return the original base unchanged.
  const sum = ALLOC_SLOTS.reduce((acc, s) => acc + result[s], 0);
  if (sum > POINTS_PER_LIMB) {
    const allRelative = updates.every((u) => u.relative);
    if (allRelative) return { ...base };
    // Absolute sets: scale down proportionally to fit
    const scale = POINTS_PER_LIMB / sum;
    let adjusted = 0;
    for (const s of ALLOC_SLOTS) {
      result[s] = Math.floor(result[s] * scale);
      adjusted += result[s];
    }
    const remainder = POINTS_PER_LIMB - adjusted;
    if (remainder > 0) {
      const largest = ALLOC_SLOTS.reduce((a, b) => (result[a] >= result[b] ? a : b));
      result[largest] += remainder;
    }
  }
  return result;
}

/** Clamp a slot value to valid range (0 to POINTS_PER_LIMB). */
export function clampSlotValue(value: number): number {
  return Math.max(0, Math.min(POINTS_PER_LIMB, Math.round(value)));
}

/** Update a single slot in a limb allocation, clamping the total to POINTS_PER_LIMB. */
export function updateSlot(
  alloc: LimbAllocation,
  slot: AllocSlot,
  newValue: number
): LimbAllocation {
  const clamped = clampSlotValue(newValue);
  const updated = { ...alloc, [slot]: clamped };
  // If total exceeds POINTS_PER_LIMB, clamp this slot back
  const sum = ALLOC_SLOTS.reduce((acc, s) => acc + updated[s], 0);
  if (sum > POINTS_PER_LIMB) {
    updated[slot] = Math.max(0, clamped - (sum - POINTS_PER_LIMB));
  }
  return updated;
}

/* ------------------------------------------------------------------ */
/*  /alloc built-in: typed limbs and slots                             */
/* ------------------------------------------------------------------ */

/** The words /alloc takes for a slot: the game's letters or the names. */
const SLOT_WORDS: Record<string, AllocSlot> = {
  ...SHORT_TO_SLOT,
  bonus: 'bonus',
  daring: 'daring',
  speed: 'speed',
  aim: 'aiming',
  aiming: 'aiming',
  parry: 'parry',
  control: 'control',
};

/** What a limb answers to besides its name: "upper left hand" is "ulh" and "ul". */
function limbShortForms(limb: string): string[] {
  const words = limb.toLowerCase().split(/\s+/).filter(Boolean);
  const initials = words.map((w) => w[0]).join('');
  const forms = [initials];
  if (words.length > 1 && words[words.length - 1] === 'hand') forms.push(initials.slice(0, -1));
  return forms;
}

/**
 * The limb a typed name means: its full name ("lower left hand") or its
 * initials, with or without the hand ("llh", "ll"). Null when nothing or more
 * than one limb matches.
 */
export function resolveLimb(typed: string, limbs: string[]): string | null {
  const t = typed.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t) return null;
  const exact = limbs.find((l) => l.toLowerCase() === t);
  if (exact) return exact;
  const short = limbs.filter((l) => limbShortForms(l).includes(t));
  return short.length === 1 ? short[0] : null;
}

export type AllocArgsResult =
  | { ok: true; limb: string; updates: SlotUpdate[] }
  | { ok: false; error: string };

/**
 * Read "/alloc <hand> <letter> <number> ..." (everything after "/alloc"),
 * e.g. "ll a 119 b 119 c 60" or "lower left hand d 78". Any of the six
 * letters, in any order; a + or - number moves the slot by that much. With
 * no letters it just names the hand. When no hands are known yet, the full
 * name is taken as typed.
 */
export function parseAllocArgs(args: string, limbs: string[]): AllocArgsResult {
  const tokens = args.trim().split(/\s+/).filter(Boolean);

  let i = 0;
  const limbWords: string[] = [];
  while (i < tokens.length && !SLOT_WORDS[tokens[i].toLowerCase()]) limbWords.push(tokens[i++]);
  if (limbWords.length === 0)
    return { ok: false, error: 'Which hand? For example: /alloc ll d 78' };
  const typed = limbWords.join(' ').toLowerCase();
  const limb = limbs.length > 0 ? resolveLimb(typed, limbs) : typed;
  if (!limb) {
    // "ll x 5": the hand was fine, the word after it is the mistake
    for (let k = limbWords.length - 1; k > 0; k--) {
      if (resolveLimb(limbWords.slice(0, k).join(' '), limbs)) {
        return { ok: false, error: `"${limbWords[k]}" is not a slot. Slots are b d s a p c` };
      }
    }
    return { ok: false, error: `No hand called "${typed}". Hands: ${limbs.join(', ')}` };
  }

  const updates: SlotUpdate[] = [];
  while (i < tokens.length) {
    const slot = SLOT_WORDS[tokens[i].toLowerCase()];
    if (!slot) {
      return { ok: false, error: `"${tokens[i]}" is not a slot. Slots are b d s a p c` };
    }
    const raw = tokens[i + 1];
    if (raw === undefined || !/^[+-]?\d+$/.test(raw)) {
      return { ok: false, error: `${slot} needs a number after it` };
    }
    updates.push({ slot, value: parseInt(raw, 10), relative: /^[+-]/.test(raw) });
    i += 2;
  }
  return { ok: true, limb, updates };
}

export type AllocChangeResult = { ok: true; alloc: LimbAllocation } | { ok: false; error: string };

/**
 * Apply typed slot changes to a limb, refusing (rather than squeezing) a
 * result the game would not take: a slot below 0 or a limb over its points.
 */
export function applyAllocChange(base: LimbAllocation, updates: SlotUpdate[]): AllocChangeResult {
  const alloc = { ...base };
  for (const u of updates) {
    const value = u.relative ? alloc[u.slot] + u.value : u.value;
    if (value < 0) return { ok: false, error: `${u.slot} would go below 0` };
    alloc[u.slot] = value;
  }
  const sum = ALLOC_SLOTS.reduce((acc, s) => acc + alloc[s], 0);
  if (sum > POINTS_PER_LIMB) {
    return { ok: false, error: `that adds up to ${sum}, and a limb only has ${POINTS_PER_LIMB}` };
  }
  return { ok: true, alloc };
}

/** One limb in short form, e.g. "d 84 s 84 a 84 (null 48)". */
export function formatLimbAlloc(alloc: LimbAllocation): string {
  const parts = ALLOC_SLOTS.filter((s) => alloc[s] > 0).map((s) => `${SLOT_SHORT[s]} ${alloc[s]}`);
  return `${parts.length > 0 ? parts.join(' ') : 'nothing set'} (null ${calcNull(alloc)})`;
}

/** True when two limbs hold the same numbers in every slot. */
export function sameLimbAlloc(a: LimbAllocation, b: LimbAllocation): boolean {
  return ALLOC_SLOTS.every((s) => a[s] === b[s]);
}

/* ------------------------------------------------------------------ */
/*  Magic allocation parsing & commands                                 */
/* ------------------------------------------------------------------ */

/** Regex for the magic affinity header line */
const MAGIC_HEADER_RE = /^elemental affinity:\s*$/i;

/** Regex for the magic values line */
const MAGIC_VALUES_RE =
  /air:\s*(\d+)\s+fire:\s*(\d+)\s+water:\s*(\d+)\s+earth:\s*(\d+)\s+arcane:\s*(\d+)/;

export interface MagicParseResult {
  alloc: MagicAllocation;
  arcane: number;
}

/**
 * Two-line magic allocation parser.
 * Feed lines one at a time. When the header is seen, the next matching line
 * produces a MagicParseResult.
 */
export class MagicLineParser {
  private awaitingValues = false;

  feedLine(stripped: string): MagicParseResult | null {
    if (MAGIC_HEADER_RE.test(stripped)) {
      this.awaitingValues = true;
      return null;
    }
    if (this.awaitingValues) {
      this.awaitingValues = false;
      const m = MAGIC_VALUES_RE.exec(stripped);
      if (m) {
        return {
          alloc: {
            air: parseInt(m[1], 10),
            fire: parseInt(m[2], 10),
            water: parseInt(m[3], 10),
            earth: parseInt(m[4], 10),
          },
          arcane: parseInt(m[5], 10),
        };
      }
    }
    return null;
  }
}

/** Calculate arcane points (auto = 100 - sum of 4 elements). */
export function calcArcane(alloc: MagicAllocation): number {
  const sum = MAGIC_SLOTS.reduce((acc, slot) => acc + alloc[slot], 0);
  return Math.max(0, MAGIC_POINTS - sum);
}

/**
 * Build the MUD command to set magic allocation.
 * Format: set magic allocation = <element>,<val>,...,n
 * Elements at zero are left out: ",n" resets them all first. One is always
 * named, as the game's help shows it.
 */
export function buildMagicAllocCommand(alloc: MagicAllocation): string {
  const safe = { ...alloc };
  const sum = MAGIC_SLOTS.reduce((acc, s) => acc + safe[s], 0);
  if (sum > MAGIC_POINTS) {
    const scale = MAGIC_POINTS / sum;
    let adjusted = 0;
    for (const s of MAGIC_SLOTS) {
      safe[s] = Math.floor(safe[s] * scale);
      adjusted += safe[s];
    }
    const remainder = MAGIC_POINTS - adjusted;
    if (remainder > 0) {
      const largest = MAGIC_SLOTS.reduce((a, b) => (safe[a] >= safe[b] ? a : b));
      safe[largest] += remainder;
    }
  }
  const used = MAGIC_SLOTS.filter((slot) => safe[slot] > 0);
  const parts = (used.length > 0 ? used : MAGIC_SLOTS.slice(0, 1)).map(
    (slot) => `${MAGIC_SLOT_SHORT[slot]},${safe[slot]}`
  );
  return `set magic allocation = ${parts.join(',')},n`;
}

/** A parsed magic slot update. */
export interface MagicSlotUpdate {
  slot: MagicSlot;
  value: number;
  relative: boolean;
}

export interface ParsedMagicAllocCommand {
  updates: MagicSlotUpdate[];
  reset: boolean;
}

const SET_MAGIC_PREFIX_RE = /set magic allocation\s*=\s*(.+)/i;
const SHORT_TO_MAGIC_SLOT: Record<string, MagicSlot> = {
  a: 'air',
  air: 'air',
  f: 'fire',
  fire: 'fire',
  w: 'water',
  water: 'water',
  e: 'earth',
  earth: 'earth',
};

/**
 * Parse an outgoing "set magic allocation = ..." command.
 * Supports: element abbreviations (a/f/w/e) or full names,
 * absolute values, relative (+/-), omitted amount (= shift all 100),
 * trailing ,n for reset-first.
 */
export function parseMagicAllocCommand(cmd: string): ParsedMagicAllocCommand | null {
  const m = SET_MAGIC_PREFIX_RE.exec(cmd);
  if (!m) return null;
  const parts = m[1].split(',').map((s) => s.trim());

  // Check for trailing ,n (reset flag)
  const reset = parts.length > 0 && parts[parts.length - 1].toLowerCase() === 'n';
  if (reset) parts.pop();

  const updates: MagicSlotUpdate[] = [];
  let i = 0;
  while (i < parts.length) {
    const key = parts[i].toLowerCase();
    const slot = SHORT_TO_MAGIC_SLOT[key];
    if (slot) {
      // Check if next part is a numeric value
      if (i + 1 < parts.length && /^[+-]?\d+$/.test(parts[i + 1])) {
        const rawVal = parts[i + 1];
        const relative = rawVal.startsWith('+') || rawVal.startsWith('-');
        const value = parseInt(rawVal, 10);
        if (!isNaN(value)) {
          updates.push({ slot, value, relative });
        }
        i += 2;
      } else {
        // No amount — shift all 100 to this element
        updates.push({ slot, value: MAGIC_POINTS, relative: false });
        i++;
      }
    } else {
      i++;
    }
  }

  if (updates.length === 0) return null;
  return { updates, reset };
}

/**
 * Apply parsed magic slot updates to a base allocation.
 * If reset is true, start from all-zero (arcane). Then apply updates.
 */
export function applyMagicAllocUpdates(
  base: MagicAllocation,
  updates: MagicSlotUpdate[],
  reset: boolean
): MagicAllocation {
  const result = reset ? { air: 0, fire: 0, water: 0, earth: 0 } : { ...base };
  for (const u of updates) {
    result[u.slot] = u.relative ? result[u.slot] + u.value : u.value;
    result[u.slot] = Math.max(0, result[u.slot]);
  }
  // If total exceeds the cap and all updates were relative (no reset),
  // the MUD rejects the command — return the original base unchanged.
  const sum = MAGIC_SLOTS.reduce((acc, s) => acc + result[s], 0);
  if (sum > MAGIC_POINTS) {
    const allRelative = !reset && updates.every((u) => u.relative);
    if (allRelative) return { ...base };
    // Absolute sets or reset: scale down proportionally to fit
    const scale = MAGIC_POINTS / sum;
    let adjusted = 0;
    for (const s of MAGIC_SLOTS) {
      result[s] = Math.floor(result[s] * scale);
      adjusted += result[s];
    }
    const remainder = MAGIC_POINTS - adjusted;
    if (remainder > 0) {
      const largest = MAGIC_SLOTS.reduce((a, b) => (result[a] >= result[b] ? a : b));
      result[largest] += remainder;
    }
  }
  return result;
}

/** Clamp a magic slot value to valid range (0 to MAGIC_POINTS). */
export function clampMagicSlotValue(value: number): number {
  return Math.max(0, Math.min(MAGIC_POINTS, Math.round(value)));
}

/** Update a single slot in a magic allocation, clamping the total to MAGIC_POINTS. */
export function updateMagicSlot(
  alloc: MagicAllocation,
  slot: MagicSlot,
  newValue: number
): MagicAllocation {
  const clamped = clampMagicSlotValue(newValue);
  const updated = { ...alloc, [slot]: clamped };
  const sum = MAGIC_SLOTS.reduce((acc, s) => acc + updated[s], 0);
  if (sum > MAGIC_POINTS) {
    updated[slot] = Math.max(0, clamped - (sum - MAGIC_POINTS));
  }
  return updated;
}
