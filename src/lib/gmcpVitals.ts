/**
 * The game's GMCP Char.Vitals message read into the status bar's readings.
 *
 * Every Char.Vitals carries all seven readings, worded as the game words
 * them elsewhere:
 *
 *   { "health": "fairly healthy",
 *     "concentration": "You're bright-eyed and bushy-tailed.",
 *     "aura": "Your aura appears to be violet.",
 *     "hunger": "not hungry", "thirst": "well slaked",
 *     "movement": "Ready for anything!",
 *     "encumbrance": "You find it easy to move." }
 *
 * So each goes through the same matcher the game's text does: the needs as
 * "You are <words>.", the rest as they stand (health by its words, unknown
 * ones too). The game's own colors don't come with them, so the levels keep
 * DartForge's; health takes the color the game's text last had (useHealth).
 */

import { matchAuraLine, type AuraMatch } from './auraPatterns';
import { matchConcentrationLine, type ConcentrationMatch } from './concentrationPatterns';
import { matchEncumbranceLine, type EncumbranceMatch } from './encumbrancePatterns';
import { healthFromWords, type HealthMatch } from './healthPatterns';
import { matchMovementLine, type MovementMatch } from './movementPatterns';
import { matchNeedsLine, type NeedLevel } from './needsPatterns';

export interface GmcpVitals {
  health?: HealthMatch;
  concentration?: ConcentrationMatch;
  aura?: AuraMatch;
  hunger?: NeedLevel;
  thirst?: NeedLevel;
  movement?: MovementMatch;
  encumbrance?: EncumbranceMatch;
}

/** The readings in a Char.Vitals message's data; null when it isn't JSON */
export function parseGmcpVitals(data: string): GmcpVitals | null {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const field = (key: string): string | null => {
    const value = (raw as Record<string, unknown>)[key];
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  };

  const out: GmcpVitals = {};
  const health = field('health');
  if (health) out.health = healthFromWords(health);
  const concentration = field('concentration');
  if (concentration) out.concentration = matchConcentrationLine(concentration) ?? undefined;
  const aura = field('aura');
  if (aura) out.aura = matchAuraLine(aura) ?? undefined;
  const hunger = field('hunger');
  if (hunger) out.hunger = matchNeedsLine(`You are ${hunger}.`)?.hunger;
  const thirst = field('thirst');
  if (thirst) out.thirst = matchNeedsLine(`You are ${thirst}.`)?.thirst;
  const movement = field('movement');
  if (movement) out.movement = matchMovementLine(movement) ?? undefined;
  const encumbrance = field('encumbrance');
  if (encumbrance) out.encumbrance = matchEncumbranceLine(encumbrance) ?? undefined;
  return out;
}
