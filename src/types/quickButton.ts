export type QuickButtonId = string;

export interface QuickButtonStep {
  label: string;
  color: string;
  body: string;
  bodyMode: 'commands' | 'script';
  /** Text from the game that means this step is the one (`*` is any one word) */
  when?: string;
}

/** Read it with `toggleSteps` (lib/quickButtons): "off" is step 0, "on" step 1 */
export interface QuickButtonToggle {
  variable: string; // variable that holds the number of the current step
  onLabel: string;
  offLabel: string;
  onColor: string;
  offColor: string;
  onBody: string;
  offBody: string;
  onBodyMode: 'commands' | 'script';
  offBodyMode: 'commands' | 'script';
  offWhen?: string;
  onWhen?: string;
  /** Steps 2, 3... */
  moreSteps?: QuickButtonStep[];
}

export interface QuickButton {
  id: QuickButtonId;
  label: string;
  color: string;
  body: string;
  bodyMode: 'commands' | 'script';
  enabled: boolean;
  toggle?: QuickButtonToggle;
}
