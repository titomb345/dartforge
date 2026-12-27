import { stripAnsi } from './ansiUtils';

/** The name prompt: "Character Name or Email:", or the old "Name:" */
const NAME_PROMPT = /name:|name or email:/i;
const PASSWORD_PROMPT = /password:/i;
/** On the unfinished last line, with nobody's words before it */
const PASSWORD_ASKED_LATER = /(?:^|\n)[a-z ]{0,30}password:[ \t]*$/i;

export type LoginPrompt = 'name' | 'password';

/**
 * What the game asks for in this output. Once a character is in, a "password:"
 * or "name:" is somebody's words: the saved password must never answer those.
 * Only a line the game leaves open to type on still hides what is typed.
 */
export function promptIn(data: string, loggedIn: boolean): LoginPrompt | null {
  if (loggedIn) return PASSWORD_ASKED_LATER.test(stripAnsi(data)) ? 'password' : null;
  if (PASSWORD_PROMPT.test(data)) return 'password';
  return NAME_PROMPT.test(data) ? 'name' : null;
}
