/**
 * The built-ins the beta tab may run (dispatchSessionFreeCommand): /door and
 * friends send through whatever connection the context hands them, and the
 * automation commands are refused so they never touch the live tab's loops.
 *
 *   npx tsx scripts/town-tests/test-session-free-commands.ts
 */
import { dispatchSessionFreeCommand, type BuiltinContext } from '../../src/lib/builtinCommands';

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  if (!ok) {
    failures++;
    console.log(`FAIL ${label}${detail ? `: ${detail}` : ''}`);
  }
}

async function main() {
  const sent: string[] = [];
  const written: string[] = [];
  const send = async (cmd: string) => {
    sent.push(cmd);
  };
  // Only what these handlers read; the rest would throw if touched
  const ctx = {
    writeToTerm: (t: string) => written.push(t),
    sendCommand: send,
    sendCommandViaRef: async () => send,
    sendReleased: send,
    movementMode: () => 'normal',
    appSettings: { doorKeys: 2 },
    mergedVariables: () => [],
    setVar: () => {},
    deleteVariableByName: () => false,
  } as unknown as BuiltinContext;

  check('/door handled', await dispatchSessionFreeCommand('/door n', ctx));
  check('/door sent its sequence', sent.length > 1, JSON.stringify(sent));
  check('/door steps north', sent.includes('n'), JSON.stringify(sent));

  sent.length = 0;
  check('/levels handled', await dispatchSessionFreeCommand('/levels', ctx));
  check('/levels only prints', sent.length === 0 && written.length > 0);

  for (const cmd of ['/autocast fireball', '/autoconc', '/block', '/counter', '/announce on']) {
    sent.length = 0;
    check(`${cmd} refused`, !(await dispatchSessionFreeCommand(cmd, ctx)));
    check(`${cmd} sent nothing`, sent.length === 0);
  }
  check('plain text refused', !(await dispatchSessionFreeCommand('look', ctx)));

  if (failures === 0) console.log('PASS — beta-safe built-ins (/door sends, automation refused)');
  else process.exit(1);
}

main();
