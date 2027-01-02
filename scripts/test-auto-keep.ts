/** The /auto commands go on after a reconnect, unless the character quit (useAutoKeep, autoKeep.ts) */
import { mock } from 'node:test';
import { parseHTML } from 'linkedom';

const stored = new Map<string, string>();
const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
    removeItem: (k: string) => void stored.delete(k),
  },
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { useAutoKeep } = await import('../src/hooks/useAutoKeep');
const { dispatchBuiltinCommand } = await import('../src/lib/builtinCommands');
const { ActionBlocker } = await import('../src/lib/actionBlocker');
const { AutoInscriber } = await import('../src/lib/autoInscriber');
const { AutoCaster } = await import('../src/lib/autoCaster');
const { AutoConc } = await import('../src/lib/autoConc');
const { AutoStudy } = await import('../src/lib/autoStudy');
const { AutoRefresh } = await import('../src/lib/autoRefresh');
const { AutoPowercast, sanitizePowercastConfig } = await import('../src/lib/autoPowercast');
const { AutoChannel, sanitizeChannelConfig } = await import('../src/lib/autoChannel');
const { keepAutoLast } = await import('../src/lib/autoLast');
const { matchConcentrationLine } = await import('../src/lib/concentrationPatterns');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const BRIGHT = "You're bright-eyed and bushy-tailed.";
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000_000 });

/** DartForge as it was just started: nothing runs */
function client() {
  let sent: string[] = [];
  let said = '';
  const send = async (cmd: string) => void sent.push(cmd);
  const engines = {
    '/autoinscribe': new AutoInscriber(),
    '/autocast': new AutoCaster(),
    '/autoconc': new AutoConc(),
    '/autostudy': new AutoStudy(),
    '/autorefresh': new AutoRefresh(),
    '/autopowercast': new AutoPowercast(),
    '/autochannel': new AutoChannel(),
  };
  engines['/autochannel'].configure(sanitizeChannelConfig({ item: 'pearl', power: 33 }));
  engines['/autopowercast'].configure(sanitizePowercastConfig({ item: 'orb', channelCount: 5 }));
  let conc: ReturnType<typeof matchConcentrationLine> = null;
  const ctx = {
    ...{ writeToTerm: (t: string) => void (said += t), sendCommand: send },
    ...{ sendCommandViaRef: async () => send, actionBlocker: new ActionBlocker() },
    ...{ actionBlockingEnabled: () => false },
    appSettings: { autoConcAction: '', updateAutoConcAction: () => {} },
    ...{ autoCaster: engines['/autocast'], autoInscriber: engines['/autoinscribe'] },
    ...{ autoConc: engines['/autoconc'], autoStudy: engines['/autostudy'] },
    ...{ autoRefresh: engines['/autorefresh'], autoPowercast: engines['/autopowercast'] },
    ...{ autoChannel: engines['/autochannel'], autoLast: keepAutoLast(() => 'Jane') },
    skillData: () => ({ skills: { 'spell casting': { count: 5 } } }),
    vitals: () => ({ conc: conc?.level ?? null, aura: null }),
    expandAndExecute: send,
  } as unknown as Parameters<typeof dispatchBuiltinCommand>[1];

  const stillIn = { current: false };
  const run = (command: string) => dispatchBuiltinCommand(command, ctx);
  const say = (text: string) => void (said += `[${text}]`);
  let noteSent: (command: string) => void = () => {};
  function App({ character }: { character: string | null }) {
    noteSent = useAutoKeep({ character, engines, stillIn, run, say });
    return null;
  }
  const root = createRoot(window.document.getElementById('root')!);
  let character: string | null = null;
  const draw = () => act(async () => root.render(h(App, { character })));
  const wait = (ms: number) =>
    act(async () => {
      mock.timers.tick(ms);
      for (let i = 0; i < 20; i++) await Promise.resolve();
    });
  return {
    engines,
    wait,
    running: () =>
      Object.entries(engines)
        .filter(([, e]) => e.getState().active)
        .map(([command]) => command),
    sent: () => sent.splice(0),
    said: () => said,
    async line(text: string) {
      conc = matchConcentrationLine(text) ?? conc;
      for (const e of Object.values(engines)) e.processServerLine(text);
      await draw();
    },
    async type(command: string) {
      await run(command);
      await draw();
    },
    async login(as: string, resumed: boolean) {
      stillIn.current = resumed;
      character = as;
      await draw();
      await wait(3_000);
      await draw();
    },
    async lose() {
      character = null;
      await draw();
      for (const e of Object.values(engines)) e.reset();
      conc = null;
      await draw();
    },
    async quit() {
      noteSent('quit');
      await this.lose();
    },
    close: () => act(async () => root.unmount()),
  };
}

// A lost connection
let c = client();
await c.login('Jane', false);
await c.type('/autochannel on');
same(c.sent(), ['channel 33 pearl'], 'it channels');
await c.lose();
same(c.running(), [], 'it stops without a connection');
await c.wait(120_000);
same(c.sent(), [], 'and sends nothing');
await c.login('Jane', true);
same(c.running(), ['/autochannel'], 'back in: it goes on');
same(c.sent(), ['channel 33 pearl'], 'and channels again');
same(c.said().includes('[Going on after the reconnect: /autochannel]'), true, 'it says so');

// DartForge closed and started again, hours later, the character still in
await c.close();
await c.wait(5 * 60 * 60_000);
c = client();
await c.login('Jane', true);
same(c.running(), ['/autochannel'], 'closed and started again: it goes on');

// Another character has nothing of it, and it waits for Jane
await c.lose();
await c.login('John', false);
same(c.running(), [], "John does not go on with Jane's");
await c.lose();
await c.login('Jane', true);
same(c.running(), ['/autochannel'], 'Jane does');

// Turned off by hand, it stays off
await c.type('/autochannel off');
await c.lose();
await c.login('Jane', true);
same(c.running(), [], 'turned off: it stays off');

// Quit
await c.type('/autochannel on');
await c.quit();
await c.login('Jane', false);
same(c.running(), [], 'after a quit nothing goes on');

// The game went down: a login of its own, soon after or long after
await c.type('/autochannel on');
await c.lose();
await c.wait(10 * 60_000);
await c.login('Jane', false);
same(c.running(), ['/autochannel'], 'the game was down for ten minutes: it goes on');
await c.wait(3 * 60 * 60_000);
await c.lose();
await c.wait(10 * 60_000);
await c.login('Jane', false);
same(c.running(), ['/autochannel'], 'the same after it ran for hours');
await c.lose();
await c.wait(2 * 60 * 60_000);
await c.login('Jane', false);
same(c.running(), [], 'two hours later it does not');
await c.type('/autochannel off');

// Powercasting goes on with what is stored
await c.type('/autopowercast on');
await c.wait(5_000);
await c.line(BRIGHT);
await c.line('You channel power to orb.');
await c.wait(5_000);
await c.line('You channel power to orb.');
c.sent();
await c.lose();
await c.login('Jane', true);
same(c.sent(), ['conc'], 'powercast: it looks at the concentration first');
same(c.engines['/autopowercast'].getState().channelsDone, 2, 'two channels are stored still');
await c.line(BRIGHT);
await c.wait(5_000);
same(c.sent(), ['channel 1 orb'], 'and goes on with the third');
await c.type('/autopowercast pause');
await c.lose();
await c.login('Jane', true);
await c.line(BRIGHT);
await c.wait(20_000);
same(c.engines['/autopowercast'].getState().paused, true, 'paused, it stays paused');
same(
  c.sent().filter((s) => s.startsWith('channel')),
  [],
  'and channels nothing'
);
await c.type('/autopowercast off');

// Weight that was taken out is still to be put back, and studies are counted on
await c.type('/autocast thh 50');
await c.type('/autocast batch 1 1 0');
for (let i = 0; i < 2; i++) {
  await c.line(BRIGHT);
  await c.line('You finish practicing.');
  await c.line('You think you would have succeeded.');
}
await c.type('/autostudy lg 0 3');
await c.line('You study the book.');
await c.line('You finish studying the book.');
await c.lose();
await c.login('Jane', true);
const cast = c.engines['/autocast'].getState();
same([cast.power, cast.carriedWeight, cast.cycleCount], [50, 20, 2], 'autocast knows its weight');
const study = c.engines['/autostudy'].getState();
same([study.cycleCount, study.times], [1, 3], 'one study of three is done');

await c.close();
console.log(failures ? `${failures} of ${checks} FAILED` : `PASS: ${checks} checks`);
process.exit(failures ? 1 : 0);
