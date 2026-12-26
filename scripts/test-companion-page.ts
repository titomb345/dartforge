/**
 * The Mobile Companion's page (src/companion) in a real headless Chrome,
 * against a stand-in for the companion server: it must play the sounds the
 * desktop reports, only once tapped, and only while its speaker is on; and
 * what is tapped and typed on it must reach the app.
 *
 *   npx tsx scripts/test-companion-page.ts
 *
 * Chrome is looked for in the usual places, or CHROME_PATH. Without one the
 * test is skipped, except on CI, where that is a failure.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PhoneButton, PhoneChatMessage, PhoneItem } from '../src/lib/companion';
import { HexMapStore } from '../src/lib/hexMap';
import { MapTeller } from '../src/lib/mapNews';
import { TownMapStore } from '../src/lib/townMap';
import { buildPage, standIn } from './companion-stand-in';

const root = join(import.meta.dirname, '..');
const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));
if (!chrome) {
  console.log('SKIP — companion page: no Chrome found (set CHROME_PATH)');
  process.exit(process.env.CI ? 1 : 0);
}

let failures = 0;
function check(label: string, ok: boolean, detail: unknown = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
}

// ── Stand-in companion server ────────────────────────────────────
// Every start() of a sound is counted, by the length of what it plays.
const HOOK = `<script>
  window.played = [];
  window.errors = [];
  var say = console.error;
  console.error = function() { errors.push([].join.call(arguments, ' ')); say.apply(console, arguments); };
  window.gains = [];
  addEventListener('error', function(e) { errors.push(e.message); });
  addEventListener('unhandledrejection', function(e) { errors.push(String(e.reason)); });
  var start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function() {
    played.push(this.buffer.length);
    return start.apply(this, arguments);
  };
  var createGain = BaseAudioContext.prototype.createGain;
  BaseAudioContext.prototype.createGain = function() {
    var node = createGain.apply(this, arguments);
    gains.push(node);
    return node;
  };
</script>`;
const chimes: Record<string, Buffer> = {
  chime1: readFileSync(join(root, 'public/chime1.wav')),
  Impsound: readFileSync(join(root, 'public/chime2.wav')),
};
const fetched: string[] = [];
let connections = 0;
/** What the page sent: commands as text, the rest as objects */
const commands: string[] = [];
const told: Record<string, unknown>[] = [];
const built = await buildPage();
const { url, send, drop, close } = await standIn({
  dir: built.dir,
  head: HOOK,
  sound: (name) => {
    fetched.push(name);
    return chimes[name] ?? null;
  },
  onConnect: () => {
    connections++;
    send({ type: 'replay', phase: 'start' });
    send({ type: 'replay', phase: 'end' });
  },
  onText: (text) => {
    if (text.startsWith('{')) told.push(JSON.parse(text));
    else commands.push(text);
  },
});
const asked = (what: object) =>
  told.filter((m) =>
    Object.entries(what).every(([k, v]) => JSON.stringify(m[k]) === JSON.stringify(v))
  );

// ── Chrome, driven over its debugging port ───────────────────────
const profile = mkdtempSync(join(tmpdir(), 'dartforge-companion-'));
const browser = spawn(
  chrome,
  [
    ...['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`],
    ...['--no-first-run', '--mute-audio', 'about:blank'],
    // Phones wait for a tap; GitHub's runners don't allow Chrome's sandbox
    '--autoplay-policy=document-user-activation-required',
    ...(process.env.CI ? ['--no-sandbox'] : []),
  ],
  { stdio: 'ignore' }
);

async function until<T>(
  what: string,
  get: () => T | Promise<T>,
  ms = 15_000
): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const got = await get();
    if (got) return got as NonNullable<T>;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

try {
  const portFile = join(profile, 'DevToolsActivePort');
  const port = await until(
    'Chrome',
    () => {
      try {
        return readFileSync(portFile, 'utf8').split('\n')[0];
      } catch {
        return '';
      }
    },
    30_000
  );
  const tab = await until('a tab', async () => {
    const tabs = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as {
      type: string;
      webSocketDebuggerUrl: string;
    }[];
    return tabs.find((t) => t.type === 'page');
  });
  const cdp = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((done) => cdp.addEventListener('open', done));
  let nextId = 0;
  const waiting = new Map<number, (result: Record<string, unknown>) => void>();
  cdp.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data));
    waiting.get(m.id)?.(m.result ?? {});
    waiting.delete(m.id);
  });
  const call = (method: string, params = {}) =>
    new Promise<Record<string, unknown>>((done) => {
      waiting.set(++nextId, done);
      cdp.send(JSON.stringify({ id: nextId, method, params }));
    });
  const run = async <T>(expression: string) =>
    ((await call('Runtime.evaluate', { expression, returnByValue: true })).result as { value: T })
      ?.value;
  /** A real touch (Chrome adds the click), which is what lets a page make sound */
  const tap = async (selector: string) => {
    const at = await run<{ x: number; y: number }>(
      `(function(r) { return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })(document.querySelector('${selector}').getBoundingClientRect())`
    );
    await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const played = () => run<number>('played.length');
  const speaker = () => run<string>(`document.getElementById('sound-btn').title`);
  /** Sent in order on one socket: once the clock shows, all before it is in */
  let hour = 0;
  const settle = async () => {
    const text = `settled ${++hour}`;
    send({ type: 'status', connected: true });
    send({ type: 'output', data: `${text}\r\n` });
    await until('the page', () =>
      run<boolean>(`document.getElementById('output').textContent.includes('${text}')`)
    );
  };
  const sound = async (name: string) => {
    await new Promise((r) => setTimeout(r, 120)); // past the burst guard
    send({ type: 'sound', name });
    await settle();
  };

  await call('Page.enable');
  await call('Emulation.setTouchEmulationEnabled', { enabled: true });
  await call('Emulation.setDeviceMetricsOverride', {
    ...{ width: 360, height: 740, deviceScaleFactor: 1, mobile: true },
  });
  await call('Page.navigate', { url });
  await until('the page to connect', () => connections);
  send({ type: 'state', key: 'sounds', data: { names: ['chime1', 'Impsound'], rev: 1 } });
  await until('the sounds to be fetched', () => fetched.length >= 2);
  check('fetches the desktop sounds up front', fetched.length === 2, fetched);

  await sound('chime1');
  check('silent until tapped', (await played()) === 0);
  check('says to tap', (await speaker()) === 'Tap to start sounds', await speaker());

  await tap('#output');
  await until('audio to start', async () => (await speaker()) === 'Sounds on');
  await sound('chime1');
  await until('the chime', async () => (await played()) === 1);
  await sound('Impsound');
  await until('the custom sound', async () => (await played()) === 2);
  const lengths = await run<number[]>('played');
  check('plays each sound its own file', lengths[0] !== lengths[1], lengths);
  // (Both files are recorded at a tenth of full volume or less)
  const gains = await run<number[]>('gains.map(function(g) { return g.gain.value; })');
  check(
    'turns the quiet chimes up',
    gains.length === 2 && gains.every((g) => g > 5 && g <= 20),
    gains
  );

  await new Promise((r) => setTimeout(r, 120));
  for (let i = 0; i < 10; i++) send({ type: 'sound', name: 'chime1' });
  await settle();
  check('a burst of missed messages is not ten sounds', (await played()) < 5, await played());

  let before = await played();
  await sound('nope');
  check('an unknown sound is ignored', (await played()) === before);

  await tap('#sound-btn');
  check('speaker turns off', (await speaker()) === 'Sounds off', await speaker());
  await sound('chime1');
  check('off is silent', (await played()) === before);
  await tap('#sound-btn');
  await until('speaker back on', async () => (await speaker()) === 'Sounds on');
  await until('a chime to say so', async () => (await played()) === before + 1);
  await new Promise((r) => setTimeout(r, 120));
  await sound('chime1');
  check('on again plays', (await played()) === before + 2);

  // A sound file replaced on the desktop
  chimes.chime1 = chimes.Impsound;
  send({ type: 'state', key: 'sounds', data: { names: ['chime1', 'Impsound'], rev: 2 } });
  await until('a reload of the sounds', () => fetched.length >= 5);
  before = await played();
  await sound('chime1');
  await until('the new chime', async () => (await played()) > before);
  check('a replaced file is used', (await run<number[]>('played')).at(-1) === lengths[1]);

  // ── The rest of the page ───────────────────────────────────────
  const text = (selector: string) =>
    run<string | null>(`document.querySelector('${selector}')?.textContent ?? null`);
  const shows = (what: string, selector: string, words: string) =>
    until(what, async () => (await text(selector))?.includes(words));
  /** Marks a button by its words, so that it can be tapped */
  const tapWords = async (words: string, inside = 'body') => {
    await until(`"${words}"`, () =>
      run<boolean>(`(function() {
        document.querySelectorAll('[data-tapped]').forEach(function(b) { b.removeAttribute('data-tapped'); });
        var found = [].concat.apply([], Array.from(document.querySelectorAll(${JSON.stringify(inside)})).map(function(p) {
          return Array.from(p.querySelectorAll('button'));
        })).find(function(b) {
          return b.textContent.trim() === ${JSON.stringify(words)} || b.getAttribute('aria-label') === ${JSON.stringify(words)};
        });
        if (found) found.setAttribute('data-tapped', '');
        return !!found;
      })()`)
    );
    await tap('[data-tapped]');
  };
  const type = (words: string) => call('Input.insertText', { text: words });
  const key = async (name: string, code: number) => {
    const press = { key: name, code: name, windowsVirtualKeyCode: code };
    await call('Input.dispatchKeyEvent', { type: 'keyDown', ...press, text: '\r' });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', ...press });
  };
  const size = (width: number, height: number) =>
    call('Emulation.setDeviceMetricsOverride', {
      ...{ width, height, deviceScaleFactor: 1, mobile: true },
    });
  const line = () => run<string>(`document.getElementById('cmd-input').value`);

  for (const width of [320, 360, 411]) {
    await size(width, 740);
    await settle();
    check(
      `everything on the bar can be reached at ${width}`,
      await run<boolean>(
        `document.documentElement.scrollWidth <= innerWidth && Array.from(document.querySelectorAll('#bar button')).every(function(b) { var r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width >= 32 && r.height >= 40; })`
      )
    );
  }

  await tap('#cmd-input');
  await type('look');
  await key('Enter', 13);
  await until('a typed command', () => commands.includes('look'));
  check('the line is empty after sending', (await line()) === '');
  await tapWords('NE', '#pad');
  await until('a step from the pad', () => commands.includes('ne'));

  const quickButton: PhoneButton = {
    ...{ id: 'q1', label: 'Rest', parts: null, color: '#ffffff' },
    ...{ enabled: true, toggle: false, on: false },
  };
  send({
    type: 'state',
    key: 'quickbuttons',
    data: [quickButton],
  });
  await tapWords('Rest', '#quickbtns');
  await until('a quick button', () => asked({ type: 'quickbutton', id: 'q1' }).length === 1);

  // Unfolding the phone in the middle of a word
  await type('say hel');
  await size(851, 790);
  await settle();
  check('unfolding keeps what is typed', (await line()) === 'say hel', await line());
  check('and the game', (await text('#output'))!.includes('settled 1'));
  check(
    'the map and the chat come beside it',
    !!(await run(
      '!!document.querySelector("[data-panel=map]") && !!document.querySelector("[data-panel=chat]")'
    ))
  );
  await until('the ask for the map', () => asked({ do: 'show', what: 'map', on: true }).length);
  await size(411, 840);
  await settle();
  check('folding too', (await line()) === 'say hel');
  await run(`document.getElementById('cmd-input').value = ''`);

  // The game asks for a password, and the connection drops halfway through it
  const input = (passwordMode: boolean, atPrompt = passwordMode) =>
    send({ type: 'state', key: 'input', data: { passwordMode, atPrompt } });
  const kind = () => run<string>(`document.getElementById('cmd-input').type`);
  const pad = async (code: string, digit: string) => {
    const press = { key: digit, code, text: digit, windowsVirtualKeyCode: 96 + Number(digit) };
    await call('Input.dispatchKeyEvent', { type: 'keyDown', ...press });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', ...press });
  };
  input(true);
  await until('a password field', async () => (await kind()) === 'password');
  await run(`document.getElementById('cmd-input').focus()`);
  // (Before the changed field is drawn, Chrome leaves the cursor in front of
  // what is typed: a few thousandths of a second, too short for a person)
  await run(
    `new Promise(function(done) { requestAnimationFrame(function() { requestAnimationFrame(function() { done(1); }); }); })`
  );
  await type('hunt');
  await pad('Numpad8', '8');
  check('the number pad types digits there', (await line()) === 'hunt8', await line());
  check('and walks nowhere', !commands.includes('n'));
  input(false);
  await until('a plain field', async () => (await kind()) === 'text');
  check('half a password does not turn readable', (await line()) === '');
  await pad('Numpad8', '8');
  await until('the number pad to walk again', () => commands.includes('n'));

  // A color that goes on in the next piece
  send({ type: 'output', data: '\x1b[31mred one ' });
  send({ type: 'output', data: 'red two\x1b[0m plain\r\n' });
  await settle();
  const colorOf = (words: string) =>
    run<string>(
      `Array.from(document.querySelectorAll('#output span')).filter(function(s) { return s.textContent.indexOf('${words}') >= 0; }).map(function(s) { return s.className; })[0]`
    );
  check(
    'a color goes on in the next piece of text',
    (await colorOf('red two')) === (await colorOf('red one')) && !(await colorOf('plain')),
    [await colorOf('red one'), await colorOf('red two'), await colorOf('plain')]
  );

  // Chat
  const said = (id: number, sender: string, message: string): PhoneChatMessage => ({
    ...{ id, type: 'tell', sender, message, raw: '', at: Date.now() + id, color: '#ffffff' },
    ...{ isOwn: false, directed: true },
  });
  const rules = {
    filters: { say: true, shout: true, ooc: true, tell: true, sz: true },
    ...{ hideOwn: false, muted: ['Nimit'], hiddenLanguages: [], me: 'mazorn', hour12: true },
  };
  send({ type: 'news', key: 'chat', data: { whole: true, messages: [], rules } });
  send({
    type: 'news',
    key: 'chat',
    data: { whole: false, messages: [said(1, 'Zorp', 'hello'), said(2, 'Nimit', 'buy!')], rules },
  });
  await shows('a tell on the bar', '#bar', 'Chat1');
  check('someone muted does not count', !(await text('#bar'))!.includes('Chat2'));
  await tapWords('Chat1', '#bar');
  await shows('the tell itself', '[data-panel=chat]', 'hello');
  check('nor shows', !(await text('[data-panel=chat]'))!.includes('buy!'));
  await until('the count to go', async () => !(await text('#bar'))!.includes('Chat1'));

  // The map: tap a hex, go there
  const hexes = new HexMapStore();
  for (let q = -8; q <= 8; q++) for (let r = -8; r <= 8; r++) hexes.paint(0, q, r, 'farmland', 1);
  const teller = new MapTeller();
  const place = {
    ...{ currentPos: { island: 0, q: 0, r: 0 }, cellCount: 289, visitedCount: 1, islandCount: 1 },
    ...{ lost: false, indoors: false, walking: null, town: null, townCount: 0, townLost: false },
    ...{ townActive: false, townWalking: null, traveling: null },
  };
  await tapWords('Map', '#bar');
  send({ type: 'news', key: 'map', data: teller.tell(hexes, new TownMapStore(), true) });
  send({ type: 'news', key: 'place', data: place });
  await until('the map', () => run('!!document.querySelector("[data-panel=map] canvas")'));
  await settle();
  const spot = await run<{ x: number; y: number }>(
    `(function(r) { return { x: r.x + r.width / 2 - 90, y: r.y + r.height / 2 }; })(document.querySelector('[data-panel=map] canvas').getBoundingClientRect())`
  );
  await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [spot] });
  await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await tapWords('Go there', '[data-panel=map]');
  const [walk] = await until('the walk', () => {
    const asks = asked({ do: 'walkToHex' });
    return asks.length ? asks : null;
  });
  check('walks to the hex that was tapped', Number(walk.q) < 0 && walk.island === 0, walk);
  send({
    ...{ type: 'news', key: 'place' },
    data: { ...place, walking: { target: { q: 3, r: 0 }, remaining: 3, path: [] } },
  });
  await tapWords('Stop 3 left', '[data-panel=map]');
  await until('the walk to be stopped', () => asked({ do: 'stopWalk' }).length);
  send({ type: 'news', key: 'place', data: { ...place, stoppedWalk: { label: 'Gilmore' } } });
  await tapWords('Go on to Gilmore', '[data-panel=map]');
  await until('the walk goes on', () => asked({ do: 'resumeWalk' }).length);
  send({ type: 'news', key: 'place', data: place });
  hexes.paint(0, 9, 0, 'hills', 2);
  teller.tell(hexes, new TownMapStore(), false);
  hexes.paint(0, 10, 0, 'hills', 2);
  send({ type: 'news', key: 'map', data: teller.tell(hexes, new TownMapStore(), false) });
  await until('missed news of the map is asked for', () => asked({ do: 'wholeMap' }).length);

  // Triggers
  const trigger: PhoneItem = {
    ...{ kind: 'trigger', id: 't1', scope: 'global', name: 'Eat', pattern: 'You are hungry' },
    ...{ matchMode: 'substring', body: 'eat bread', script: false, enabled: true, group: 'Food' },
    ...{ soundName: null, gag: false, multiLine: false },
  };
  await tapWords('More');
  await tapWords('Triggers', '[data-popover-menu]');
  await until('the ask for the lists', () => asked({ do: 'show', what: 'automation' }).length);
  const list = { items: [trigger], separator: ';', character: 'mazorn' };
  send({ type: 'news', key: 'automation', data: list });
  await until('the switch', () => run('!!document.querySelector("[role=switch]")'));
  await tap('[role=switch]');
  await until('the switch to be told', () => asked({ do: 'switch', id: 't1', on: false }).length);
  await tapWords('Eateat bread');
  await until('the editor', () => run('document.querySelectorAll("textarea").length === 2'));
  await tap('textarea:last-of-type');
  await run('document.querySelectorAll("textarea")[1].select()');
  await type('eat fish');
  await tapWords('Back');
  await shows('the question before leaving', 'body', 'Leave without saving?');
  await tapWords('Stay');
  await run('history.back()');
  await shows("the phone's own Back asks too", 'body', 'Leave without saving?');
  check(
    'and what was typed is there',
    await run(`document.querySelectorAll('textarea')[1].value === 'eat fish'`)
  );
  await tapWords('Stay');
  await tapWords('Save');
  const [save] = await until('the save', () => {
    const asks = asked({ do: 'save' });
    return asks.length ? asks : null;
  });
  const fields = save.fields as Record<string, unknown>;
  check('saves what was typed', save.id === 't1' && fields.body === 'eat fish', save);
  send({ type: 'news', key: 'saved', data: { n: save.n, id: null, why: 'It needs words.' } });
  await shows('why it was not saved', 'body', 'It needs words.');
  await tapWords('Save');
  await until('the second save', () => asked({ do: 'save' }).length === 2);
  const { n } = asked({ do: 'save' })[1];
  send({ type: 'news', key: 'saved', data: { n, id: 't1', why: null } });
  await until('the list again', () => run('!document.querySelector("textarea")'));
  await run('history.back()');
  await until('the lists to close', () => run('!document.querySelector("[role=switch]")'));
  check('the page is still here', await run('!!document.querySelector("#cmd-input")'));

  // The connection
  await tap('#cmd-input');
  await type('keep me');
  send({ type: 'status', connected: false });
  await until('the lamp', () =>
    run('!!document.querySelector("[aria-label=\'not in the game\']")')
  );
  const sentBefore = commands.length;
  await key('Enter', 13);
  await shows('the word that it is not in the game', '#banner', 'not in the game');
  check('nothing is lost', (await line()) === 'keep me' && commands.length === sentBefore);
  const before2 = connections;
  drop();
  await until('it to come back by itself', () => connections > before2);
  await settle();
  await sound('Impsound');
  check('sounds go on after that', (await run<number[]>('played')).at(-1) === lengths[1]);

  check('no script errors', (await run<string[]>('errors')).length === 0, await run('errors'));

  if (process.env.SCREENSHOT) {
    const shot = await call('Page.captureScreenshot');
    writeFileSync(process.env.SCREENSHOT, Buffer.from(String(shot.data), 'base64'));
  }
  cdp.close();
} catch (e) {
  check('ran to the end', false, String(e));
} finally {
  const gone = new Promise((done) => browser.once('exit', done));
  browser.kill();
  await gone;
  close();
  built.remove();
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // Chrome can hold its profile a moment longer; it is only a temp folder
  }
}
console.log(failures ? `${failures} failed` : 'PASS — companion page');
process.exit(failures ? 1 : 0);
