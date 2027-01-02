/**
 * The aura a character has when it is full, said by the player with /maxaura:
 * the game only names the aura there is now. The /auto commands that wait for
 * an aura can wait for this one ("aura max"), so that it is changed in one place.
 */

import { auraPhrase, findAuraLevel, type AuraLevel } from './auraPatterns';

export interface MaxAuraConfig {
  /** Aura level key; null: never said */
  level: string | null;
}

/** What a command waits for when it follows /maxaura, in place of a level's key */
export const MAX = 'max';

const levelKey = (raw: unknown): string | null => {
  const level = typeof raw === 'string' ? findAuraLevel(raw) : null;
  return level && level.key !== 'none' ? level.key : null;
};

export const sanitizeMaxAura = (raw: Partial<MaxAuraConfig> | null | undefined): MaxAuraConfig => ({
  level: levelKey(raw?.level),
});

/** A command's saved aura: a level, the max, or null for none */
export const sanitizeAuraTarget = (raw: unknown): string | null =>
  raw === MAX ? MAX : levelKey(raw);

class MaxAura {
  private _config: MaxAuraConfig = { level: null };
  /** Callback invoked when it is set: wire to persistence. */
  onConfigChange: ((config: MaxAuraConfig) => void) | null = null;

  get level(): AuraLevel | null {
    return this._config.level ? findAuraLevel(this._config.level) : null;
  }

  /** Of the character playing, silently */
  configure(config: MaxAuraConfig): void {
    this._config = { ...config };
  }

  set(level: AuraLevel | null): void {
    this._config = { level: level?.key ?? null };
    this.onConfigChange?.(this._config);
  }
}

/** One for the program: one character plays at a time */
export const maxAura = new MaxAura();

/** The level to wait for. Null: none */
export const targetLevel = (target: string | null): AuraLevel | null =>
  target === MAX ? maxAura.level : target ? findAuraLevel(target) : null;

/** "a violet aura", "your max aura (violet)" */
export function targetWords(target: string | null): string | null {
  const level = targetLevel(target);
  if (!level) return null;
  return target === MAX ? `your max aura (${level.label.toLowerCase()})` : auraPhrase(level.label);
}
