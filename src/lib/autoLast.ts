/** What each /auto command was last started with, per character, for "on" */

export type AutoKind = 'autocast' | 'autoinscribe' | 'autostudy';

export interface AutoLast {
  /** As it would be typed: "thh 150 bat" */
  get(kind: AutoKind): string | null;
  set(kind: AutoKind, args: string): void;
}

export function keepAutoLast(character: () => string | null): AutoLast {
  const key = (kind: AutoKind) => `dartforge:last-${kind}:${(character() ?? '').toLowerCase()}`;
  return {
    get: (kind) => {
      try {
        return localStorage.getItem(key(kind));
      } catch {
        return null;
      }
    },
    set: (kind, args) => {
      try {
        localStorage.setItem(key(kind), args);
      } catch {
        // No room or no storage: "on" says there is nothing to start again
      }
    },
  };
}
