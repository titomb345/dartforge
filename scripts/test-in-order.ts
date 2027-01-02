/**
 * Commands reach the game in the order they were sent, whatever each call takes, and
 * what waits at a lost connection never goes to the next one.
 * Run: npx tsx scripts/test-in-order.ts
 */
import { InOrder } from '../src/lib/inOrder';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

const line = new InOrder();
const arrived: string[] = [];
const send = (command: string, ms: number) =>
  line.run(async () => {
    await pause(ms);
    arrived.push(command);
    return command;
  });

const answers = await Promise.all([
  send('take pearl from pouch', 20),
  send('discharge pearl', 0),
  send('put pearl in pouch', 5),
]);
same(arrived, ['take pearl from pouch', 'discharge pearl', 'put pearl in pouch'], 'in order');
same(answers, arrived, 'each gets its own answer');

const failed = line.run(async () => {
  throw new Error('no');
});
const after = send('look', 0);
same(await failed.catch((e: Error) => e.message), 'no', 'a failure is told to the one who asked');
same(await after, 'look', 'and the next goes out all the same');

arrived.length = 0;
const underWay = send('first', 20);
const waiting = send('second', 0);
await pause(5);
line.drop();
const fresh = send('name', 0);
same(
  await waiting.catch((e: Error) => e.message),
  'Not connected',
  'what waits is dropped with the connection'
);
await Promise.all([underWay, fresh]);
same(arrived.includes('second'), false, 'and is never sent');
same(arrived[0], 'name', 'the new connection waits for nothing of the old one');

console.log(
  failures
    ? `${failures} of ${checks} order checks failed`
    : `${checks}/${checks} order checks passed`
);
process.exit(failures ? 1 : 0);
