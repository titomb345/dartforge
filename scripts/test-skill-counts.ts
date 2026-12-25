/**
 * The skill tracker's counts against the ranks the game names
 * (useSkillTracker, correctionNotes): several improvements at once, a count
 * the game's rank has passed, and what the player is told.
 */
import { mock } from 'node:test';
import { parseHTML } from 'linkedom';
import type { DataStore } from '../src/contexts/DataStoreContext';
import { correctionNotes } from '../src/lib/gmcpSkills';
import type { CharacterSkillFile, SkillRecord } from '../src/types/skills';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { useSkillTracker } = await import('../src/hooks/useSkillTracker');

const rec = (skill: string, count: number): SkillRecord => ({
  skill,
  count,
  lastImproveAt: '2026-12-01T00:00:00.000Z',
});
const saved: CharacterSkillFile['skills'] = {
  parry: rec('parry', 197),
  dodge: rec('dodge', 198),
  sword: rec('sword', 210),
};
const store = {
  ready: true,
  get: async (file: string, key: string) =>
    file === 'settings.json'
      ? key === 'activeCharacter'
        ? 'mazorn'
        : null
      : key === 'skills'
        ? structuredClone(saved)
        : null,
  set: async () => {},
  save: async () => {},
} as unknown as DataStore;

let tracker!: ReturnType<typeof useSkillTracker>;
const told: string[] = [];
const sent: string[] = [];
const refs = {
  send: { current: async (cmd: string) => void sent.push(cmd) },
  none: { current: null },
  write: { current: (text: string) => void told.push(text.replace(/\x1b\[\d+m|\r\n/g, '')) },
};
function Host() {
  tracker = useSkillTracker(refs.send, refs.none, refs.none, store, refs.write);
  return null;
}
const root = createRoot(window.document.getElementById('root')!);
await act(async () => root.render(h(Host)));
await act(async () => {});
const count = (skill: string) => tracker.skillData.skills[skill]?.count;
same(count('parry'), 197, 'loaded');

mock.timers.enable({ apis: ['setTimeout'] });
const improve = (skill: string) => tracker.handleSkillMatch({ type: 'self-improve', skill });
const rank = (skill: string, level: string) =>
  tracker.handleSkillMatch({ type: 'shown-skill', skill, level });
const pass = (ms: number) => act(async () => mock.timers.tick(ms));

// Two at once, over the edge of a rank; the first names the rank before it
await act(async () => {
  improve('dodge');
  improve('dodge');
  rank('dodge', 'fair');
  rank('dodge', 'proficient');
});
await pass(3000);
same([count('dodge'), told], [200, []], 'two at once both count, and nothing is wrong');

// The game is ahead: improvements were missed
await act(async () => {
  improve('parry');
  rank('parry', 'proficient');
});
await pass(3000);
same(count('parry'), 200, 'the count moves up to the rank');
same(
  told.splice(0),
  ['[parry: the game says proficient, count corrected 198 → 200]'],
  'and the player is told'
);

// The count is ahead: no lower than it has to be
await act(async () => rank('sword', 'fair'));
await pass(3000);
same(count('sword'), 199, 'down to the top of the rank');
same(told.splice(0).length, 1, 'told again');
await act(async () => rank('stone working', 'good'));
await pass(3000);
same([count('stone working'), told], [undefined, []], 'a skill never counted is not added');
same(sent, [], 'the game was never asked');

// "(But you were mistaken.)"
const mistake = () => act(async () => tracker.handleSkillMatch({ type: 'mistake' }));
const improvedAt = tracker.skillData.skills.dodge.lastImproveAt;
await act(async () => improve('dodge'));
await act(async () => tracker.updateSkillCount('dodge', 300));
await mistake();
same(count('dodge'), 299, 'one less than the count set by hand since');
await act(async () => improve('juggling'));
await mistake();
same('juggling' in tracker.skillData.skills, false, 'a skill new with it is gone again');
same(tracker.skillData.skills.dodge.lastImproveAt, improvedAt, 'and it did not improve today');

// While another character's file is read
await act(async () => {
  const loading = tracker.setActiveCharacter('trilok');
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  improve('sword');
  await loading;
});
same([tracker.activeCharacter, count('sword')], ['trilok', 211], 'counted for the one who plays');
told.length = sent.length = 0;

const many = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((s) => [s, rec(s, 1)]));
const moved = Object.fromEntries(Object.keys(many).map((s) => [s, rec(s, 5)]));
const notes = correctionNotes(many, { ...moved, g: rec('g', 9) });
same(
  [notes.length, notes[3]],
  [4, "[3 more counts corrected to the game's ranks]"],
  'many are counted, not listed; an added one is not news'
);

await act(async () => root.unmount());
console.log(`${checks - failures}/${checks} skill count checks passed`);
process.exit(failures > 0 ? 1 : 0);
