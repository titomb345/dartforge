/**
 * Gag groups — predefined pattern sets that suppress annoying MUD output.
 * Ported from dartmudlet's scripts_gags.lua.
 */

export type GagGroupId =
  | 'pets'
  | 'creatures'
  | 'citizens'
  | 'trainers'
  | 'sparring'
  | 'channels'
  | 'quests';

export type GagGroupSettings = Record<GagGroupId, boolean>;

export const DEFAULT_GAG_GROUPS: GagGroupSettings = {
  pets: false,
  creatures: false,
  citizens: false,
  trainers: false,
  sparring: false,
  channels: false,
  quests: false,
};

export const GAG_GROUP_IDS: GagGroupId[] = [
  'pets',
  'creatures',
  'citizens',
  'trainers',
  'sparring',
  'channels',
  'quests',
];

export interface GagGroup {
  id: GagGroupId;
  label: string;
  description: string;
  patterns: RegExp[];
}

// ---------------------------------------------------------------------------
// Pet emotes (47 patterns)
// ---------------------------------------------------------------------------

const PET_PATTERNS: RegExp[] = [
  /^(\w+) (brays|digs|pants|rests|sleeps|snorts|spits|squeaks)\./,
  /^(\w+) stares (intently|piercingly)/,
  /^(\w+) (hops|rolls|snuffles|springs|wanders) around/,
  /^(\w+) follows (\w+) around/,
  /^(\w+) (bites|eyes|washes|watches) (\w+)\./,
  /^(\w+) (hoots|snorts|whickers|whistles) softly/,
  /^(\w+) looks for something to (eat|steal)/,
  /^(\w+) chases (her|his) tail/,
  /^(\w+) chatters (loudly|noisily)/,
  /^(\w+) licks (her|his) (paw|tail)/,
  /^(\w+) idly chews some cud/,
  /^(\w+) nibbles on some grass/,
  /^(\w+) paws at the ground with a hoof/,
  /^(\w+) fluffs up (her|his) feathers/,
  /^(\w+) wags (her|his) tail/,
  /^(\w+) squeaks (at|quietly|to)/,
  /^(\w+) (chirrups|nuzzles)/,
  /^(\w+) takes a bath/,
  /^(\w+) snorts and tosses/,
  /^(\w+) sniffs at/,
  /^(\w+) sniffs the air/,
  /^(\w+) twitches (her|his) tail/,
  /^(\w+) washes (her|his) face/,
  /^(\w+) grooms (her|his) (fur|tail)/,
  /^(\w+) looks about cautiously/,
  /^(\w+) looks around for some grass/,
  /^(\w+) curls up (and|in|with)/,
  /^(\w+) rests lazily/,
  /^(\w+) eyes (\w+) as if calculating/,
  /^(\w+) (skulks|trots) about/,
  /^(\w+) (pounces|jumps) on/,
  /^(\w+) rubs up against/,
  /^(\w+) (preens|washes) (her|him)self/,
  /^(\w+) sniffs around (for|where)/,
  /^(\w+) brays obnoxiously/,
  /^(\w+) helps (\w+) dig/,
  /^(\w+) hangs upside down/,
  /^(\w+) looks for bugs to eat/,
  /^(\w+) searches the area for something/,
  /^(\w+) wrestles with (\w+)/,
  /^(\w+) stands beside (\w+)/,
  /^(\w+) exclaims, '(H|h)ee-haw/,
  /^(\w+) pivots, looking for insects/,
  /^(\w+) croaks loudly/,
  /^(\w+) wipes (her|his) eye with (her|his) hind leg/,
];

// ---------------------------------------------------------------------------
// Wild creature emotes (33 patterns)
// ---------------------------------------------------------------------------

const CREATURE_PATTERNS: RegExp[] = [
  /^(Donkey|Horse|Rhinoceros|Zebra) (looks|grazes|nibbles|watches)/,
  /^Turtle (appears|looks|rests)/,
  /^Turtle crawls ahead/,
  /^Turtle drags itself a few/,
  /^Crab scuttles about/,
  /^Crab scuttles back and/,
  /^Crab (wiggles|cocks|scavenges|waves)/,
  /^Elephant (flaps|forages|trumpets|tosses)/,
  /^(Cat|Rat) looks at/,
  /^Cat (pokes|scratches|sniffs|washes)/,
  /^Bat (flits|lets)/,
  /^(Eagle|Hawk) (scans|circles|stares)/,
  /^Ox (bellows|chews|grazes|moos|nibbles)/,
  /^Ox asks, 'MOO/,
  /^Ostrich (squawks|pecks|nibbles|cranes|looks|eyes)/,
  /^Camel spits at/,
  /^Wolf watches/,
  /^Horse looks around/,
  /^Crow (exclaims|watches|caws|stares)/,
  /^Turkey (exclaims|looks|pecks)/,
  /^Owl scans/,
  /^(Grouse|Partridge|Pheasant) (preens|wanders)/,
  /^(Nightingale|Quail|Sparrow) pecks/,
  /^Bee glares/,
  /^Rat searches/,
  /^Rabbit (looks|pauses|scratches|twitches)/,
  /^Gerbil nibbles/,
  /^Gecko (cocks|runs)/,
  /^Lobster (cocks|wiggles|waves|scuttles|scavenges)/,
  /^Parrot (nibbles|preens|squawks)/,
  /^Peacock looks/,
  /^Squirrel digs/,
  /^Fox (slinks|watches)/,
];

// ---------------------------------------------------------------------------
// Citizen NPC chatter
// ---------------------------------------------------------------------------

const CITIZEN_VERBS =
  'blinks|bows|chuckles|fixes|flees|frowns|giggles|glares|grins|hums|looks|' +
  'nods|peers|ponders|screams|shakes|sighs|smiles|smirks|stares|stretches|' +
  'swings|twiddles|whistles|yawns|asks|exclaims|says';

function citizenRe(names: string): RegExp {
  return new RegExp(`^(${names}) (${CITIZEN_VERBS})`);
}

const CITIZEN_PATTERNS: RegExp[] = [
  // Static patterns (specific NPCs with unique actions)
  /^([\w']+) incants some mystic phrases but/,
  /^Selah (barks|yips)/,
  /^Luc (coughs|pokes|rocks|smiles|stares)/,
  /^Lumum (says|nods)/,
  /^Manaine straightens/,
  /^Charlotte (smiles|wipes)/,
  /^Charlotte exclaims in common, 'I love/,
  /^Dougal (coughs|wipes)/,
  /^Dougal asks in common, 'Are you looking for anything/,
  /^([\w']+) asks in common, 'Got anything to eat/,
  /^([\w']+) asks in common, 'Need something carried/,
  /^Rice (counts|messes|sniffs|yawns)/,
  /^Sylis (cries|sniffs|weeps)/,
  /^(Lulpox|Torcas) (stares|nudges|grins|chuckles|whispers|points)/,

  // Dynamic name groups (emotes + speaks combined)
  citizenRe(
    'Agnesina|Agneta|Agostino|Ai|Aiko|Alardus|Aldgislo|Alberea|Alegreza|Alesia|Alfgard|Alfsuind|Almaricus|Aluysio|Andrea|Andream|Anechino|Arizzo|Arnulphus|Ascelina|Auburgis|Ava|Avelina|Aya'
  ),
  citizenRe(
    'Banager|Barbo|Barbus|Bartolomeo|Baudemundus|Benevenuta|Benghi|Bertucio|Blancha|Boio|Bolezino|Borbrator|Brother|Bucello'
  ),
  citizenRe('Catarina|Caterucia|Claricia|Colette|Colleta'),
  citizenRe('Dai|Daigoro|Danieli|Dyonisius'),
  citizenRe('Edelina|Engris|Erlewino|Ermengardis|Ernulfi|Erradi|Eswar|Eustachius|Evrardus'),
  citizenRe(
    'Federico|Felle|Fiora|Flaminio|Florentia|Flos|Fokka|Folcbaldo|Francescino|Francesco|Fresbertus'
  ),
  citizenRe(
    'Gelmarus|Gerita|Gerolimo|Giacomo|Girardus|Girout|Godile|Goduuara|Gregorio|Guiburgis|Guillelmus|Gundrada'
  ),
  citizenRe(
    'Hakji|Hathaburch|Hayato|Hecelina|Heio|Helena|Heleuuit|Helloysis|Heloysis|Helyoudis|Hersendis|Hildemunde|Hodeardis'
  ),
  citizenRe('Ienobu|Itkkitk|Ivo'),
  citizenRe('Jacobus'),
  citizenRe('Kasumi|Kentaro|Kirika'),
  citizenRe(
    'Lambertus|Lancelinus|Lebewinus|Leduualdus|Leonardo|Leonius|Liuduuih|Lorenzo|Luca|Lucha|Lucia|Luciana'
  ),
  citizenRe(
    'Manteti|Maria|Martino|Matio|Meddin|Meginhild|Meginsuind|Michaleto|Micola|Mirabae|Moonoolool|Multormuh'
  ),
  citizenRe('Nami|Nasih|Nicoleto|Nodelend'),
  citizenRe('Odwinus|Oliverio|Ooll|Othilhildis'),
  citizenRe('Paolo|Pasqualina|Pencina|Pero|Petronilla|Piruza'),
  citizenRe('Raingerus|Rambaldo|Renodus|Richa|Righi|Rigi|Rikuuard|Romano|Rogerus|Ryuji'),
  citizenRe('Scabor|Scalortormut|Sedilia|Segecin|Seimei|Shinobu|Shun|Simon|Staji'),
  citizenRe(
    'Tadhild|Tarvixio|Tetmarus|Tetsu|Thadeo|Thalia|Thiadmar|Thiadulf|Thiatgif|Thomas|Thomisina|Tirna|Tor|Tsukasa|Tuscus'
  ),
  citizenRe('Uguccio|Un|Uuiduco'),
  citizenRe('Vitaliano|Vualdbrehitus|Vuendelgrimi|Vulfiardis'),
  citizenRe('Wakil|Wendelburgis|Weldelburgis|Wersuent|Wicswint|Wigmanni'),
  citizenRe('Zulian'),
];

// ---------------------------------------------------------------------------
// Trainer emotes/dialogue (7 patterns)
// ---------------------------------------------------------------------------

const TRAINER_PATTERNS: RegExp[] = [
  /^Ambrosius (dozes|examines|winks|yawns)/,
  /^Nazir (scowls|yawns|grunts|slouches)/,
  /^Nazir exclaims/,
  /^Ambrosius (exclaims|says) in (magic|common), '(Always|Trust|Open|Focus|Let|See)/,
  /^Ambrosius says in (magic|common), 'I am a master/,
  /^Ambrosius says in (magic|common), 'A closed mind/,
  /^Ambrosius says in (magic|common), 'The (Ebon|mages|true)/,
];

// ---------------------------------------------------------------------------
// Sparring partner emotes/dialogue (41 patterns)
// ---------------------------------------------------------------------------

const SPARRING_PATTERNS: RegExp[] = [
  /^(\w+) stamps a hoof/,
  /^(\w+) lashes out/,
  /^(\w+) neighs loudly/,
  /^(\w+) rears back/,
  /^(\w+) tosses (her|his) head/,
  /^(\w+) attempts to trample/,
  /^a (figure|warrior) .* (grins|yodels)/,
  /^a (figure|warrior) .* hums a battle chant/,
  /^a (figure|warrior) .* (snarls|spits) at you/,
  /^a (figure|warrior) .* sweats a little/,
  /^(Aegnor|Aloysius) (listens|peers|hums|leans)/,
  /^Hassan (asks|exclaims|ignores|says|smiles|smirks)/,
  /^Armando (paces|pats)/,
  /^Khash (grins|kicks|laughs|punches|spits)/,
  /^Ozzo (asks|exclaims)/,
  /^Pell (spins|reverses)/,
  /^Gudz says in common, 'Leave now/,
  /^Gudz exclaims in common, 'This will be/,
  /^Gudz asks in common, 'What is it with/,
  /^Gudz says in common, 'Run while you/,
  /^Gudz exclaims in common, 'Wake up/,
  /^Luthien powerfully attacks/,
  /^Luthien angrily swings/,
  /^Luthien exclaims in elvish, 'This is my home/,
  /^Luthien exclaims in elvish, 'You don't like it/,
  /^Morrigan (executes|gives|grins|kicks|punches|pushes)/,
  /^Morrigan lets out a warcry/,
  /^Pelidor exclaims in common, 'I shall have/,
  /^Pelidor says in common, 'I have a craving/,
  /^Pelidor says in common, 'I shall cut/,
  /^Pharos (grunts|stares)/,
  /^Pharos says in common, 'Heh/,
  /^(\w+) picks (her|his) nose/,
  /^([\w']+) (spits|kicks) at/,
  /^([\w']+) (growls|snarls|sneers|taunts)/,
  /^([\w']+) grins arrogantly/,
  /^([\w']+) says in southern, 'I'm going to enjoy killing/,
  /^([\w']+) asks in southern, 'Koon you feel lucky/,
  /^([\w']+) asks in southern, 'Why are you so obsessed/,
  /^Sparrow (swoops|tries)/,
  /^Bee (dives|tries|hums|stabs)/,
  /^Bat tries/,
  /^Rat jumps/,
  /^Crab snaps/,
];

// ---------------------------------------------------------------------------
// Failed channelling messages (2 patterns)
// ---------------------------------------------------------------------------

const CHANNEL_PATTERNS: RegExp[] = [/^None of the power/, /^A gossamer strand/];

// ---------------------------------------------------------------------------
// Quest narrative text (7 patterns)
// ---------------------------------------------------------------------------

const QUEST_PATTERNS: RegExp[] = [
  /^In the Commander's temple/,
  /^Seek out the Holy Island/,
  /^It waits for you in the southern/,
  /^Serve the Red Sword/,
  /^The Master of Battle has/,
  /^With the Symbol of the Commander/,
  /^Find your destiny across the/,
];

// ---------------------------------------------------------------------------
// Exported group definitions
// ---------------------------------------------------------------------------

export const GAG_GROUPS: GagGroup[] = [
  {
    id: 'pets',
    label: 'Pets',
    description: 'Pet emotes and actions',
    patterns: PET_PATTERNS,
  },
  {
    id: 'creatures',
    label: 'Creatures',
    description: 'Wild creature emotes',
    patterns: CREATURE_PATTERNS,
  },
  {
    id: 'citizens',
    label: 'Citizens',
    description: 'Town NPC chatter',
    patterns: CITIZEN_PATTERNS,
  },
  {
    id: 'trainers',
    label: 'Trainers',
    description: 'Ambrosius & Nazir',
    patterns: TRAINER_PATTERNS,
  },
  {
    id: 'sparring',
    label: 'Sparring',
    description: 'Sparring partner emotes',
    patterns: SPARRING_PATTERNS,
  },
  {
    id: 'channels',
    label: 'Channels',
    description: 'Failed channelling text',
    patterns: CHANNEL_PATTERNS,
  },
  {
    id: 'quests',
    label: 'Quests',
    description: 'Quest narrative text',
    patterns: QUEST_PATTERNS,
  },
];

// ---------------------------------------------------------------------------
// NPC gag — user-managed list of NPC names to gag speech + emotes from
// ---------------------------------------------------------------------------

/** Speech verbs — matched with the `in <language>, '...'` suffix for multi-line tracking. */
const NPC_SPEECH_VERBS = 'says|asks|exclaims';

/**
 * All NPC verbs — emotes + speech. Used for the broad single-line fallback pattern.
 * Speech verbs are included so informal speech (without `in <lang>, '...'` format)
 * is still caught even when the stricter speech pattern doesn't match.
 */
const NPC_EMOTE_VERBS =
  NPC_SPEECH_VERBS +
  '|' +
  'barks|blinks|bows|cackles|chuckles|coughs|cries|dozes|fixes|flees|frowns|giggles|' +
  'glares|grins|growls|grunts|hums|inhales|kicks|laughs|looks|messes|nods|' +
  'nudges|peers|picks|points|pokes|ponders|rocks|screams|scowls|shakes|sighs|' +
  'slobbers|slouches|smiles|smirks|snarls|sneers|sniffs|spits|stares|straightens|' +
  'stretches|swings|swipes|taunts|twiddles|wanders|waves|weeps|whistles|winks|wipes|' +
  'yawns|yips';

/**
 * Display patterns shown in the UI — not used at runtime.
 */
export const NPC_GAG_DISPLAY_PATTERNS = [
  `^<Name> (${NPC_SPEECH_VERBS})( to \\w+)? in \\w+, '...'`,
  `^<Name> (${NPC_EMOTE_VERBS})`,
];

/** Escape special regex characters in a string. */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Tracks multi-line NPC gag state. When an NPC speech line doesn't end with
 * a closing quote, subsequent continuation lines are gagged until the quote
 * is found (or a safety limit is hit).
 *
 * Caches compiled regexes per NPC name to avoid recompilation on every line.
 */
export class NpcGagTracker {
  private continuationRemaining = 0;
  /** Max continuation lines before we stop gagging (safety limit). */
  private static readonly MAX_CONTINUATION = 5;

  /** Cached regex pair per NPC name: [speechRe, emoteRe] */
  private cache = new Map<string, [RegExp, RegExp]>();

  /** Get or build the cached regex pair for a given NPC name. */
  private getPatterns(name: string): [RegExp, RegExp] {
    let pair = this.cache.get(name);
    if (!pair) {
      const escaped = escapeRe(name);
      pair = [
        new RegExp(`^${escaped} (?:${NPC_SPEECH_VERBS})(?: (?:to )?\\w+)? in \\w+, '`),
        new RegExp(`^${escaped} (?:${NPC_EMOTE_VERBS})`),
      ];
      this.cache.set(name, pair);
    }
    return pair;
  }

  /**
   * Check if a line should be gagged as NPC speech or emote.
   * Must be called once per line in order, as it tracks multi-line state.
   */
  check(cleaned: string, gaggedNpcs: string[]): boolean {
    // Currently in a multi-line continuation — gag until closing quote
    if (this.continuationRemaining > 0) {
      this.continuationRemaining--;
      if (cleaned.endsWith("'")) {
        this.continuationRemaining = 0;
      }
      return true;
    }

    if (gaggedNpcs.length === 0) return false;

    for (const name of gaggedNpcs) {
      const [speechRe, emoteRe] = this.getPatterns(name);

      // Speech pattern (multi-line aware): "Name says in lang, 'message'"
      if (speechRe.test(cleaned)) {
        if (cleaned.endsWith("'")) return true;
        this.continuationRemaining = NpcGagTracker.MAX_CONTINUATION;
        return true;
      }

      // Emote pattern (single-line): "Name blinks.", "Name looks around.", etc.
      if (emoteRe.test(cleaned)) return true;
    }
    return false;
  }

  /** Invalidate the regex cache (call when the gagged NPC list changes). */
  invalidateCache(): void {
    this.cache.clear();
  }

  /** Reset continuation state (call on disconnect/reconnect). */
  reset(): void {
    this.continuationRemaining = 0;
  }
}

// ---------------------------------------------------------------------------
// Runtime check
// ---------------------------------------------------------------------------

const PROMPT_PREFIX_RE = /^(?:> )+/;

/** Each group's patterns as one regex: a line is tested once per group, not
 *  once per pattern (none of them reads its captures) */
const GROUP_REGEXES = GAG_GROUPS.map(({ id, patterns }) => ({
  id,
  re: new RegExp(patterns.map((p) => p.source.replace(/\((?!\?)/g, '(?:')).join('|')),
}));

/** Test a stripped line against all enabled gag groups and NPC gags. */
export function shouldGagLine(
  stripped: string,
  enabled: GagGroupSettings,
  npcTracker?: NpcGagTracker,
  gaggedNpcs?: string[]
): boolean {
  const cleaned = stripped.replace(PROMPT_PREFIX_RE, '');
  if (!cleaned) return false;

  // NPC speech gag (must run every call to maintain multi-line state)
  if (npcTracker && gaggedNpcs && npcTracker.check(cleaned, gaggedNpcs)) {
    return true;
  }

  for (const { id, re } of GROUP_REGEXES) {
    if (enabled[id] && re.test(cleaned)) return true;
  }
  return false;
}
