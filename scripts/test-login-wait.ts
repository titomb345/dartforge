/**
 * Login wait regression test: feeds what DartMUD sends before its login
 * prompt (recorded Dec 20 2026, see src/lib/loginWait.ts) through the wait
 * tracker and the output filter, the way useMudConnection wires them, and
 * checks what the player is told and shown at each step.
 *
 * Usage: npx tsx scripts/test-login-wait.ts
 */
import { LoginWaitTracker, loginWaitText, type LoginWait } from '../src/lib/loginWait';
import { OutputFilter } from '../src/lib/outputFilter';
import { stripAnsi } from '../src/lib/ansiUtils';
import { promptIn } from '../src/lib/loginPrompts';

let failed = 0;
function check(what: string, cond: boolean) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}`);
  if (!cond) failed = 1;
}

const WELCOME = '\r\n\x1b[0;37m\x1b[0;32mWelcome to DartMUD.\x1b[0m\r\n';
const STARTING = '\x1b[0;33mFerdarchi is finishing startup, please wait a moment...\x1b[0m> ';
const OVERDUE =
  '\r\n\x1b[0;33mStartup is taking longer than expected -- proceeding to login.\x1b[0m\r\n';
const PROMPT =
  'Enter your \x1b[0;33mCharacter Name\x1b[0m (direct login) or \x1b[0;33mEmail Address\x1b[0m ' +
  '(account menu), or type \x1b[0;33mnew\x1b[0m to create an account.\r\n\r\n' +
  'Character Name or Email: ';

// The saved password answers the login, never somebody's words
check('name prompt', promptIn(PROMPT, false) === 'name');
check('password prompt', promptIn('Password: ', false) === 'password');
for (const said of [
  "Soda says, 'the password: swordfish'\r\n",
  "Soda tells you, 'password:'\r\n",
  'Password: hunter2\r\n',
  'A sign reads: Name: Bob\r\n> ',
  "Soda says, 'my password:",
])
  check(`in the game, no prompt: ${said.trim()}`, promptIn(said, true) === null);
check(
  'in the game, a line left open for a new password',
  promptIn('\r\n\x1b[0;33mNew password: \x1b[0m', true) === 'password'
);

function session() {
  let clock = 0;
  let wait: LoginWait | null = null;
  let screen = '';
  let prompts = 0;
  let notices = 0;
  const tracker = new LoginWaitTracker(
    (w) => (wait = w),
    () => clock
  );
  const filter = new OutputFilter();
  return {
    status: (connected: boolean, message: string) => {
      if (connected) filter.loginScreen = true;
      return tracker.status(connected, message);
    },
    output: (data: string) => {
      const r = tracker.output(data);
      if (r.promptText) prompts++;
      if (r.startupNotice) notices++;
      screen += stripAnsi(filter.filter(data));
      return r;
    },
    loggedIn: () => {
      tracker.finish();
      filter.loginScreen = false;
    },
    at: (ms: number) => (clock = ms),
    phase: () => wait?.phase ?? null,
    since: () => wait?.since,
    screen: () => screen,
    prompts: () => prompts,
    notices: () => notices,
  };
}

// The slow login, as it came
{
  const s = session();
  s.status(false, 'Connecting to dartmud.com...');
  check('connecting: waiting on the server', s.phase() === 'connecting');
  s.at(300);
  s.status(true, 'Connected to dartmud.com:2526, encrypted');
  check('connected: waiting on the prompt', s.phase() === 'prompt');
  s.output(WELCOME + STARTING);
  check('startup notice: the wait is the game starting up', s.phase() === 'startup');
  check('startup notice: told once, then', s.notices() === 1);
  check("startup notice: the game's line is on screen", s.screen().includes('finishing startup'));
  s.at(4000);
  s.output('.');
  check('a dot is on screen at once', s.screen().endsWith('.'));
  for (let i = 0; i < 8; i++) s.output('.');
  check('dots change nothing', s.phase() === 'startup' && s.notices() === 1);
  check('the wait is counted from the notice', s.since() === 300);
  const last = s.output(OVERDUE + PROMPT);
  check('the prompt ends the wait', s.phase() === null && s.prompts() === 1);
  check('the prompt is handed on for auto-login', /name or email:/i.test(last.promptText ?? ''));
  check('the prompt is on screen at once', s.screen().endsWith('Character Name or Email: '));
  s.output('Password: ');
  check('the password prompt is on screen at once', s.screen().endsWith('Password: '));
  check('later prompts are not the first one', s.prompts() === 1);
}

// The ordinary login: straight to the prompt
{
  const s = session();
  s.status(true, 'Connected to dartmud.com:2526, encrypted');
  s.output(WELCOME + PROMPT);
  check('no startup: no notice', s.notices() === 0 && s.phase() === null && s.prompts() === 1);
}

// A read can end anywhere: one notice, one prompt, the same screen
{
  const whole = WELCOME + STARTING + '....' + OVERDUE + PROMPT;
  const expected = stripAnsi(whole);
  let bad = 0;
  for (let cut = 1; cut < whole.length; cut++) {
    // Colors are stripped per chunk here, so leave the escapes whole
    if (/\x1b(?:\[[\d;]*)?$/.test(whole.slice(0, cut))) continue;
    const s = session();
    s.status(true, 'Connected');
    s.output(whole.slice(0, cut));
    s.output(whole.slice(cut));
    const showsAll = s.screen().replace(/\s|>/g, '') === expected.replace(/\s|>/g, '');
    if (s.prompts() !== 1 || s.notices() > 1 || s.phase() !== null || !showsAll) bad++;
  }
  check('cut in two at any point: one prompt, nothing lost', bad === 0);
  const s = session();
  s.status(true, 'Connected');
  for (const ch of whole.match(/\x1b\[[\d;]*m|[^]/g) ?? []) s.output(ch);
  check('one character at a time: one notice, one prompt', s.notices() === 1 && s.prompts() === 1);
}

// Once a character is in, game text can't bring the notice back, and
// unfinished lines wait for their end again (the parsers need them whole)
{
  const s = session();
  s.status(true, 'Connected');
  s.output(WELCOME + PROMPT);
  s.loggedIn();
  s.output("Someone says, 'Please wait, I am still starting.'\r\n");
  check('in game: "please wait" is only text', s.phase() === null && s.notices() === 0);
  s.output('There are two ex');
  check('in game: a cut line waits', !s.screen().includes('There are two ex'));
}

// Connecting fails, or is called off
{
  const s = session();
  s.status(false, 'Connecting to dartmud.com...');
  const retry = s.status(false, 'Connection failed, retrying (1/3)...');
  check('a retry is not a failure', !retry && s.phase() === 'connecting');
  check('giving up is', s.status(false, 'Failed to connect after 3 attempts'));
  check('nothing is waited for after it', s.phase() === null);
  s.status(false, 'Connecting to dartmud.com...');
  check('disconnecting by hand is not a failure', !s.status(false, 'Disconnected'));
  s.status(true, 'Connected');
  s.output(WELCOME + STARTING);
  check('a drop during startup ends the wait', !s.status(false, 'Disconnected') && !s.phase());
}

// The status bar's words
{
  const status = 'Connecting to dartmud.com...';
  check('a brief connect goes unmentioned', loginWaitText('connecting', 1, status) === null);
  check(
    'a longer one says what it does',
    loginWaitText('connecting', 5, status) === `${status} 5s`
  );
  check('startup counts', /12s so far/.test(loginWaitText('startup', 12, '') ?? ''));
  check(
    'startup past its usual end says so',
    /longer than usual/.test(loginWaitText('startup', 60, '') ?? '')
  );
}

process.exit(failed);
