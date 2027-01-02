/**
 * The session logs' window: the newest log opens by itself, the search leads
 * into a log and back, and Escape goes one step at a time.
 */
import { parseHTML } from 'linkedom';

// (The list names days as seen from today)
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args: unknown[]) {
    super(...((args.length ? args : ['2026-12-29T12:00:00']) as [string]));
  }
} as DateConstructor;

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
const g = globalThis as unknown as Record<string, unknown>;
class Observer {
  observe() {}
  disconnect() {}
}
Object.assign(g, {
  self: window,
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  ResizeObserver: Observer,
  IS_REACT_ACT_ENVIRONMENT: true,
});
(window.document as unknown as Record<string, unknown>).oninput = null;
const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
proto.scrollIntoView = () => {};
proto.select = () => {};
proto.focus = () => {};
Object.assign(proto, { scrollTop: 0, scrollHeight: 90_000, clientHeight: 600, clientWidth: 900 });
proto.getBoundingClientRect = () => ({ width: 700, height: 20, top: 0, left: 0 });

const NEW = 'session_2026-12-25T15-45-29-253.log';
const OLD = 'session_2026-12-25T12-00-00-000.log';
const long = Array.from({ length: 5000 }, (_, n) => `[2026-12-25 8:46:00 AM] Line ${n} of it.`);
const LOGS: Record<string, string[]> = {
  [NEW]: [
    '[2026-12-25 8:45:31 AM] Entering the game as Tester...',
    '[2026-12-25 8:45:32 AM] >> look sword',
    '[2026-12-25 8:45:32 AM] >> [sent] look sword',
    '[2026-12-25 8:45:40 AM] * You think your parry skill has improved. *',
    ...long,
  ],
  [OLD]: ['[2026-12-25 5:00:00 AM] A sword lies here.'],
};
const asked: string[] = [];
let slow: Promise<void> | null = null;
(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
  transformCallback: () => 1,
  invoke: async (command: string, args: Record<string, string>) => {
    asked.push(`${command} ${args?.filename ?? args?.query ?? ''}`.trim());
    if (command === 'list_session_logs')
      return Object.keys(LOGS).map((filename) => ({
        filename,
        size: 1,
        modified: '2026-12-25T16:00:00Z',
      }));
    if (command === 'describe_session_logs')
      return [
        {
          filename: NEW,
          start: '2026-12-25 8:45:31 AM',
          end: '2026-12-25 9:10:00 AM',
          character: 'Tester',
        },
        {
          filename: OLD,
          start: '2026-12-25 5:00:00 AM',
          end: '2026-12-25 6:10:00 AM',
          character: 'Helper',
        },
      ];
    if (command === 'read_session_log') return { lines: LOGS[args.filename] };
    if (command === 'search_session_logs') {
      await slow;
      const matches = Object.entries(LOGS).flatMap(([filename, lines]) =>
        lines.flatMap((line, n) =>
          line.includes(args.query) &&
          !line.includes('[sent]') &&
          (args.kind !== 'typed' || line.includes('] >> '))
            ? [{ filename, line_number: n + 1, line }]
            : []
        )
      );
      return { matches: matches.slice(0, 500), total_matches: matches.length };
    }
    return null;
  },
};
const React = await import('react');
g.React = React;
const { act, createElement: h } = React;
const { createRoot } = await import('react-dom/client');
const { SessionLogs } = await import('../src/components/SessionLogs');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

let closed = 0;
const root = window.document.getElementById('root') as unknown as HTMLElement;
const settle = (ms = 0) => act(async () => new Promise((r) => setTimeout(r, ms)));
await act(async () => {
  createRoot(root).render(h(SessionLogs, { onClose: () => closed++, writing: NEW }));
});
await settle(20);

const all = (sel: string) => [...root.querySelectorAll(sel)] as unknown as HTMLElement[];
const text = () => root.textContent!;
const button = (label: string) =>
  all('button').find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)!;
async function click(e: HTMLElement) {
  await act(async () => {
    e.dispatchEvent(
      new window.Event('click', { bubbles: true, cancelable: true }) as unknown as Event
    );
  });
  await settle(5);
}
async function key(k: string) {
  let taken = false;
  await act(async () => {
    const event = Object.assign(new window.Event('keydown', { bubbles: true, cancelable: true }), {
      key: k,
    });
    all('[role=dialog]')[0].dispatchEvent(event as unknown as Event);
    taken = event.defaultPrevented;
  });
  await settle(5);
  return taken;
}
const field = () => all('input')[0];
async function type(value: string) {
  const props = Object.keys(field()).find((k) => k.startsWith('__reactProps$'))!;
  const { onChange } = (field() as unknown as Record<string, { onChange: (e: object) => void }>)[
    props
  ];
  await act(async () => onChange({ target: { value } }));
}
const target = () => all('[data-at]').find((e) => /bg-white/.test(e.className))?.dataset.at;

same(
  asked.filter((a) => a.startsWith('read')),
  [`read_session_log ${NEW}`],
  'the newest opens'
);
same(
  all('[role=option]').map((o) => o.textContent),
  ['8:45 AM24 minTester', '5:00 AM1 h 10Helper'],
  'the list'
);
same(text().includes('24 min, 1 command, 1 improve'), true, 'what was in it');
same(text().includes('[sent]'), false, 'without the log’s own lines');
same(all('[data-at]').length < 600, true, 'only what is near is on the page');

await click(button('What I typed'));
same(
  all('[data-at]').map((e) => e.dataset.at),
  ['2'],
  'only what was typed'
);
await click(button('All'));

await type('sword');
await settle(450);
same(
  asked.filter((a) => a.startsWith('search')),
  ['search_session_logs sword'],
  'it searches'
);
same(text().includes('2 found'), true, 'and says how much');
const results = () => all('button[title="Show it in its log"]');
same(results().length, 2, 'all of it');
await click(results()[1]);
same([target(), text().includes('1 of 1')], ['1', true], 'a find opens in its log');
await click(button('Back to all that was found'));
same(results().length, 2, 'and back');
await click(results()[0]);
same([target(), text().includes('1 of 1')], ['2', true], 'the other one');

// Two searches while one still runs: only the last is asked for
let done = () => {};
slow = new Promise((r) => (done = r));
await type('Line 1');
await settle(450);
await type('Line 12');
await settle(450);
await type('Line 123');
await settle(450);
slow = null;
await act(async () => done());
await settle(20);
same(
  asked.filter((a) => a.startsWith('search')).slice(1),
  ['search_session_logs Line 1', 'search_session_logs Line 123'],
  'one search at a time'
);
same(text().includes('11 found'), true, 'the last one shows');

same(
  [await key('Escape'), closed, (field() as HTMLInputElement).getAttribute('value')],
  [true, 0, ''],
  'Escape ends the search'
);
same(results().length, 0, 'and its list is gone');

// Only what was typed: the search looks only there
await click(button('What I typed'));
await type('sword');
await settle(450);
same([results().length, text().includes('1 found')], [1, true], 'one of them was typed');
await key('Enter');
same(asked.filter((a) => a.endsWith('sword')).length, 2, 'asked for once');
await click(button('All'));
await settle(450);
same(results().length, 2, 'and with all lines, both');
await type('sw');
same(
  [results().length, text().includes('Enter searches')],
  [0, true],
  'two letters: the finds before do not stay'
);
await type('zzzz');
await settle(450);
same(text().includes('Nothing found for “zzzz”'), true, 'nothing found');
await key('Escape');
same(all('button[title^="Delete this log"]').length, 1, 'the log being written has no trash can');

await key('Escape');
same(closed, 1, 'then the window');

if (failures > 0) {
  console.error(`${failures} of ${checks} session log checks failed`);
  process.exit(1);
}
console.log(`${checks}/${checks} session log checks passed`);
process.exit(0);
