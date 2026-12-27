/**
 * Shared trigger effects (lib/applyTriggers): what a matching trigger does to
 * the line, and that its body goes to the runner it was given.
 *
 *   npx tsx scripts/town-tests/test-apply-triggers.ts
 */
import { matchTriggers, resetTriggerCooldowns } from '../../src/lib/triggerEngine';
import { applyTriggerMatches } from '../../src/lib/applyTriggers';
import { expandInput } from '../../src/lib/aliasEngine';
import type { CommandRunner } from '../../src/lib/commandUtils';
import type { Trigger } from '../../src/types/trigger';

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  if (!ok) {
    failures++;
    console.log(`FAIL ${label}${detail ? `: ${detail}` : ''}`);
  }
}

function trigger(overrides: Partial<Trigger>): Trigger {
  return {
    id: overrides.id ?? 't1',
    pattern: 'x',
    matchMode: 'substring',
    body: '',
    bodyMode: 'commands',
    enabled: true,
    group: 'test',
    cooldownMs: 0,
    gag: false,
    highlight: null,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  } as Trigger;
}

/** A runner that records where its sends and echoes went */
function recorder(name: string, log: string[]): CommandRunner {
  const noop = () => {};
  return {
    send: async (text) => {
      log.push(`${name} send ${text}`);
    },
    echo: (text) => log.push(`${name} echo ${text}`),
    expand: (input) => expandInput(input, []).commands,
    setVar: noop,
    convert: noop,
    getVariables: () => [],
    getSkillCount: () => 0,
    findSkill: () => '',
    readFile: async () => '',
    writeFile: async () => {},
    playSound: noop,
    enableTimer: noop,
    disableTimer: noop,
    enableTrigger: noop,
    disableTrigger: noop,
    enableAlias: noop,
    disableAlias: noop,
    enableTriggerGroup: noop,
    disableTriggerGroup: noop,
    enableAliasGroup: noop,
    disableAliasGroup: noop,
    enableTimerGroup: noop,
    disableTimerGroup: noop,
    getGameTime: () => null,
    getCounter: () => null,
    getMovementMode: () => 'normal',
    setMovementMode: noop,
    isMuted: (name) => name === 'Hassan',
  } as unknown as CommandRunner;
}

const tick = () => new Promise((r) => setTimeout(r, 20));

async function main() {
  // Gag, highlight, sound and a body that answers with captures
  {
    resetTriggerCooldowns();
    const log: string[] = [];
    const sounds: (string | number)[] = [];
    const triggers = [
      trigger({
        id: 'greet',
        pattern: '^(\\w+) waves',
        matchMode: 'regex',
        body: 'wave $1;;/echo waved back',
        gag: true,
        highlight: '33',
        soundName: 'chime2',
      }),
    ];
    const line = 'Bob waves happily.';
    const { matches } = matchTriggers(line, line, triggers);
    check('regex trigger matches', matches.length === 1, String(matches.length));
    const effect = applyTriggerMatches(matches, {
      activeCharacter: null,
      runner: recorder('runner', log),
      globalScript: '',
      separator: ';;',
      playSound: (n) => sounds.push(n),
    });
    await tick();
    check('gag carried', effect.gag === true);
    check('highlight carried', effect.highlight === '33');
    check('sound played once', sounds.length === 1 && sounds[0] === 'chime2', String(sounds));
    check(
      'body went to the given runner, captures filled',
      log.includes('runner send wave Bob'),
      JSON.stringify(log)
    );
    check(
      'echo went to the given runner',
      log.includes('runner echo waved back'),
      JSON.stringify(log)
    );
  }

  // A script can leave out who is muted
  {
    resetTriggerCooldowns();
    const log: string[] = [];
    const triggers = [
      trigger({
        id: 'afk',
        pattern: '^(\\w+) says',
        matchMode: 'regex',
        bodyMode: 'script',
        body: 'if (!isMuted($1)) echo($line);',
      }),
    ];
    for (const line of ["Hassan says, 'Buy!'", "Gerold says, 'Hi'"]) {
      applyTriggerMatches(matchTriggers(line, line, triggers).matches, {
        activeCharacter: null,
        runner: recorder('runner', log),
        globalScript: '',
        separator: ';;',
        playSound: () => {},
      });
    }
    await tick();
    check('isMuted in a script', log.join() === "runner echo Gerold says, 'Hi'", log.join());
  }

  // A trigger rewrite wins over an earlier one (e.g. skill-count injection)
  {
    resetTriggerCooldowns();
    const triggers = [trigger({ id: 'rw', pattern: 'You feel', replacement: 'FELT' })];
    const line = 'You feel better.';
    const effect = applyTriggerMatches(
      matchTriggers(line, line, triggers).matches,
      {
        activeCharacter: null,
        runner: recorder('live', []),
        globalScript: '',
        separator: ';;',
        playSound: () => {},
      },
      'earlier rewrite'
    );
    check('last rewrite wins', effect.replacement === 'FELT', String(effect.replacement));
  }

  // No trigger rewrite keeps the earlier one
  {
    resetTriggerCooldowns();
    const triggers = [trigger({ id: 'hl', pattern: 'You feel', highlight: '32' })];
    const line = 'You feel better.';
    const effect = applyTriggerMatches(
      matchTriggers(line, line, triggers).matches,
      {
        activeCharacter: null,
        runner: recorder('live', []),
        globalScript: '',
        separator: ';;',
        playSound: () => {},
      },
      'earlier rewrite'
    );
    check('earlier rewrite kept', effect.replacement === 'earlier rewrite');
    check('no gag', effect.gag === false);
  }

  if (failures === 0)
    console.log('PASS — shared trigger effects (gag, rewrite, sound, body runner)');
  else process.exit(1);
}

main();
