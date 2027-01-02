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
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PhoneButton, PhoneChatMessage, PhoneItem, PhoneRunning } from '../src/lib/companion';
import { HexMapStore } from '../src/lib/hexMap';
import { MapTeller } from '../src/lib/mapNews';
import { TownMapStore } from '../src/lib/townMap';
import { parseTownExits } from '../src/lib/townParser';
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
  // Fingers, until the test takes a mouse
  window.finger = new EventTarget();
  finger.matches = false;
  var realMedia = window.matchMedia.bind(window);
  window.matchMedia = function(q) { return q === '(pointer: fine)' ? finger : realMedia(q); };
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
let address = '';
/** What a page is told of the text when it connects */
let replay: { run?: string; goesOn?: boolean; text?: object[] } = {};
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
  onConnect: (asked) => {
    connections++;
    address = asked;
    const { text = [], ...start } = replay;
    send({ type: 'replay', phase: 'start', ...start });
    for (const m of text) send({ type: 'output', ...m });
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
    (
      (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }))
        .result as { value: T }
    )?.value;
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
    // (And what fits itself to a new size has done so)
    await run(
      `new Promise(function(done) { requestAnimationFrame(function() { setTimeout(done); }); })`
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

  // (Phones have a wider letter than Windows)
  const letters = (font: string) =>
    run(
      `(document.getElementById('wide') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'wide' }))).textContent = ${JSON.stringify(font && `#bar * { font-family: ${font} !important; }`)}`
    );
  for (const [width, font] of [
    [320, "'Courier New', monospace"],
    [360, "'Courier New', monospace"],
    [320, ''],
    [360, ''],
    [411, ''],
  ] as const) {
    await letters(font);
    await size(width, 740);
    await settle();
    check(
      `everything on the bar can be reached at ${width}${font && ' with wide letters'}`,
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
  const helps = () =>
    run<string>(
      `['autocomplete', 'autocorrect'].map(function(a) { return document.getElementById('cmd-input').getAttribute(a); }).join()`
    );
  check('the phone may suggest and correct words', (await helps()) === 'on,on', await helps());
  // With suggestions a word stays open until it is picked or sent
  const compose = (text: string) =>
    call('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  await compose('smile');
  await tap('#send-btn');
  await until('a word sent while still open', () => commands.includes('smile'));
  check('nothing of it stays', (await line()) === '', await line());
  await type(' bow ');
  await tap('#send-btn');
  await until('a picked word without its spaces', () => commands.includes('bow'));
  await compose('no');
  await compose('nod');
  await key('Enter', 13);
  await until('the next one', () => commands.includes('nod'));
  check('nor of that one', (await line()) === '', await line());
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

  // What runs by itself, and stopping it
  const thing = (id: string, name: string, more: Partial<PhoneRunning> = {}): PhoneRunning => ({
    ...{ id, name, about: `${name}: all about it`, color: '#f472b6', scheduled: false },
    ...{ detail: '', count: 0, leftMs: null, act: 'Stop', actWords: `Stop ${name}` },
    ...more,
  });
  const running = async (...data: PhoneRunning[]) => {
    send({ type: 'state', key: 'running', data });
    await settle();
  };
  const isThere = (selector: string) =>
    run<boolean>(`!!document.querySelector(${JSON.stringify(selector)})`);
  check('nothing runs: no button', !(await isThere('#running-btn')));
  const who = thing('who', 'who', { scheduled: true, detail: '5m', leftMs: 65_000 });
  await running(who);
  check('only a clock: how many', (await text('#running-btn')) === '1', await text('#running-btn'));
  const powercast = thing('powercast', 'Autopowercast', { detail: '3/13', count: 5 });
  await running(who, powercast);
  check(
    'one thing: where it is',
    (await text('#running-btn')) === '3/13',
    await text('#running-btn')
  );
  await running(who, powercast, thing('inscriber', 'Autoinscribe', { count: 2 }));
  check('two: how many', (await text('#running-btn')) === '2', await text('#running-btn'));
  const many = Array.from({ length: 12 }, (_, i) => ({ ...quickButton, id: `m${i}` }));
  send({ type: 'state', key: 'quickbuttons', data: many });
  for (const width of [320, 360, 411]) {
    await size(width, 740);
    await settle();
    check(
      `it stays in reach beside many quick buttons at ${width}`,
      await run<boolean>(
        `(function(r) { return document.documentElement.scrollWidth <= innerWidth && r.right <= innerWidth && r.width >= 34 && r.height >= 34; })(document.getElementById('running-btn').getBoundingClientRect())`
      )
    );
  }
  // What does not fit is behind one button
  const seen = () =>
    run<number>(
      `Array.from(document.querySelectorAll('#quickbtns > button:not(#quick-more)')).filter(function(b) { return b.offsetWidth > 0; }).length`
    );
  check(
    'quick buttons that fit are whole, the rest are counted',
    (await seen()) > 0 &&
      (await text('#quick-more')) === `+${12 - (await seen())}` &&
      (await run<boolean>(
        `(function(r) { return r.scrollWidth <= r.clientWidth; })(document.getElementById('quickbtns'))`
      ))
  );
  await tap('#quick-more');
  await until('the rest', () => isThere('#quick-rest'));
  await tap('#quick-rest button:last-child');
  await until('the last of them', () => asked({ type: 'quickbutton', id: 'm11' }).length === 1);
  await until('the rest to close', async () => !(await isThere('#quick-rest')));
  await size(851, 790);
  await settle();
  await until('one line of them on a tablet', () =>
    run<boolean>(
      `Array.from(document.querySelectorAll('#quickbtns > button')).filter(function(b) { return b.offsetWidth > 0; }).every(function(b, i, all) { return b.offsetTop === all[0].offsetTop; })`
    )
  );
  check(
    'and there too the rest are counted',
    (await seen()) < 12 && (await text('#quick-more')) === `+${12 - (await seen())}`,
    `${await seen()} ${await text('#quick-more')}`
  );
  await size(1536, 730);
  await settle();
  await until('all of them on a laptop', async () => (await seen()) === 12);
  await size(411, 740);
  await settle();
  await tap('#cmd-input');
  await type('half a');
  await tap('#running-btn');
  await until('the list', () => isThere('#running'));
  check(
    'what was started comes first',
    JSON.stringify(
      await run(
        `Array.from(document.querySelectorAll('[data-running]')).map(function(e) { return e.dataset.running; })`
      )
    ) === '["powercast","inscriber","who"]'
  );
  check('a clock counts down', /1:0\d/.test((await text('[data-running=who]')) ?? ''));
  check(
    'every button can be hit',
    await run<boolean>(
      `Array.from(document.querySelectorAll('#running button')).every(function(b) { var r = b.getBoundingClientRect(); return r.height >= 40 && r.width >= 60 && r.right <= innerWidth && r.top >= 0; })`
    )
  );
  const stopsAsked = () => asked({ do: 'running', id: 'powercast' }).length;
  await tapWords('Stop Autopowercast', '#running');
  await until('the ask to stop it', stopsAsked);
  await tap('[data-running=powercast] button');
  await settle();
  check('a second tap in a hurry asks nothing', stopsAsked() === 1);
  await running(who);
  check('it is gone from the list', !(await isThere('[data-running=powercast]')));
  await running();
  check('nothing left: the list closes', !(await isThere('#running')));
  check(
    'and the line is as it was',
    (await line()) === 'half a' && (await run('document.activeElement.id')) === 'cmd-input'
  );
  await run(`document.getElementById('cmd-input').value = ''`);
  send({ type: 'state', key: 'quickbuttons', data: [quickButton] });

  // Unfolding the phone in the middle of a word
  await type('say hel');
  await size(851, 790);
  await settle();
  check('unfolding keeps what is typed', (await line()) === 'say hel', await line());
  check('and the game', (await text('#output'))!.includes('settled 1'));
  // (The page hears of its new size a moment later)
  await until('the map and the chat to come beside it', () =>
    run<boolean>(
      '!!document.querySelector("[data-panel=map]") && !!document.querySelector("[data-panel=chat]")'
    )
  );
  await until('the ask for the map', () => asked({ do: 'show', what: 'map', on: true }).length);
  await size(411, 840);
  await settle();
  check('folding too', (await line()) === 'say hel');
  await run(`document.getElementById('cmd-input').value = ''`);

  // The game asks for a password, and the connection drops halfway through it
  const input = (passwordMode: boolean, atPrompt = passwordMode) =>
    send({ type: 'state', key: 'input', data: { passwordMode, atPrompt } });
  // (The command line itself may never turn into one: phone keyboards would take it for
  // a password until the page is reloaded, without swiping or corrections)
  const kind = () =>
    run<string>(
      `Array.from(document.querySelectorAll('#cmd-input, #cmd-password')).filter(function(f) { return f.offsetWidth > 0; }).map(function(f) { return f.type; }).join()`
    );
  const secret = () => run<string>(`document.getElementById('cmd-password').value`);
  const focused = () => run<string>('document.activeElement.id');
  await run(`document.getElementById('cmd-input').focus()`);
  await type('hu');
  const pad = async (code: string, digit: string) => {
    const press = { key: digit, code, text: digit, windowsVirtualKeyCode: 96 + Number(digit) };
    await call('Input.dispatchKeyEvent', { type: 'keyDown', ...press });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', ...press });
  };
  input(true);
  await until('a password field', async () => (await kind()) === 'password');
  check('the cursor is in it', (await focused()) === 'cmd-password', await focused());
  check('the line stays a line', await run(`document.getElementById('cmd-input').type === 'text'`));
  await run(
    `new Promise(function(done) { requestAnimationFrame(function() { setTimeout(function() { done(1); }, 100); }); })`
  );
  await type('nt');
  await pad('Numpad8', '8');
  check('the number pad types digits there', (await secret()) === 'hunt8', await secret());
  check('nothing of it is on the line', (await line()) === '');
  check('and walks nowhere', !commands.includes('n'));
  input(false);
  await until('a plain field', async () => (await kind()) === 'text');
  check('half a password does not turn readable', (await line()) === '' && !(await secret()));
  check('and the cursor is back on the line', (await focused()) === 'cmd-input', await focused());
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

  // The text is laid out in blocks of a few lines: nobody may see where they meet
  const added = Array.from({ length: 200 }, (_, i) => (i % 7 === 3 ? '' : `line ${i} of it`));
  const whole = `${added.join('\r\n')}\r\n`;
  for (let from = 0; from < whole.length; from += 137)
    // (In pieces that end anywhere but between the two characters of a line's end)
    send({ type: 'output', data: whole.slice(from, from + 137).replace(/\r/g, '') });
  await settle();
  check(
    'every line is there once and in its place',
    (await text('#output'))!.includes(`\n${added.join('\n')}\nsettled`)
  );
  const blocks = await run<number[]>(
    `Array.from(document.getElementById('output').children).map(function(b) { return b.textContent.split('\\n').length - 1; })`
  );
  check('no block grows long', blocks.length > 6 && Math.max(...blocks) <= 30, blocks);
  check(
    'a line is as high as any other wherever a block ends',
    await run<boolean>(`(function() {
      var tall = Array.from(document.getElementById('output').children).slice(1, -1).map(function(b) { return b.offsetHeight / (b.textContent.split('\\n').length - 1); });
      return tall.length > 4 && tall.every(function(h) { return Math.abs(h - tall[0]) < 0.6; });
    })()`)
  );
  check(
    'copied, it has no other lines than the game sent',
    await run<boolean>(
      `(function() { var s = getSelection(); s.selectAllChildren(document.getElementById('output')); var t = String(s); s.removeAllRanges(); return t.indexOf(${JSON.stringify(added.slice(4).join('\n'))}) > 0; })()`
    )
  );

  // The quick buttons are measured when they are drawn: not for a change elsewhere
  send({ type: 'state', key: 'quickbuttons', data: many });
  await running(who);
  await run(`(function() {
    window.measured = 0;
    new MutationObserver(function(all) { measured += all.length; }).observe(document.getElementById('quickbtns'), { attributes: true, subtree: true });
  })()`);
  for (const label of ['steady', 'winded'])
    send({
      type: 'vitals',
      readouts: [{ key: 'movement', label, color: '#fff', danger: false, severity: 1 }],
    });
  await settle();
  check('a vital leaves the quick buttons alone', (await run('measured')) === 0);
  check('and is shown', await isThere('[aria-label="movement: winded"]'));
  // A phone has no room for the words of all: a tap opens them, another closes them
  send({
    type: 'vitals',
    readouts: ['health', 'concentration', 'hunger', 'thirst', 'encumbrance'].map((name, i) => ({
      ...{ key: name, label: `somewhat bad ${name}`, color: '#fff', danger: false },
      ...{ severity: i, small: true, hidden: name === 'hunger' },
    })),
  });
  await settle();
  const worded = () =>
    run<number>(
      `Array.from(document.querySelectorAll('[data-words]')).filter(function(w) { var r = w.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth; }).length`
    );
  check('not all have their words', (await worded()) < 5, await worded());
  await tap('#vitals button');
  check('a tap shows the words of all', (await worded()) === 5, await worded());
  check(
    'an outline for the one whose lines are hidden',
    (await run('document.querySelectorAll("#vitals [data-filled=false]").length')) === 1
  );
  await tap('#vitals-open');
  check('and back', (await worded()) < 5, await worded());
  send({ type: 'state', key: 'quickbuttons', data: [quickButton] });
  await running();

  // Chat
  const said = (id: number, sender: string, message: string): PhoneChatMessage => ({
    ...{ id, type: 'tell', sender, message, raw: '', at: Date.now() + id, color: '#ffffff' },
    ...{ isOwn: false, directed: true },
  });
  const rules = {
    filters: { say: true, shout: true, ooc: true, tell: true, sz: true },
    ...{ hideOwn: false, muted: ['Nimit'], hiddenLanguages: [], me: 'tester', hour12: true },
  };
  send({ type: 'news', key: 'chat', data: { whole: true, messages: [], rules } });
  send({
    type: 'news',
    key: 'chat',
    data: { whole: false, messages: [said(1, 'Zeke', 'hello'), said(2, 'Nimit', 'buy!')], rules },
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
    look: { terrainArt: true, fog: false, roomLabels: true },
  };
  await tapWords('Map', '#bar');
  send({ type: 'news', key: 'map', data: teller.tell(hexes, new TownMapStore(), true) });
  send({ type: 'news', key: 'place', data: place });
  await until('the map', () => run('!!document.querySelector("[data-panel=map] canvas")'));
  await settle();
  // Closed and opened again: it has the map still, and says how new it is
  await tapWords('Map', '#bar');
  await until('the map to close', () => run('!document.querySelector("[data-panel=map]")'));
  const showsBefore = asked({ do: 'show', what: 'map', on: true }).length;
  await tapWords('Map', '#bar');
  await until('the map at once', () => run('!!document.querySelector("[data-panel=map] canvas")'));
  const again = await until('the ask for what is new', () =>
    asked({ do: 'show', what: 'map', on: true }).at(showsBefore)
  );
  check('it asks only for what changed since', again.have === teller.last, again);
  await settle();
  // It is drawn as the computer's map is set to be
  const drawing = () =>
    run<string>('document.querySelector("[data-panel=map] canvas").toDataURL()');
  const looks = [await drawing()];
  for (const look of [
    { ...place.look, terrainArt: false },
    { ...place.look, terrainArt: false, fog: true },
  ]) {
    send({ type: 'news', key: 'place', data: { ...place, look } });
    const last = looks[looks.length - 1];
    looks.push(
      await until(`the map to change with ${JSON.stringify(look)}`, async () => {
        const now = await drawing();
        return now !== last && now;
      })
    );
  }
  check('terrain pictures and fog follow the settings', new Set(looks).size === 3);
  send({ type: 'news', key: 'place', data: place });
  await until('and back', async () => (await drawing()) === looks[0]);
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

  // Over the whole page, and out of it with its button and the phone's Back
  const covers = () =>
    run<boolean>(
      `(function() { var m = document.querySelector('[data-full]'); if (!m) return false; var r = m.getBoundingClientRect(); return r.left === 0 && r.top === 0 && r.width === innerWidth && r.height === innerHeight && m.contains(document.elementFromPoint(innerWidth / 2, innerHeight - 20)); })()`
    );
  await tapWords('Full screen map', '[data-panel=map]');
  await until('the map over the page', covers);
  await tapWords('Leave full screen', '[data-panel=map]');
  await until('the page again', () => run('!document.querySelector("[data-full]")'));
  await settle();
  await tapWords('Full screen map', '[data-panel=map]');
  await until('the map over the page again', covers);
  await settle();
  await run('history.back()');
  await until('Back leaves it', () => run('!document.querySelector("[data-full]")'));
  check('and not the page', await run('!!document.querySelector("[data-panel=map] canvas")'));

  // In a town: the hex beside its gate is tapped, looked at, and gone to
  const towns = new TownMapStore();
  const alder = towns.createTown('Alder');
  const gateText = { name: 'East Gate', descFirst: 'A gate.', desc: 'A gate.' };
  const gate = towns.addRoom(
    alder,
    { ...gateText, exits: parseTownExits('There are exits: east.') },
    0,
    0,
    0,
    0
  );
  alder.anchors['0:2,1'] = gate.id;
  alder.ways = [{ hex: '0:2,1', roomId: gate.id, out: { cmd: 'e', n: 3 } }];
  const inTown = {
    ...{
      id: alder.id,
      name: 'Alder',
      roomId: gate.id,
      roomName: 'East Gate',
      floor: 0,
      roomCount: 1,
    },
  };
  send({ type: 'news', key: 'map', data: teller.tell(hexes, towns, true) });
  send({
    ...{ type: 'news', key: 'place' },
    data: { ...place, indoors: true, town: inTown, townCount: 1, townActive: true },
  });
  await until('the town', async () => (await text('[data-panel=map]'))!.includes('East Gate'));
  await settle();
  const tapAt = async (dx: number) => {
    // (Anew each time: the map is shorter once something is picked)
    const gateSpot = await run<{ x: number; y: number }>(
      `(function(r) { return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })(document.querySelector('[data-panel=map] canvas').getBoundingClientRect())`
    );
    const at = { x: gateSpot.x + dx, y: gateSpot.y };
    await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle();
  };
  await tapAt(0);
  await until('the way outside is offered at the room', async () =>
    (await text('[data-panel=map]'))!.includes('World map')
  );
  await tapAt(27);
  await until('the hex beside it', async () =>
    (await text('[data-panel=map]'))!.includes('Outside Alder')
  );
  await tapWords('World map', '[data-panel=map]');
  await settle();
  check('the world map shows it', !(await text('[data-panel=map]'))!.includes('Outside Alder'));
  const walksBefore = asked({ do: 'walkToHex' }).length;
  await tapWords('Go there', '[data-panel=map]');
  const walks = await until('the walk outside', () => {
    const asks = asked({ do: 'walkToHex' });
    return asks.length > walksBefore ? asks : null;
  });
  const outside = walks[walks.length - 1];
  check('goes to the hex outside', outside.q === 2 && outside.r === 1, outside);
  send({ type: 'news', key: 'map', data: teller.tell(hexes, new TownMapStore(), true) });
  send({ type: 'news', key: 'place', data: place });
  await settle();

  hexes.paint(0, 9, 0, 'hills', 2);
  teller.tell(hexes, new TownMapStore(), false);
  hexes.paint(0, 10, 0, 'hills', 2);
  send({ type: 'news', key: 'map', data: teller.tell(hexes, new TownMapStore(), false) });
  await until('missed news of the map is asked for', () => asked({ do: 'wholeMap' }).length);

  // The search lists the favorites first, each with a button to go there
  await tapWords('Search the towns', '[data-panel=map]');
  const search = await until('the ask for the favorites', () =>
    asked({ do: 'search', text: '' }).at(-1)
  );
  const hit = {
    ...{
      kind: 'room',
      townId: 4,
      townName: 'Alder',
      name: 'My bedchamber',
      gameName: 'Bedchamber',
    },
    ...{ icon: 'star', roomIds: [7], floor: 0, boxes: [] },
    distance: { portals: 0, hexes: 12, rooms: 3 },
  };
  const here = {
    ...hit,
    name: 'My shop',
    roomIds: [8],
    distance: { portals: 0, hexes: 0, rooms: 0 },
  };
  const favorites = { hits: [hit, here], more: 0, located: true };
  send({ type: 'news', key: 'search', data: { n: search.n, result: favorites } });
  await shows('a favorite', '[data-panel=map]', 'My bedchamber');
  check(
    'no way to go where one is already',
    (await run<number>(
      `Array.from(document.querySelectorAll('[data-panel=map] button')).filter(function(b) { return b.textContent === 'Go'; }).length`
    )) === 1
  );
  await tapWords('Go', '[data-panel=map]');
  await until('the trip to it', () => asked({ do: 'walkToRoom', townId: 4, roomId: 7 }).length);
  await until('the map again', async () => !(await text('[data-panel=map]'))!.includes('My shop'));

  // On a laptop: all four panels around the game, and a keyboard
  const panels = () =>
    run<string>(
      `Array.from(document.querySelectorAll('[data-panel]')).filter(function(p) { return p.offsetWidth > 0; }).map(function(p) { return p.dataset.panel; }).sort().join(' ')`
    );
  const mouse = (on: boolean) =>
    run(`finger.matches = ${on}; finger.dispatchEvent(new Event('change'))`);
  await run(`document.getElementById('cmd-input').value = 'say hel'`);
  await mouse(true);
  await size(1536, 730);
  await until('all four panels', async () => (await panels()) === 'chat counters map who');
  await settle();
  check('a larger window keeps what is typed', (await line()) === 'say hel', await line());
  check(
    'the game lies between them, wide enough for its lines',
    await run<boolean>(`(function() {
      var at = function(s) { return document.querySelector(s).getBoundingClientRect(); };
      var game = at('#output');
      return game.width >= 680 && at('[data-panel=map]').right <= game.left && at('[data-panel=chat]').left >= game.right && document.documentElement.scrollWidth <= innerWidth;
    })()`)
  );
  check(
    'no buttons that stand in for keys',
    !(await isThere('#send-btn')) && !(await isThere('#pad-toggle')) && !(await isThere('#pad'))
  );
  await tapWords('Counters', '#bar');
  await until('one put away', async () => (await panels()) === 'chat map who');
  await tapWords('Counters', '#bar');
  await until('and back', async () => (await panels()) === 'chat counters map who');
  // (The narrowest page that has both sides)
  await size(1280, 720);
  await settle();
  await until('all four at 1280', async () => (await panels()) === 'chat counters map who');
  check(
    'the lines fit there too',
    (await run<number>(`document.getElementById('output').clientWidth`)) >= 676,
    await run(`document.getElementById('output').clientWidth`)
  );
  await size(1536, 730);
  await settle();

  const press = async (name: string, keyCode: number, letter?: string) => {
    const what = { key: name, code: letter ? `Key${name.toUpperCase()}` : name };
    const at = { ...what, windowsVirtualKeyCode: keyCode };
    await call('Input.dispatchKeyEvent', {
      type: 'keyDown',
      ...at,
      ...(letter && { text: letter }),
    });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', ...at });
  };
  send({ type: 'state', key: 'macros', data: [{ id: 'mac1', key: 'f2' }] });
  await settle();
  await press('F2', 113);
  await until("a macro's key", () => asked({ do: 'macro', id: 'mac1' }).length === 1);
  await press('F3', 114);
  input(true);
  await until('a password field', async () => (await kind()) === 'password');
  await press('F2', 113);
  await settle();
  check('no other key, and none at a password', asked({ do: 'macro' }).length === 1);
  input(false);
  await until('a plain field', async () => (await kind()) === 'text');
  await run(`document.getElementById('cmd-input').value = ''; document.activeElement.blur()`);
  await press('x', 88, 'x');
  check('letters typed nowhere go on the line', (await line()) === 'x', await line());
  await run(`document.getElementById('cmd-input').value = ''`);
  await tapWords('Search the chat', '[data-panel=chat]');
  await until('the search', () => run("document.activeElement.matches('[data-panel=chat] input')"));
  await press('x', 88, 'x');
  check('those typed in a search do not', (await line()) === '');
  await run('document.activeElement.blur()');

  // A tell while the player is in another tab
  const title = () => run<string>('document.title');
  check('the name of the page', (await title()) === 'DartForge', await title());
  await run(`document.hasFocus = function() { return false; }; dispatchEvent(new Event('blur'))`);
  send({
    ...{ type: 'news', key: 'chat' },
    data: {
      whole: false,
      messages: [{ ...said(3, 'Zeke', 'are you there'), at: Date.now() + 60_000 }],
      rules,
    },
  });
  await until('the tab to tell of it', async () => (await title()) === '(1) DartForge');
  await run(`document.hasFocus = function() { return true; }; dispatchEvent(new Event('focus'))`);
  await until('and to forget it', async () => (await title()) === 'DartForge');
  await mouse(false);
  await size(411, 840);
  await settle();

  // Triggers
  const trigger: PhoneItem = {
    ...{ kind: 'trigger', id: 't1', scope: 'global', name: 'Eat', pattern: 'You are hungry' },
    ...{ matchMode: 'substring', body: 'eat bread', script: false, enabled: true, group: 'Food' },
    ...{ soundName: null, gag: false, multiLine: false },
  };
  await tapWords('More');
  await tapWords('Triggers', '[data-popover-menu]');
  await until('the ask for the lists', () => asked({ do: 'show', what: 'automation' }).length);
  const list = { items: [trigger], separator: ';', character: 'tester' };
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

  // Commands wait for an action to end
  const amber = () => run<boolean>('!!document.querySelector("[data-waiting] [data-paused]")');
  const word = () => run<string>('document.getElementById("cmd-input").placeholder');
  const waits = async (data: unknown) => {
    send({ type: 'state', key: 'waiting', data });
    await settle();
  };
  await waits({ label: 'Casting', next: [], count: 0 });
  check('an amber line while a cast lasts', await amber());
  check('and why', (await word()) === 'Casting', await word());
  await waits({ label: 'Casting', next: ['look', 'n'], count: 3 });
  check('how many wait', (await word()) === 'Casting +3', await word());
  await waits(null);
  check('over: as it was', !(await amber()) && (await word()) === 'Command');

  // What was sent before, and finding it
  send({ type: 'history', history: ['get bread', 'open east door', 'look', 'open west door'] });
  await settle();
  await tapWords('Commands sent before');
  await until('the list', () => run('document.querySelectorAll("#history button").length > 4'));
  check('no keyboard comes up', await run('document.activeElement.tagName !== "INPUT"'));
  await tap('#history input');
  await type('door op');
  await until('what was found', async () => !(await text('#history'))!.includes('bread'));
  check('every word, in any order', (await text('#history'))!.includes('open west door'));
  await key('Enter', 13);
  await until('the newest on the line', async () => (await line()) === 'open east door');
  check('and the list is gone', await run('!document.querySelector("#history")'));
  await run(`document.getElementById('cmd-input').value = ''`);
  // One more is told alone: an earlier one like it goes, and the oldest falls off
  send({ type: 'sent', command: 'look', kept: 4 });
  send({ type: 'sent', command: 'wave', kept: 4 });
  await settle();
  await tapWords('Commands sent before');
  await until('the list', () => isThere('#history'));
  const listed = await run<string[]>(
    `Array.from(document.querySelectorAll('#history .overflow-y-auto button')).map(function(b) { return b.textContent; })`
  );
  check(
    'one more command joins the list',
    listed.join() === 'open east door,get bread,look,wave',
    listed
  );
  await tapWords('wave', '#history');
  await run(`document.getElementById('cmd-input').value = ''`);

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

  // Away for a moment: it says what it has of the text, and gets only the rest
  const comesBack = async (next: typeof replay) => {
    replay = next;
    // (It says hello once it has read all of that)
    const hellos = () => asked({ do: 'hello' }).length;
    const had = hellos();
    drop();
    await until('it to come back', () => hellos() > had);
    return run<string>(`document.getElementById('output').textContent`);
  };
  await comesBack({ run: 'a', text: [{ data: 'first\r\n', end: 7 }] });
  send({ type: 'output', data: 'second\r\n', end: 15 });
  await shows('the second line', '#output', 'second');
  const more = await comesBack({ run: 'a', goesOn: true, text: [{ data: 'third\r\n', end: 22 }] });
  check('it says what it has of the text', address === '/ws?had=a-15', address);
  check('what it missed comes below the rest', more === 'first\nsecond\nthird\n', more);
  const same = await comesBack({ run: 'a', goesOn: true });
  check('nothing missed, nothing changed', same === more && address === '/ws?had=a-22', address);
  const anew = await comesBack({ run: 'b', text: [{ data: 'all of it\r\n', end: 11 }] });
  check('all of the text takes the place of the old', anew === 'all of it\n', anew);
  replay = {};

  // Nobody looks at the page: it need not follow the text until somebody does
  const away = (hidden: boolean) =>
    run(
      `Object.defineProperty(document, 'hidden', { value: ${hidden}, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))`
    );
  const fromEnd = () =>
    run<number>(
      `(function() { var o = document.getElementById('output'); return o.scrollHeight - o.scrollTop - o.clientHeight; })()`
    );
  await away(true);
  send({ type: 'output', data: 'a line\r\n'.repeat(300) });
  await settle();
  await away(false);
  check('it is at the newest line when looked at again', (await fromEnd()) < 2, await fromEnd());

  check('no script errors', (await run<string[]>('errors')).length === 0, await run('errors'));

  // The app was updated while the page was open: its map can't be had any more
  const map = readdirSync(join(built.dir, 'assets')).find((f) => f.startsWith('MapView'));
  rmSync(join(built.dir, 'assets', map!));
  await run(`localStorage.setItem('df-panels', '["map"]')`);
  await call('Page.reload', { ignoreCache: true });
  await shows('that the map is missing', '[data-panel=map]', 'Tap to load the page again');
  check('the game goes on', await isThere('#output'));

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
