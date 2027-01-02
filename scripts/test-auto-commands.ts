/**
 * What is typed after the /auto commands: the short forms, the older ones, "on"
 * for the last one again, and what each says when it is not understood.
 */
const kept = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
};
const { dispatchBuiltinCommand } = await import('../src/lib/builtinCommands');
const { ActionBlocker } = await import('../src/lib/actionBlocker');
const { AutoInscriber } = await import('../src/lib/autoInscriber');
const { findAuraLevel } = await import('../src/lib/auraPatterns');
const { maxAura, sanitizeMaxAura } = await import('../src/lib/maxAura');
const { AutoCaster } = await import('../src/lib/autoCaster');
const { AutoConc } = await import('../src/lib/autoConc');
const { AutoStudy } = await import('../src/lib/autoStudy');
const { AutoRefresh } = await import('../src/lib/autoRefresh');
const { AutoPowercast } = await import('../src/lib/autoPowercast');
const { AutoChannel } = await import('../src/lib/autoChannel');
const { keepAutoLast } = await import('../src/lib/autoLast');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

let who = 'Tester';
let said = '';
let sent: string[] = [];
let ran: string[] = [];
let moves = '';
const caster = new AutoCaster();
const inscriber = new AutoInscriber();
const conc = new AutoConc();
const study = new AutoStudy();
const refresh = new AutoRefresh();
const powercast = new AutoPowercast();
const channel = new AutoChannel();
const appSettings = {
  autoConcAction: '',
  updateAutoConcAction: (a: string) => void (appSettings.autoConcAction = a),
};
const send = async (cmd: string) => void sent.push(cmd);
const ctx = {
  ...{ writeToTerm: (t: string) => void (said += t), sendCommand: send },
  ...{ sendCommandViaRef: async () => send, actionBlocker: new ActionBlocker() },
  ...{ actionBlockingEnabled: () => false, appSettings },
  ...{ autoCaster: caster, autoInscriber: inscriber, autoConc: conc, autoStudy: study },
  ...{ autoRefresh: refresh, autoPowercast: powercast, autoChannel: channel },
  autoLast: keepAutoLast(() => who),
  cycleMovementMode: () => void (moves = 'next'),
  setMovementMode: (m: string) => void (moves = m),
  movementMode: () => 'leading',
  skillData: () => ({ skills: { 'spell casting': { count: 5 } } }),
  vitals: () => ({ conc: null, aura: null }),
  expandAndExecute: async (action: string) => void ran.push(action),
} as unknown as Parameters<typeof dispatchBuiltinCommand>[1];
const type = async (line: string) => {
  said = '';
  sent = [];
  same(await dispatchBuiltinCommand(line, ctx), true, `"${line}" is known`);
  return said;
};
const failed = () => said.startsWith('\x1b[31m');
const casts = () => {
  const s = caster.getState();
  return s.active ? [s.spell, s.power, s.args] : 'off';
};

// --- /autocast ---------------------------------------------------------------
await type('/autocast on');
same([failed(), casts()], [true, 'off'], 'nothing to start again at first');
await type('/autocast thh');
same([failed(), said.includes('/autocast thh 150')], [true, true], 'no power: says how');
await type('/autocast thh 150');
same(casts(), ['thh', 150, null], 'spell and power start it');
same(sent, ['conc'], 'and it asks how concentration is');
await type('/autocast thh @200 bat');
same(casts(), ['thh', 200, 'bat'], 'with @, and on something');
for (const [line, power] of [
  ['/autocast power 210', 210],
  ['/autocast power @220', 220],
  ['/autocast adjust power @230', 230],
  ['/autocast set power 240', 240],
] as const) {
  await type(line);
  same(caster.getState().power, power, line);
}
const steps = () => [caster.getState().adjustUp, caster.getState().adjustDown];
for (const [line, want] of [
  ['/autocast steps 10 5', [10, 5]],
  ['/autocast power 6 7', [6, 7]],
  ['/autocast adjust power 5 10', [5, 10]],
] as const) {
  await type(line);
  same(steps(), want, line);
}
const weights = () => {
  const s = caster.getState();
  return [s.weightAdjustUp, s.weightAdjustDown, s.weightItem, s.weightContainer];
};
await type('/autocast adjust weight 5 10');
await type('/autocast set item big rock');
await type('/autocast set container oak chest');
same(weights(), [5, 10, 'big rock', 'oak chest'], 'weight, the older way');
await type('/autocast weight 10 5');
await type('/autocast item tallow');
await type('/autocast container bin');
same(weights(), [10, 5, 'tallow', 'bin'], 'and the short one');
await type('/autocast clear container');
same(weights()[3], null, 'no container');
await type('/autocast container bin');
await type('/autocast container none');
same(weights()[3], null, 'that way too');
await type('/autocast batch 6 5 2');
const batch = () => {
  const s = caster.getState();
  return [s.batchSize, s.harderAt, s.easierAt];
};
same(batch(), [6, 5, 2], 'how casts are judged');
for (const line of ['batch 4 1 3', 'batch 4', 'steps 5', 'power lots', 'weight x', 'item']) {
  await type(`/autocast ${line}`);
  same([failed(), said.includes('  /autocast ')], [true, true], `"${line}" is answered by example`);
}
same(
  [batch(), steps(), casts()],
  [
    [6, 5, 2],
    [5, 10],
    ['thh', 240, 'bat'],
  ],
  'and changes nothing'
);
await type('/autocast on');
same([failed(), sent], [false, []], '"on" while it runs starts nothing twice');
await type('/autocast off');
same(casts(), 'off', 'off');
await type('/autocast on');
same(casts(), ['thh', 200, 'bat'], '"on": the last one again');
await type('/autocast stop');
await type('/autocast power 300');
same(casts(), 'off', 'a power set while it is off starts nothing');
await type('/autocast on');
same(casts(), ['thh', 300, 'bat'], 'but counts for the next start');
await type('/autocast off');
await type('/autocast');
same([failed(), said.includes('Start again: thh 300 bat')], [false, true], 'alone: how it stands');
who = 'Helper';
await type('/autocast on');
same([failed(), casts()], [true, 'off'], 'another character has another last one');
who = 'Tester';

// --- /autoinscribe -----------------------------------------------------------
const writes = () => {
  const s = inscriber.getState();
  return s.active ? [s.spell, s.power] : 'off';
};
await type('/autoinscribe yb 250');
same(writes(), ['yb', 250], 'inscribe');
await type('/autoinscribe power @300');
same(writes(), ['yb', 300], 'its power');
await type('/autoinscribe off');
await type('/autoinscribe power 50');
await type('/autoinscribe on');
same(writes(), ['yb', 100], 'never under 100, which the game would refuse');
await type('/autoinscribe off');
await type('/autoinscribe yb');
same(failed(), true, 'no power: says how');
const written = () => [writes(), inscriber.getState().language];
await type('/autoinscribe rec @200 in Spyder');
same(written(), [['rec', 200], 'spyder'], 'in a language, as the game takes it');
await type('/autoinscribe power 210');
await type('/autoinscribe');
same(said.includes('rec 210 in spyder'), true, 'and it says which');
await type('/autoinscribe language adachian');
same(written(), [['rec', 210], 'adachian'], 'another language');
await type('/autoinscribe language none');
same(written(), [['rec', 210], null], 'or none');
await type('/autoinscribe rec 200 in spyder');
await type('/autoinscribe off');
await type('/autoinscribe power 220');
await type('/autoinscribe on');
same(written(), [['rec', 220], 'spyder'], 'a new power keeps the language');
await type('/autoinscribe off');
await type('/autoinscribe language common');
await type('/autoinscribe on');
same(written(), [['rec', 220], 'common'], 'and a new language the power');
await type('/autoinscribe rec in spyder');
same(
  [failed(), said.includes('/autoinscribe rec 250 in spyder'), written()[1]],
  [true, true, 'common'],
  'no power: the example keeps the language'
);
const waitsFor = () => [writes(), inscriber.getState().auraTarget];
await type('/autoinscribe aura Dim_Violet');
same(waitsFor(), [['rec', 220], 'dim-violet'], 'an aura to wait for, while it runs');
await type('/autoinscribe off');
await type('/autoinscribe');
same(said.includes('waits for a dim violet aura'), true, 'kept, and it says so');
for (const slip of ['/autoinscribe aura', '/autoinscribe aura plaid', '/autoinscribe aura 200']) {
  await type(slip);
  same([failed(), waitsFor()], [true, ['off', 'dim-violet']], `${slip}: changes nothing`);
}
await type('/autoinscribe aura off');
same(waitsFor(), ['off', null], 'no aura any more');

// --- /maxaura ----------------------------------------------------------------
const targets = () => [inscriber, powercast, channel].map((e) => e.getState().auraTarget);
await type('/autoinscribe aura max');
same(
  [failed(), said.includes('/maxaura violet'), targets()[0]],
  [true, true, null],
  'max: not set'
);
const before = targets();
await type('/autoinscribe aura violet');
await type('/autopowercast aura violet');
await type('/autochannel aura dim violet');
let savedMax: unknown = null;
maxAura.onConfigChange = (c) => (savedMax = c);
await type('/maxaura Violet');
same([failed(), savedMax], [false, { level: 'violet' }], 'set and kept');
same(targets(), ['max', 'max', 'dim-violet'], 'those that waited for it follow it, others do not');
same(said.includes('/autoinscribe, /autopowercast'), true, 'and it says which');
same(powercast.auraLevel?.key, 'violet', 'the same aura as before');
await type('/autochannel aura max');
same(said.includes('your max aura (violet)'), true, 'and one more');
await type('/maxaura intense violet');
same([targets(), powercast.auraLevel?.key], [['max', 'max', 'max'], 'intense-violet'], 'all go up');
await type('/maxaura');
same(
  [said.includes('intense violet'), said.includes('/autochannel')],
  [true, true],
  'alone: says it'
);
for (const slip of ['/maxaura plaid', '/maxaura 200']) {
  await type(slip);
  same([failed(), maxAura.level?.key], [true, 'intense-violet'], `${slip}: changes nothing`);
}
// A scroll that waits goes on when the max comes down to the aura there is
inscriber.aura = () => findAuraLevel('violet');
await type('/autoinscribe yb 200');
inscriber.processServerLine("You're bright-eyed and bushy-tailed.");
same(inscriber.getState().waitingForAura, true, 'waits for the max');
await type('/autoinscribe');
same(said.includes('waiting for your max aura (intense violet) to inscribe'), true, 'and says so');
await type('/maxaura violet');
same(sent, ['inscribe yb 200'], 'and goes on with a lower one');
await type('/autoinscribe off');
await type('/maxaura off');
same([maxAura.level, targets()], [null, [null, null, null]], 'forgotten: nobody waits for it');
same(sanitizeMaxAura({ level: 'plaid' }), { level: null }, 'what was saved badly is none');
powercast.updateConfig({ auraTarget: before[1] });
channel.updateConfig({ auraTarget: before[2] });

// --- /autostudy --------------------------------------------------------------
const studies = () => {
  const s = study.getState();
  return s.active ? [s.spell, s.delaySeconds, s.times] : 'off';
};
await type('/autostudy on');
same([failed(), studies()], [true, 'off'], '"on" is no spell');
for (const [line, want, again] of [
  ['dpd', ['dpd', 0, 0], 'dpd'],
  ['dpd 3', ['dpd', 3, 0], 'dpd 3'],
  ['dpd 0 20', ['dpd', 0, 20], 'dpd 0 20'],
  ['lg in book 1.5s', ['lg in book', 1.5, 0], 'lg in book 1.5'],
] as const) {
  await type(`/autostudy ${line}`);
  same(studies(), want, `study ${line}`);
  await type('/autostudy off');
  await type('/autostudy');
  same(
    said.includes(`Start again: ${again}\r`) || said.includes(`Start again: ${again}\x1b`),
    true,
    `kept: ${again}`
  );
  await type('/autostudy on');
  same(studies(), want, `and again: ${line}`);
  await type('/autostudy off');
}
await type('/autostudy dpd 0 20');
await type('/autostudy delay 4');
same(studies(), ['dpd', 4, 20], 'the wait changes while it runs');
await type('/autostudy off');
await type('/autostudy on');
same(studies(), ['dpd', 4, 20], 'and stays');
await type('/autostudy off');
await type('/autostudy delay 0');
await type('/autostudy on');
same(studies(), ['dpd', 0, 20], 'and while it does not');
await type('/autostudy off');

// --- /autoconc ---------------------------------------------------------------
await type('/autoconc on');
same([failed(), conc.active], [true, false], 'nothing to do yet');
await type('/autoconc ambush ! bat;;hide');
same(
  [conc.active, sent, appSettings.autoConcAction],
  [true, ['conc'], 'ambush ! bat;;hide'],
  'an action starts at once, and is kept'
);
await type('/autoconc on');
same(sent, [], '"on" right after does not start it twice');
conc.processServerLine("You're bright-eyed and bushy-tailed.");
same(ran, ['ambush ! bat;;hide'], 'done once');
await type('/autoconc set combat allocation:left hand parry 50');
same(
  [conc.action, sent],
  ['set combat allocation:left hand parry 50', []],
  'the game\'s own "set" stays whole'
);
await type('/autoconc off');
await type('/autoconc on');
same(conc.active, true, 'on again');
await type('/autoconc off');

// --- /autorefresh, /autopowercast --------------------------------------------
await type('/autorefresh on');
same(failed(), true, 'nobody to refresh');
await type('/autorefresh add jane');
await type('/autorefresh add bob @150');
await type('/autorefresh power 300');
same(
  [
    refresh.getState().power,
    refresh.getState().targets.map((t) => [t.name.toLowerCase(), t.power]),
  ],
  [
    300,
    [
      ['jane', null],
      ['bob', 150],
    ],
  ],
  'who and how strong'
);
await type('/autorefresh on');
same(refresh.getState().active, true, 'refresh on');
await type('/autorefresh off');
await type('/autorefresh anie');
same([failed(), refresh.getState().targets.length], [true, 2], 'a slip adds nobody');
await type('/autopowercast item orb');
await type('/autopowercast set container old pack');
await type('/autopowercast channels 5');
await type('/autopowercast set power 120');
await type('/autopowercast delay 3');
await type('/autopowercast modifier -5');
const focus = powercast.getConfig();
same(
  [
    focus.item,
    focus.container,
    focus.channelCount,
    focus.channelPower,
    focus.delaySec,
    focus.modifier,
  ],
  ['orb', 'old pack', 5, 120, 3, -5],
  'the focus, both ways'
);
await type('/autopowercast pause');
same([failed(), said.includes('not running')], [false, true], 'nothing to pause');
await type('/autopowercast student jane');
same(powercast.getConfig().student, 'jane', 'a student');
await type('/autopowercast student off');
same(powercast.getConfig().student, '', 'nobody');
await type('/autopowercast channels');
same([failed(), powercast.getConfig().channelCount], [true, 5], 'a setting without its value');

await type('/autochannel on');
same(failed(), true, 'nothing to fill yet');
await type('/autochannel pearl 5');
same(
  [channel.getState().active, channel.getState().item, channel.getState().goal, sent],
  [true, 'pearl', 5, ['channel 17 pearl']],
  'what to fill, and how far'
);
await type('/autopowercast on');
same([failed(), powercast.active], [true, false], 'not both at once');
await type('/autochannel off');
await type('/autochannel power 20');
await type('/autochannel delay 40');
await type('/autochannel casts off');
await type('/autochannel aura dim_violet');
await type('/autochannel stored 2.5');
const fill = channel.getState();
same(
  [fill.power, fill.delaySec, fill.goal, fill.auraTarget, said.includes('2.5 scints')],
  [20, 40, 0, 'dim-violet', true],
  'its settings'
);
await type('/autochannel power lots');
same([failed(), channel.getState().active], [true, false], 'a slip starts nothing');
await type('/autochannel');
same(said.includes('/autochannel pearl 5'), true, 'examples');

for (const name of ['cast', 'inscribe', 'study', 'conc', 'refresh', 'powercast', 'channel']) {
  await type(`/auto${name}`);
  same([failed(), said.includes('OFF')], [false, true], `/auto${name} alone says how it stands`);
  same(
    [said.includes(`/auto${name} on`), said.includes('<')],
    [true, false],
    'with examples to copy'
  );
}

// --- /movemode ---------------------------------------------------------------
for (const [line, to] of [
  ['/movemode', 'next'],
  ['/movemode lead', 'leading'],
  ['/MOVEMODE  Walk ', 'normal'],
]) {
  moves = '';
  await type(line);
  same([moves, said], [to, ''], line);
}
moves = '';
await type('/movemode fly');
same(
  [moves, failed(), said.includes('/movemode lead'), said.includes('Leading')],
  ['', true, true, true],
  'an unknown mode changes nothing, and says what there is'
);

if (failures) {
  console.error(`${failures} of ${checks} failed`);
  process.exit(1);
}
console.log(`PASS — ${checks} checks: the /auto commands`);
process.exit(0);
