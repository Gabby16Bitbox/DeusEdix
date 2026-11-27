// Dr. Hale's tutorial brought up to date (27 Nov 2026): the words of today's editor, the two Try it exercises, the
// lesson objects named in the rules ("Door", not "Moving block"). Write-up: backup/20261127_tutorial/README.md
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lessonCues } from '../editor/static/tutorial-cues.js';
import { withPublishedLayout, exerciseOnly } from '../editor/static/published-layout.js';
import { phaseIds, phaseBlocksIn, ownPhases, phaseMoved, phaseEntered, patternPlaced } from '../editor/static/tutorial-checks.js';

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const T = read('../tutorial/tutorial.json');
const tips = read('../tutorial/tips.json');
const layout = read('../tutorial/layout_defaults.json');

test('the texts use the words of the editor as it is now', () => {
  const words = T.steps.map((s) => `${s.title} ${s.text} ${s.complete || ''}`).join('\n') + tips.map((t) => t.text).join('\n');
  for (const old of ['Connect to...', 'Dialogues...', 'Properties', 'Window > Console', 'its Interactions',
    'Revision.log', 'DeusEdixMaps', 'Story and flags'])
    assert.ok(!words.includes(old), `still says "${old}"`);
  assert.ok(T.steps.every((s) => s.title !== 'Interactions'));
});

test('the Try it exercises: the door, the bomb, the mission, the keycard', () => {
  const tried = T.steps.filter((s) => s.check.startsWith('tried:'));
  assert.deepEqual(tried.map((s) => [s.room, !!s.advanced]), [[2, false], [9, true], [12, true], [13, true]]);
  for (const s of tried) assert.equal(s.show, 'select:' + s.check.split(':')[1]);
  // each right after the rule it tries
  const at = (check) => T.steps.findIndex((s) => s.check === check);
  assert.equal(at('tried:TutorialButton'), at('link:TutorialButton:open:TutorialDoor') + 1);
  assert.equal(at('tried:TutorialArmPanel'), at('link:TutorialDefusePad:timerstop:TutorialFuse') + 1);
});

function fixture(actor) {
  const nodes = new Map();
  const env = { __editor: { selected: { userData: { actor: { name: actor } } }, edits: {} } };
  const doc = { querySelectorAll: (s) => nodes.get(s) || [] };
  const put = (s) => nodes.set(s, [{ value: '', getClientRects: () => [1], closest: () => null }]);
  return { env, doc, put, nodes };
}

test('Try it: the cue goes Graph, then its tab, then something to make happen', () => {
  const step = T.steps.find((s) => s.check === 'tried:TutorialButton');
  const f = fixture('TutorialButton');
  assert.deepEqual(lessonCues(step, f.env, f.doc).selectors, ['[data-lkopen="graph"]']);
  f.put('.lw-tab[data-view="try"]');
  assert.deepEqual(lessonCues(step, f.env, f.doc).selectors, ['.lw-tab[data-view="try"]']);
  f.put('.lw-tab[data-view="try"].on');
  assert.deepEqual(lessonCues(step, f.env, f.doc).selectors, ['.lt-happen button']);
  // the Logic window docked at the bottom behind another tab (the default layout): its Logic tab first
  const docked = fixture('TutorialButton');
  docked.put('#ws-panel-logic[hidden] .lw-tabs');
  assert.deepEqual(lessonCues(step, docked.env, docked.doc).selectors, ['#ws-tab-logic']);
  const other = fixture('TutorialCrate');                  // another object selected: back to the button
  assert.deepEqual(lessonCues(step, other.env, other.doc).selectors, []);
  other.put('.lw-tab[data-view="try"]');                   // even with the Logic tab open: the object first
  assert.deepEqual(lessonCues(step, other.env, other.doc).selectors, []);
});

test('the first lesson (fly around) points at nothing: no "Click here" on the floor', () => {
  const step = { ...T.steps[0], trainingRoom: { camera: { at: [0, 0, 0] } } };
  assert.equal(step.check, 'fly');
  const cue = lessonCues(step, fixture('Nothing').env, fixture('Nothing').doc);
  assert.deepEqual(cue.selectors, []);
  assert.equal(cue.world, null);
  assert.equal(cue.hint, '');
});

test('the door lesson keeps Hale\'s panel off the button and both door leaves', () => {
  const step = T.steps.find((s) => s.check === 'link:TutorialButton:open:TutorialDoor');
  assert.deepEqual(step.keepClear, ['TutorialButton', 'TutorialDoor', 'TutorialDoorRight']);
  const focus = fs.readFileSync(new URL('../editor/static/tutorial-focus.js', import.meta.url), 'utf8');
  assert.match(focus, /cues\.lesson\?\.keepClear/);
});

// The game's own rule (measured on its levels, 55 of 64 computers with a chair): a ComputerPersonal or an
// OfficeChair has the other one 90 degrees to the right of its yaw, at yaw - 16384. The layout once had
// the screens at yaw 0, their backs to the chairs.
test('every computer of the lessons faces its chair, and the chair faces it back', () => {
  const moved = Object.values(layout.edits.moved);
  const quarter = (from, to) => Math.round(((Math.atan2(to.loc[1] - from.loc[1], to.loc[0] - from.loc[0]) * 32768 / Math.PI
    - from.rot[1]) % 65536 + 65536) % 65536 / 16384) % 4;
  const computers = moved.filter((a) => a.cls === 'ComputerPersonal');
  assert.equal(computers.length, 4);
  for (const pc of computers) {
    const chair = moved.filter((a) => a.cls === 'OfficeChair')
      .map((a) => [Math.hypot(a.loc[0] - pc.loc[0], a.loc[1] - pc.loc[1]), a]).sort((a, b) => a[0] - b[0])[0];
    assert.ok(chair[0] < 100, 'a chair at the desk');
    assert.equal(quarter(pc, chair[1]), 3, 'the chair in front of the screen');
    assert.equal(quarter(chair[1], pc), 3, 'the chair turned to the desk');
    assert.equal(pc.loc[0], chair[1].loc[0], 'straight in front');
  }
});

test('the lesson objects have names in the stock layout, and a recruit\'s own name wins', () => {
  const names = layout.edits.editorNames;
  assert.equal(names.TutorialDoor, 'Door');
  assert.equal(names.TutorialArmPanel, 'Arm panel');
  const merged = withPublishedLayout({ editorNames: { TutorialDoor: 'Front door' } }, layout.edits);
  assert.equal(merged.editorNames.TutorialDoor, 'Front door');
  assert.equal(merged.editorNames.TutorialVault, 'Vault door');
  // the stock names are not the recruit's work: an untouched name is not saved as an exercise edit
  const mine = exerciseOnly(withPublishedLayout({}, layout.edits), layout.edits);
  assert.deepEqual(mine.editorNames, {});
  // a deleted object stays deleted (a value that is not an object is kept as it is)
  assert.equal(withPublishedLayout({ deleted: { Plant1: true } }, layout.edits).deleted.Plant1, true);
});

// ---- the operations room and the armoury (27 Nov 2026)
test('two rooms more in the advanced wing, graduation in the armoury', () => {
  assert.deepEqual(T.rooms.slice(-2), ['Operations room', 'Armoury']);
  assert.equal(T.layout.length, T.rooms.length);
  assert.equal(T.passages.length, T.rooms.length - 1);
  const last = T.steps.at(-1);
  assert.equal(last.title, 'Graduation');
  assert.equal(last.room, 13);
  assert.ok(T.steps.filter((s) => s.room >= 12).every((s) => s.advanced));
  for (const kind of ['phases:12:3', 'phasemove:TutorialBriefingButton', 'phaseenter:12:2',
    'pattern:keycard-door:keycard=TutorialKeycard,door=TutorialArmouryDoor'])
    assert.ok(T.steps.some((s) => s.check === kind), kind);
  for (const n of ['TutorialBriefingButton', 'TutorialKeycard', 'TutorialArmouryDoor']) assert.ok(layout.edits.editorNames[n], n);
});

test('a mission in phases: the block in the room, its three phases, the button, the start of the second', () => {
  assert.deepEqual(phaseIds('"Briefing, Retrieval, Extraction"'), ['Briefing', 'Retrieval', 'Extraction']);
  assert.deepEqual(phaseIds('Go home, 2nd try, go home'), ['Go_home', 'X_2nd_try']);
  // a new Phases block comes with Start, Middle, End: the recruit's own three are asked for
  assert.equal(ownPhases(['Start', 'Middle', 'End'], 3), false);
  assert.equal(ownPhases(['Briefing', 'Retrieval'], 3), false);
  assert.equal(ownPhases(['Briefing', 'Retrieval', 'Extraction'], 3), true);
  const room = T.layout[12];
  const edits = { added: [{ name: 'UCEdit4', cls: 'DeusEdix.UCBPhases', loc: [-1900, 420, 40], props: {} },
    { name: 'UCEdit5', cls: 'UCBPhases', loc: [0, 0, 40], props: { Phases: 'A, B, C' } }],
    props: { UCEdit4: { Phases: 'Briefing, Retrieval, Extraction' } }, links: [] };
  const blocks = phaseBlocksIn(edits, room);
  assert.deepEqual(blocks, [{ name: 'UCEdit4', phases: ['Briefing', 'Retrieval', 'Extraction'] }]);   // not the one in reception
  assert.equal(phaseMoved(edits, blocks, 'TutorialBriefingButton'), false);
  edits.links.push({ id: 'L1', src: 'TutorialBriefingButton', when: 'used', do: [{ verb: 'input', target: 'UCEdit4', a: 'Next' }] });
  assert.equal(phaseMoved(edits, blocks, 'TutorialBriefingButton'), true);
  edits.links.push({ id: 'L2', src: 'UCEdit4', when: 'output', port: 'Enter_Retrieval', do: [] });
  assert.equal(phaseEntered(edits, blocks, 2), false);                     // a rule with no step yet
  edits.links[1].do.push({ verb: 'message', target: '', delay: 0 });
  assert.equal(phaseEntered(edits, blocks, 2), false);                     // the message without its words yet
  edits.links[1].do[0].a = 'Get the keycard on the duty desk.';
  assert.equal(phaseEntered(edits, blocks, 2), true);
  assert.equal(phaseEntered(edits, blocks, 1), false);
  edits.deleted = { UCEdit4: true };
  assert.deepEqual(phaseBlocksIn(edits, room), []);
});

test('the armoury: the Keycard door placed with the keycard and the shutter', () => {
  const want = { keycard: 'TutorialKeycard', door: 'TutorialArmouryDoor' };
  assert.equal(patternPlaced({}, 'keycard-door', want), false);
  const edits = { logic: { instances: [{ id: 'P1', pattern: 'keycard-door', v: 1, slots: { keycard: 'TutorialKeycard', door: 'TutorialDoor', reminder: 'UCEdit9' } }] } };
  assert.equal(patternPlaced(edits, 'keycard-door', want), false);         // the wrong door
  edits.logic.instances[0].slots.door = 'TutorialArmouryDoor';
  assert.equal(patternPlaced(edits, 'keycard-door', want), true);
});

test('the pattern cue goes Graph, Patterns, Place..., the places, Place', () => {
  const step = { ...T.steps.find((s) => s.check.startsWith('pattern:')), trainingRoom: T.layout[13] };
  const f = fixture('TutorialArmouryDoor');
  assert.deepEqual(lessonCues(step, f.env, f.doc).selectors, ['[data-lkopen="graph"]']);
  f.put('.lw-patsbtn');
  assert.deepEqual(lessonCues(step, f.env, f.doc).selectors, ['.lw-patsbtn']);
  f.put('.lw-pats .lw-pat');
  assert.deepEqual(lessonCues(step, f.env, f.doc).selectors, ['.lw-pats .lw-pat[data-slug="keycard-door"] [data-pat="choose"]']);
  f.put('.lw-pats .lw-pat.open[data-slug="keycard-door"]');
  assert.deepEqual(lessonCues(step, f.env, f.doc).selectors, ['.lw-pats [data-pat="place"]']);
});
