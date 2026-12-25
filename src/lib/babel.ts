/**
 * Babel says lines in a language at an interval, to someone who answers in it.
 * On Dec 6 2026 that took Adachian from 14 to 100 in four hours: one line,
 * every 30 seconds, to a native who always answered it. All but two of the 86
 * improvements came right after an answered line, so who answers is what the
 * panel shows.
 *
 * Kept outside the app's state: a busy tavern then redraws the panel only.
 */
import type { ChatMessage } from '../types/chat';
import type { SkillRecord } from '../types/skills';

/** The count at which a language is spoken without mistakes */
export const FLUENT = 100;
/** An answer comes at once; later it is talk of their own */
const ANSWER_MS = 6000;
/** Lines without an answer after which nobody is taken to be there */
export const UNANSWERED_LINES = 4;

const PREFIX = 'language#';

export interface Language {
  /** As the game writes it: "dark_tongue" */
  id: string;
  name: string;
  count: number;
}

export const languageName = (id: string) => id.replace(/_/g, ' ');

/** The languages the character knows: those to learn (most known first), and
 *  the fluent ones */
export function knownLanguages(skills: Record<string, Pick<SkillRecord, 'count'>>) {
  const all: Language[] = Object.entries(skills)
    .filter(([skill]) => skill.startsWith(PREFIX))
    .map(([skill, { count }]) => {
      const id = skill.slice(PREFIX.length);
      return { id, name: languageName(id), count };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    learning: all.filter((l) => l.count < FLUENT).sort((a, b) => b.count - a.count),
    fluent: all.filter((l) => l.count >= FLUENT),
  };
}

export interface BabelRunState {
  /** Null: not running */
  language: string | null;
  since: number;
  improves: number;
  improvedAt: number | null;
  /** Who last answered a line */
  answer: { who: string; at: number } | null;
  /** The first line since then, and how many */
  unanswered: { since: number; lines: number } | null;
}

export const NO_RUN: BabelRunState = {
  language: null,
  since: 0,
  improves: 0,
  improvedAt: null,
  answer: null,
  unanswered: null,
};

export class BabelRun {
  private state = NO_RUN;
  private saidAt = -Infinity;
  private readonly listeners = new Set<() => void>();

  readonly get = () => this.state;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  start(language: string, now = Date.now()): void {
    this.saidAt = -Infinity;
    this.change({ ...NO_RUN, language, since: now });
  }

  stop(): void {
    if (this.state !== NO_RUN) this.change(NO_RUN);
  }

  /** Everything said around the player, their own lines too */
  hear(msg: Pick<ChatMessage, 'language' | 'isOwn' | 'sender'>, now = Date.now()): void {
    const { language, unanswered, answer } = this.state;
    if (!language || msg.language?.toLowerCase().replace(/ /g, '_') !== language) return;
    if (msg.isOwn) {
      this.saidAt = now;
      const { since, lines } = unanswered ?? { since: now, lines: 0 };
      this.change({ ...this.state, unanswered: { since, lines: lines + 1 } });
    } else if (now - this.saidAt <= ANSWER_MS) {
      // (An answer can be several lines, all in one second)
      if (!unanswered && answer?.who === msg.sender) return;
      this.change({ ...this.state, unanswered: null, answer: { who: msg.sender, at: now } });
    }
  }

  improved(skill: string, now = Date.now()): void {
    const { language, improves } = this.state;
    if (language && skill === PREFIX + language) {
      this.change({ ...this.state, improves: improves + 1, improvedAt: now });
    }
  }

  private change(to: BabelRunState): void {
    this.state = to;
    for (const listener of [...this.listeners]) listener();
  }
}
