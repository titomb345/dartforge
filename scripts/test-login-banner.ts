/**
 * The game's logo is hidden at every connect (src/lib/loginBanner.ts), and
 * nothing else is, however the text is cut into reads. Recorded from the
 * live server Dec 23 2026. Do not drop this because a log has no logo in
 * it: the client removes it before logging.
 *
 * Usage: npx tsx scripts/test-login-banner.ts
 */
import { LoginBannerFilter } from '../src/lib/loginBanner';

let failed = 0;
function check(what: string, cond: boolean) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}`);
  if (!cond) failed = 1;
}

const LOGO = [
  'std/obj/master: Connect to login.c... SUCCESS!',
  ' ______   _______  _______ _________ _______  _     _  ______  ',
  '|  __  \\ |  ___  ||  ____ |\\__   __/|       || |   | ||  __  \\ ',
  '| |  \\  || |   | || |   | |   | |   | || || || |   | || |  \\  |',
  '| |   | || |___| || |___| |   | |   | || || || |   | || |   | |',
  '| |   | ||  ___  ||     __|   | |   | ||_|| || |   | || |   | |',
  '| |   | || |   | || |\\ \\      | |   | |   | || |   | || |   | |',
  '| |__/  || |   | || | \\ \\__   | |   | |   | || |___| || |__/  |',
  '|______/ |_|   |_||_|  \\__/   |_|   |_|   |_||_______||______/ ',
  '',
  '                       -= 1991 - 2026 =-',
  '',
  'Welcome to The Lands of Ferdarchi!',
  '',
  '',
  '',
].join('\r\n');
const WELCOME = '\x1b[0;37m\x1b[0;32mWelcome to DartMUD.\x1b[0m\r\n';
const PROMPT =
  'Enter your \x1b[0;33mCharacter Name\x1b[0m (direct login).\r\n\r\nCharacter Name or Email: ';
const STARTING = '\x1b[0;33mFerdarchi is finishing startup, please wait a moment...\x1b[0m> ';

function run(text: string, size: number): string {
  const f = new LoginBannerFilter();
  f.start();
  let out = '';
  for (let i = 0; i < text.length; i += size) out += f.filter(text.slice(i, i + size));
  return out;
}

for (const size of [1, 7, 48, 5000]) {
  check(
    `reads of ${size}: only the logo goes`,
    run(LOGO + WELCOME + PROMPT, size) === WELCOME + PROMPT
  );
  check(
    `reads of ${size}: the startup notice shows`,
    run(LOGO + WELCOME + STARTING, size) === WELCOME + STARTING
  );
  check(
    `reads of ${size}: no logo, nothing lost`,
    run(WELCOME + PROMPT, size) === WELCOME + PROMPT
  );
}
const f = new LoginBannerFilter();
f.start();
f.filter(LOGO + WELCOME);
check('later art is left alone', f.filter('| | | |\r\n') === '| | | |\r\n');
f.start();
check('a reconnect hides it again', f.filter(LOGO + WELCOME) === WELCOME);

process.exit(failed);
