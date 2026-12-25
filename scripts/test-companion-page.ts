/**
 * The Mobile Companion page (src-tauri/src/companion_page.html) in a real
 * headless Chrome, against a stand-in for the companion server: it must play
 * the sounds the desktop reports, only once tapped, and only while its
 * speaker button is on.
 *
 *   npx tsx scripts/test-companion-page.ts
 *
 * Chrome is looked for in the usual places, or CHROME_PATH. Without one the
 * test is skipped, except on CI, where that is a failure.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';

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
  window.gains = [];
  addEventListener('error', function(e) { errors.push(e.message); });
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
const page = readFileSync(join(root, 'src-tauri/src/companion_page.html'), 'utf8').replace(
  '<head>',
  `<head>${HOOK}`
);
const chimes: Record<string, Buffer> = {
  '/sound/chime1': readFileSync(join(root, 'public/chime1.wav')),
  '/sound/Impsound': readFileSync(join(root, 'public/chime2.wav')),
};
const fetched: string[] = [];
let phone: Duplex | null = null;

/** One unmasked text frame, server to page */
function send(message: unknown) {
  const body = Buffer.from(JSON.stringify(message));
  const head =
    body.length < 126
      ? Buffer.from([0x81, body.length])
      : Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
  phone?.write(Buffer.concat([head, body]));
}

const server = createServer((req, res) => {
  const url = req.url ?? '';
  if (url === '/') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(page);
    return;
  }
  if (url.startsWith('/sound/')) fetched.push(url);
  res.statusCode = chimes[url] ? 200 : 404;
  res.end(chimes[url]);
});
server.on('upgrade', (req, socket) => {
  const accept = createHash('sha1')
    .update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest('base64');
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.on('error', () => {});
  socket.resume();
  phone = socket;
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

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
  await until('the page to connect', () => phone);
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
  chimes['/sound/chime1'] = chimes['/sound/Impsound'];
  send({ type: 'state', key: 'sounds', data: { names: ['chime1', 'Impsound'], rev: 2 } });
  await until('a reload of the sounds', () => fetched.length >= 5);
  before = await played();
  await sound('chime1');
  await until('the new chime', async () => (await played()) > before);
  check('a replaced file is used', (await run<number[]>('played')).at(-1) === lengths[1]);

  check(
    'the buttons fit a phone',
    await run<boolean>(
      `Array.from(document.querySelectorAll('#subbar button')).every(function(b) { return b.getBoundingClientRect().right <= innerWidth; })`
    )
  );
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
  server.closeAllConnections();
  server.close();
  phone?.destroy();
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // Chrome can hold its profile a moment longer; it is only a temp folder
  }
}
console.log(failures ? `${failures} failed` : 'PASS — companion page sounds');
process.exit(failures ? 1 : 0);
