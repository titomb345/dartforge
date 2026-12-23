/**
 * Getting room numbers going again after a resumed login
 * (src/lib/gmcpRestart.ts): its steps, when it stops, when it tells the
 * player.
 *
 * Usage: npx tsx scripts/test-gmcp-restart.ts
 */
import { mock } from 'node:test';
import { GmcpRestart, GMCP_STEP_WAIT_MS } from '../src/lib/gmcpRestart';

let failed = 0;
function check(what: string, cond: boolean) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}`);
  if (!cond) failed = 1;
}

mock.timers.enable({ apis: ['setTimeout'] });
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const step = async () => {
  mock.timers.tick(GMCP_STEP_WAIT_MS);
  await flush();
};

function setup(agreed = true) {
  const did: string[] = [];
  const told: string[] = [];
  const r = new GmcpRestart({
    agreed: async () => agreed,
    send: async (m) => void did.push(m.split(' ')[0]),
    hello: async () => void did.push('hello'),
    renegotiate: async () => void did.push('renegotiate'),
    log: () => {},
    notify: (t) => told.push(t),
  });
  return { r, did, told };
}

async function main() {
  {
    const { r, did } = setup();
    r.start();
    r.received('Room.Info');
    await step();
    check('updates come by themselves: nothing sent', did.length === 0);
  }
  {
    const { r, did, told } = setup();
    r.start();
    r.received('Comm.Channel.Text');
    await step();
    check('chat alone: step 1', did.join() === 'Core.Supports.Remove,hello');
    r.received('Char.Vitals');
    await step();
    check('step 1 worked: no step 2', did.length === 2 && told.length === 0);
  }
  {
    const { r, did, told } = setup();
    r.start();
    await step();
    await step();
    check('then step 2', did[2] === 'renegotiate' && did.length === 3);
    r.sent('n');
    await step();
    await step();
    check('standing still: not a word', told.length === 0);
    for (const c of ['n', 'e', 'say hi', 'south', 'w']) r.sent(c);
    check('the last move may still be answered', told.length === 0);
    await step();
    check('moved with nothing coming in: told', told.length === 1);
    r.sent('n');
    await step();
    check('told once', told.length === 1);
  }
  {
    const { r, did } = setup();
    r.start();
    r.stop();
    await step();
    check('disconnected: nothing sent', did.length === 0);
  }
  {
    const { r, did } = setup(false);
    r.start();
    await step();
    await step();
    check('the game refused GMCP: nothing sent', did.length === 0);
  }
  process.exit(failed);
}
void main();
