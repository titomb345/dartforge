/**
 * Rivers, cliffs and bridges along a hex's sides, as its description names
 * them. Standing on a hex, the description lists every such side of it.
 */

import { parseDirection, type Direction } from './hexUtils';

/** Kinds of per-edge overlay marks a hex side can carry */
export type EdgeKind = 'river' | 'cliff' | 'bridge';
export const EDGE_KINDS: readonly EdgeKind[] = ['river', 'cliff', 'bridge'];

// Direction lists run until the sentence's period: "southeast, and south",
// "northeast, southeast, and south". Tokenizing + parseDirection filtering
// drops "and" and any stray words.
const RIVER_DESC_RE = /\brivers?(?: with an? [a-z ]{1,30}?)? to the ([a-z, ]+)/gi;
const CLIFF_DESC_RE = /\bcliffs? to the ([a-z, ]+)/gi;
const BRIDGE_DESC_RE = /\brivers? with an? [a-z ]{0,20}?bridge to the ([a-z, ]+)/gi;

function parseEdgeDirections(description: string, re: RegExp): Direction[] {
  const dirs: Direction[] = [];
  for (const m of description.matchAll(re)) {
    for (const word of m[1].split(/[^a-z]+/i)) {
      const dir = parseDirection(word);
      if (dir && !dirs.includes(dir)) dirs.push(dir);
    }
  }
  return dirs;
}

/**
 * Extract river directions from a wilderness description. Handles crossing
 * modifiers and multiple river sentences, e.g.
 *   "There is a swift river to the southeast, and south." → [se, s]
 *   "There is a swift river to the north.  There is a swift river with a
 *    fjord to the northwest." → [n, nw]
 *   "...river with a stone bridge to the northeast." → [ne]
 */
export function parseRiverDirections(description: string): Direction[] {
  return parseEdgeDirections(description, RIVER_DESC_RE);
}

/**
 * Extract cliff directions, e.g. "There is a cliff to the northeast,
 * southeast, and south." → [ne, se, s]
 */
export function parseCliffDirections(description: string): Direction[] {
  return parseEdgeDirections(description, CLIFF_DESC_RE);
}

/**
 * Extract BRIDGED river directions — "There is a swift river with a stone
 * bridge to the northeast." → [ne]. A bridge is a zero-concentration
 * crossing over the river edge.
 */
export function parseBridgeDirections(description: string): Direction[] {
  return parseEdgeDirections(description, BRIDGE_DESC_RE);
}

/** The sides of the hex a description gives this kind of edge */
export function describedEdges(kind: EdgeKind, description: string): Direction[] {
  if (kind === 'river') return parseRiverDirections(description);
  return kind === 'cliff' ? parseCliffDirections(description) : parseBridgeDirections(description);
}
