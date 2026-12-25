/**
 * The game's GMCP Char.Body (src/lib/gmcpBody.ts) and Char.Skills.List
 * (src/lib/gmcpSkills.ts): reading them, what the status bar warns of, the
 * asking after a resumed login, and what the list does to the skill counts.
 *
 * Usage: npx tsx scripts/test-gmcp-body-skills.ts
 */
import { mock } from 'node:test';
import { BODY_POLL_MS, BodyPoll, bodyReading, isHurt, parseBody } from '../src/lib/gmcpBody';
import { applySkillList, parseCharName, parseSkillList } from '../src/lib/gmcpSkills';
import type { SkillRecord } from '../src/types/skills';

let failed = 0;
function check(what: string, cond: boolean, got?: unknown) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${cond ? '' : ` (${JSON.stringify(got)})`}`);
  if (!cond) failed = 1;
}

const part = (name: string, condition = 'in perfect health', status = 'ok') => ({
  condition,
  status,
  name,
});
// As the game sent it on Dec 24 2026
const SPYDER = ['body', 'head', 'upper left hand', 'upper right hand', 'left foreleg'];
const message = (parts: unknown[]) =>
  JSON.stringify({
    parts,
    overall: { condition: 'in perfect health' },
    body_type: 'arachnid',
    form: 'spyder',
  });

// --- Char.Body
{
  const well = parseBody(message(SPYDER.map((n) => part(n))));
  check('all parts read', well?.parts.length === 5 && well.form === 'spyder', well);
  check('unhurt: no warning', bodyReading(well) === null);
  check('not a body', parseBody('{') === null && parseBody('{}') === null && !parseBody('null'));

  const hurt = parseBody(
    message([
      part('body', 'very healthy'),
      part('head', 'fairly healthy'),
      part('upper left hand', 'disabled', 'disabled'),
      part('left foreleg', 'very bad off'),
      part('left hind leg', 'gone', 'destroyed'),
      null,
      { name: 5 },
    ])
  )!;
  check('broken entries are left out', hurt.parts.length === 5, hurt);
  check('very healthy is not hurt', !isHurt(hurt.parts[0]) && isHurt(hurt.parts[1]));
  const r = bodyReading(hurt)!;
  check('the worst part leads', r.label === 'left hind leg: destroyed +3', r);
  check(
    'every hurt part in the tooltip, worst first',
    r.message.split('\n').join('|') ===
      'left hind leg: destroyed|upper left hand: disabled|left foreleg: very bad off|head: fairly healthy',
    r.message
  );
  const odd = parseBody(message([part('head', 'a bit singed')]))!;
  check('words not known are no alarm', bodyReading(odd) === null);
}

// --- Asking after a resumed login
{
  mock.timers.enable({ apis: ['setInterval'] });
  let asks = 0;
  let lost = 0;
  const poll = new BodyPoll(
    () => asks++,
    () => lost++
  );
  poll.start();
  check('asks at once', asks === 1);
  for (let i = 0; i < 10; i++) {
    poll.received('Char.Body');
    mock.timers.tick(BODY_POLL_MS);
  }
  check('goes on while answered', asks === 11 && lost === 0, asks);
  poll.received('Comm.Channel.Text');
  poll.received('Char.Vitals');
  mock.timers.tick(BODY_POLL_MS * 5);
  check('stops once updates run', asks === 11 && lost === 0, asks);
  poll.start();
  mock.timers.tick(BODY_POLL_MS * 10);
  check('no answer: three asks, then unknown', asks === 14 && lost === 1, [asks, lost]);
  mock.timers.reset();
}

// --- Char.Skills.List
{
  const list = parseSkillList(
    JSON.stringify({
      skills: [
        { group: 'movement', rank: 'Adroit', name: 'acrobatics' }, // 285-334
        { group: 'fighter', rank: 'A Master', name: 'dodge' }, // 585-659
        { group: 'fighter', rank: 'A Master', name: 'parry' },
        { group: 'thief', rank: 'A Tyro', name: 'stealth' }, // 4-9
        { group: 'other', rank: 'No Skill', name: 'swimming' },
        { group: 'other', rank: 'Splendid', name: 'juggling' },
        { group: 'other', name: 'broken' },
      ],
    })
  );
  check('read', list.length === 6, list);
  const rec = (skill: string, count: number): SkillRecord => ({
    skill,
    count,
    lastImproveAt: 'before',
  });
  const mine = {
    acrobatics: rec('acrobatics', 300),
    dodge: rec('dodge', 12),
    parry: rec('parry', 700),
    alchemy: rec('alchemy', 5),
  };
  const out = applySkillList(mine, list, 'now');
  check('right already: kept', out.acrobatics === mine.acrobatics);
  check('too low: up to the rank', out.dodge.count === 585 && out.dodge.lastImproveAt === 'before');
  check('too high: down to the rank', out.parry.count === 659, out.parry);
  check('missing: added', out.stealth.count === 4 && out.stealth.skill === 'stealth');
  check('no skill and unknown ranks: not added', !out.swimming && !out.juggling);
  check('not listed: kept', out.alchemy === mine.alchemy);
  check('the second time nothing changes', applySkillList(out, list, 'later') === out);
  check('damaged list', parseSkillList('{').length === 0 && parseSkillList('null').length === 0);
  check('name', parseCharName('{ "race": "spyder", "name": "Mazorn" }') === 'Mazorn');
}
process.exit(failed);
