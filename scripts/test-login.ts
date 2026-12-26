/**
 * Logging in, with the real useMudConnection against a pretend game: who is
 * playing, what the saved password answers, and output the network cuts in two.
 *
 * Usage: npx tsx scripts/test-login.ts
 */
import { parseHTML } from 'linkedom';
const { window } = parseHTML('<!doctype html><html><body><div id="r"></div></body></html>');
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { useMudConnection } = await import('../src/hooks/useMudConnection');
type Handlers = Parameters<import('../src/lib/transport').MudTransport['connect']>[0];

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const wait = (ms: number) => act(async () => new Promise<void>((r) => setTimeout(r, ms)));

async function session(auto?: { name: string; password: string }) {
  let game!: Handlers;
  let hook!: ReturnType<typeof useMudConnection>;
  const sent: string[] = [];
  const named: string[] = [];
  let logins = 0;
  const term = {
    ...{ cols: 80, rows: 24, options: {}, clear() {}, scrollToBottom() {} },
    write: (_: string, done?: () => void) => done?.(),
    buffer: { active: { cursorX: 0, viewportY: 0, baseY: 0 } },
  };
  const transport = {
    connect: async (handlers: Handlers) => {
      game = handlers;
      return () => {};
    },
    sendCommand: async (command: string) => void sent.push(command),
    getStatus: async () => ({ connected: false, message: '' }),
  };
  const refs = [
    { current: term },
    { current: false },
    { current: auto && { enabled: true, ...auto } },
  ];
  const App = () => {
    hook = useMudConnection(
      refs[0] as never,
      refs[1] as never,
      transport as never,
      undefined,
      (name, late) => void named.push(late ? `${name}, late` : name),
      undefined,
      () => void logins++,
      refs[2] as never
    );
    return null;
  };
  const root = createRoot(window.document.createElement('div') as unknown as HTMLElement);
  await act(async () => root.render(createElement(App)));
  const status = (connected: boolean) =>
    act(async () => game.onStatus({ connected, message: '' } as never));
  await status(true);
  return {
    sent,
    named,
    logins: () => logins,
    status,
    says: async (data: string) => {
      await act(async () => game.onOutput({ data, ga: true } as never));
      if (auto) await wait(130);
    },
    tells: (name: string) =>
      act(async () =>
        game.onGmcp({
          package: 'Char.Base',
          data: JSON.stringify({ name, race: 'human' }),
        } as never)
      ),
    types: (text: string) => act(async () => void (await hook.sendCommand(text))),
    hidden: () => hook.passwordMode,
    end: () => act(async () => root.unmount()),
  };
}
const NAME = 'Character Name or Email: ';
const IN = 'Running under version 3.6\r\n';

// --- who is playing ----------------------------------------------------------
{
  const s = await session();
  await s.says(NAME);
  await s.types('birch');
  await s.says('Password: ');
  await s.types('secret');
  same(s.named, [], 'nobody is in yet');
  await s.says(IN);
  await s.tells('Birch');
  same(s.named, ['birch'], 'a name typed is the character');
  await s.end();
}
{
  const s = await session();
  await s.says(NAME);
  await s.types('someone@example.org');
  await s.says('Password: ');
  await s.types('secret');
  await s.types('2');
  await s.says(IN);
  same(s.named, [], 'an email address names nobody');
  await s.tells('Birch');
  await s.tells('Birch');
  same(s.named, ['Birch, late'], 'the game does, once');
  await s.end();
}
{
  const s = await session();
  await s.says(NAME);
  await s.types('show skills parry');
  await s.says(`Invalid characters in name:show skills parry\r\n${NAME}`);
  await s.types('birch');
  await s.says(IN);
  same(s.named, ['birch'], 'a stray command is no name');
  await s.end();
}

// --- the saved password --------------------------------------------------------
{
  const s = await session({ name: 'Birch', password: 'old' });
  await s.says(NAME);
  await s.says('Password: ');
  same(s.sent, ['Birch', 'old'], 'logs in by itself');
  await s.says(`Wrong password!\r\n${NAME}`);
  await s.types('Birch');
  await s.says('Password: ');
  same(s.sent, ['Birch', 'old', 'Birch'], 'refused: the next password is typed by hand');
  same(s.hidden(), true, 'and hidden');
  await s.types('new');
  await s.says(IN);
  same([s.sent.at(-1), s.named, s.logins()], ['new', ['Birch'], 1], 'which logs in');
  await s.status(false);
  await s.status(true);
  await s.says(NAME);
  await s.says('Password: ');
  same(s.sent.slice(-2), ['Birch', 'old'], 'a new connection tries the saved one again');
  await s.end();
}

// --- cut in two by the network ---------------------------------------------------
{
  const s = await session();
  await s.says('Character Na');
  await s.says('me or Email: ');
  await s.types('birch');
  await s.says('Pass');
  await s.says('word: ');
  same(s.hidden(), true, 'a password prompt in two pieces still hides it');
  await s.types('secret');
  await s.says('Welcome\r\nRunning under ver');
  await s.says('sion 3.6\r\nMore text\r\n');
  same([s.named, s.logins()], [['birch'], 1], 'and the login line is seen');
  await s.says('Even more\r\n');
  same(s.logins(), 1, 'once');
  await s.end();
}

console.log(`${checks - failures}/${checks} login checks passed`);
process.exit(failures ? 1 : 0);
