/**
 * `fetch` in a script: goes out through the app with what the script gave it,
 * answers as the browser's own, says which line failed, and never goes out in
 * "Try it".
 */
interface Asked {
  url: string;
  method: string;
  headers: [string, string][];
  body: number[] | null;
}
const asked: Asked[] = [];
let answer: () => unknown = () => null;
const page = globalThis as unknown as Record<string, unknown>;
page.window = globalThis;
page.__TAURI_INTERNALS__ = {
  invoke: async (cmd: string, args: { request: Asked }) => {
    if (cmd !== 'web_request') throw new Error(`unknown command ${cmd}`);
    asked.push(args.request);
    return answer();
  },
};
let byThePage = 0;
globalThis.fetch = async () => {
  byThePage++;
  return new Response('page');
};

const { runScript, tryScript } = await import('../src/lib/scriptEngine');
type Runner = Parameters<typeof runScript>[3];

// (Node does not wait for AbortSignal.timeout by itself)
setInterval(() => {}, 1000);

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const said: string[] = [];
const runner = { echo: (t: string) => said.push(t), expand: () => [] } as unknown as Runner;
const run = async (body: string, shared = '') => {
  said.length = asked.length = 0;
  await runScript({ kind: 'trigger', name: 'AFK: SZ' }, body, { $line: 'hi é' }, runner, shared);
};
const reply = (status: number, text = '', headers: [string, string][] = []) => ({
  ...{ url: 'https://ntfy.sh/topic', status, statusText: 'As told', headers },
  body: Buffer.from(text).toString('base64'),
});

const NOTIFY = `// Phone
async function notify(title, message) {
  await fetch('https://ntfy.sh/topic', {
    method: 'POST',
    headers: { 'Title': title },
    body: message,
  });
}`;

// A phone alert, as the player's shared script sends it
answer = () => reply(200, '{}');
await run(`await notify('DartMUD SZ', $line);`, NOTIFY);
same(said, [], 'no error');
same([asked[0].url, asked[0].method], ['https://ntfy.sh/topic', 'POST'], 'where it goes');
same(new Headers(asked[0].headers).get('title'), 'DartMUD SZ', 'with its title');
same(Buffer.from(asked[0].body!).toString(), 'hi é', 'and its words, accents too');

// What comes back
answer = () => reply(200, '{"state":{"on":true,"name":"Büro"}}', [['x-a', '1']]);
await run(`const r = await fetch('http://192.0.2.1/lights/1');
echo([r.ok, r.status, r.url, r.headers.get('x-a'), (await r.json()).state.name].join());`);
same(said, ['true,200,https://ntfy.sh/topic,1,Büro'], 'an answer reads as usual');
same([asked[0].method, asked[0].body], ['GET', null], 'a plain question has no body');
answer = () => reply(403, 'blocked');
await run(
  `const r = await fetch('https://a.b/'); echo(r.ok + ' ' + r.status + ' ' + (await r.text()));`
);
same(said, ['false 403 blocked'], 'a refusal is an answer, not an error');
answer = () => reply(204);
await run(`echo(String((await fetch('https://a.b/', { method: 'DELETE' })).status));`);
same(said, ['204'], 'an answer without a body');

// What goes wrong
answer = () => {
  throw 'no answer in time';
};
await run(`await notify('DartMUD SZ', $line);`, NOTIFY);
same(said.length, 1, 'a failure is told once');
same(
  said[0].includes('In your shared script, line 3: Failed to reach ntfy.sh: no answer in time'),
  true,
  `with its line and the reason (${said[0]})`
);
await run(`try { await fetch('https://a.b/'); } catch { echo('caught'); }`);
same(said, ['caught'], 'a script can catch it');
answer = () => new Promise(() => {});
await run(`try { await fetch('https://a.b/', { signal: AbortSignal.timeout(20) }); }
catch (e) { echo(e.name); }`);
same(said, ['TimeoutError'], 'a script can stop waiting');
same(byThePage, 0, 'nothing went out from the page');

// "Try it" asks nobody
asked.length = 0;
const notes: string[] = [];
const error = await tryScript(
  `await notify('DartMUD SZ', $line);`,
  { $line: 'hi' },
  runner,
  NOTIFY,
  (line) => notes.push(line)
);
same(error, null, 'a try runs through');
same(notes, ['asks https://ntfy.sh on the web'], 'and says what it would ask');
same([asked.length, byThePage], [0, 0], 'but sends nothing');

// Without the app (the web version) the browser does it
delete page.__TAURI_INTERNALS__;
await run(`echo(await (await fetch('https://a.b/')).text());`);
same(said, ['page'], 'in a browser the browser asks');

if (failures) {
  console.error(`${failures} of ${checks} failed`);
  process.exit(1);
}
console.log(`PASS — ${checks} checks: fetch in scripts`);
process.exit(0);
