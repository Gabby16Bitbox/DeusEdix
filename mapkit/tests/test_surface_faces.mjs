// Face selection's recent textures and Grow in the Surface tools (static/surface-ui.js), on three.js meshes as the
// editor builds them (positions three a triangle, userData.faces the face of each): a texture put by a drag or the
// Texture list comes first on the strip, one put from the strip keeps its place; each is one undo step; Grow takes the
// faces next to the selection as the 3D view shows them (a hidden mesh's are left out, a view mode's copies are not
// needed), in their plane or at any angle. The rows of the Texture Slip queued as one step, folded into those before
// them, refused when a face is locked or Save would refuse them; an operation on more faces than a row may name; the
// panel's operations refused in surfaces.py's words (a Pan of 0, 0 and a Scale of 1, 1 too); the panel's Slip; what to
// do with no face selected, in Face selection and outside it; each selected face's texture now (the Texture Slip's).
import test, { THREE } from './three.mjs';
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createSurfaceTools } from '../editor/static/surface-ui.js';
import { withRecent, slotOfDigit } from '../editor/static/recent-textures.js';
import { waitsForBuild, browserKey, PRESSABLE } from '../editor/static/build-progress.js';
import { ROW_LIMIT } from '../editor/static/texture-slip.js';

globalThis.document = { querySelector: () => ({ scrollTop: 0 }) };      // selectIds scrolls the right panel up
const square = (x0, y0, x1, y1, z = 0) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
// a mesh of polygons [face id, corners], each a fan as data.py writes them
function mesh(polys) {
  const pos = [], faces = [];
  for (const [id, pts] of polys) for (let k = 1; k < pts.length - 1; k++) { faces.push(id); for (const j of [0, k, k + 1]) pos.push(...pts[j]); }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  m.userData = { world: true, faces };
  return m;
}
// a floor (0) cut in two, the floor beyond it (1), a wall on its edge (2); in another mesh a floor beside it (3); panel:
// the Surface panel drawn (see panelPage), keyOf and slip as the page gives them
function setup({ canEditFace, panel = false, keyOf, slip, mappingOf, openPicker, refOf = null, arriving = () => false } = {}) {
  const scene = new THREE.Scene(), room = mesh([[0, square(0, 0, 128, 256)], [0, square(128, 0, 256, 256)], [1, square(256, 0, 512, 256)],
    [2, [[0, 0, 0], [0, 0, 128], [256, 0, 128], [256, 0, 0]]]]), side = mesh([[3, square(0, 256, 256, 512)]]);
  scene.add(room, side);
  const faces = [0, 1, 2, 3].map((i) => ({ brush: 'Brush' + i, poly: 0, tex: 'Pkg.Old', flags: 0, structure: '' }));
  const edits = {}, steps = [], said = [], logged = [], changed = [];
  let list = [];
  const tools = createSurfaceTools({ THREE, getEdits: () => edits, pushUndo: (label) => steps.push(label), setDirty() {}, deselect() {},
    status: (text, kind) => said.push([text, kind]), log: (line) => logged.push(line), escapeHtml: (s) => String(s), textures: () => [],
    canShowPanel: () => panel, canEditFace, onChange: (op) => changed.push(op), keyOf, slip, mappingOf, openPicker, arriving, ...(refOf ? { refOf } : {}),
    recent: { list: () => list, add: (ref) => { list = withRecent(list, ref); } } });
  tools.load(faces, [room, side]);
  // the triangle of each face: what a click on it hits
  const hit = (id) => { for (const m of [room, side]) { const t = m.userData.faces.indexOf(id); if (t >= 0) return { object: m, faceIndex: t }; } };
  const targets = () => edits.surfaces.at(-1).targets.map((t) => t.brush).sort();
  return { tools, edits, steps, said, logged, changed, hit, targets, room, side, recent: () => list };
}

test('a texture put by a drag comes first on the strip; one put from the strip keeps its place; one undo step each', () => {
  const s = setup();
  s.tools.pick(s.hit(0), false);
  assert.equal(s.tools.applyRecent(0), false);                                  // nothing on the strip yet
  assert.match(s.said.at(-1)[0], /No recent texture 1/);
  for (const ref of ['Pkg.Floor', 'Pkg.Wall', 'Pkg.Trim']) assert.equal(s.tools.applyTextureAtHit(s.hit(0), ref), true);
  assert.deepEqual(s.recent(), ['Pkg.Trim', 'Pkg.Wall', 'Pkg.Floor']);
  assert.deepEqual(s.steps, ['Face texture', 'Face texture', 'Face texture']);
  s.tools.pick(s.hit(1), true);                                                 // faces 0 and 1
  assert.equal(s.tools.applyRecent(2), true);
  assert.deepEqual(s.edits.surfaces.at(-1).args, ['Pkg.Floor']);
  assert.deepEqual(s.targets(), ['Brush0', 'Brush1']);
  assert.equal(s.steps.length, 4);
  assert.deepEqual(s.recent(), ['Pkg.Trim', 'Pkg.Wall', 'Pkg.Floor']);           // the strip as it was
  assert.match(s.said.at(-1)[0], /^Floor on 2 faces/);
  assert.equal(s.tools.applyRecent(7), false);                                  // an empty place: nothing done
  assert.equal(s.steps.length, 4);
  s.tools.clear();
  assert.equal(s.tools.applyRecent(0), false);                                  // no faces selected
  assert.equal(s.steps.length, 4);
});

test('Grow: the faces next to the selection in its plane, every neighbour at any angle, as the 3D view shows them', () => {
  const s = setup();
  s.tools.grow(false);
  assert.match(s.said.at(-1)[0], /Select a face first/);
  s.tools.pick(s.hit(0), false);
  s.tools.grow(false);
  assert.equal(s.said.at(-1)[0], '2 faces added: 3 selected.');                  // the floor beyond, the floor beside
  s.tools.applyTextureAtHit(s.hit(0), 'Pkg.Floor');
  s.tools.applyRecent(0);
  assert.deepEqual(s.targets(), ['Brush0', 'Brush1', 'Brush3']);
  s.tools.grow(false);
  assert.match(s.said.at(-1)[0], /No face next to the selection lies in its plane/);
  s.tools.grow(true);
  assert.equal(s.said.at(-1)[0], '1 face added: 4 selected.');                   // the wall
  // each face's texture now, which the Texture Slip's walk takes: a queued one, else the one built
  assert.deepEqual(s.tools.selectedFaces().map(({ id, tex }) => [id, tex]), [[0, 'Pkg.Floor'], [1, 'Pkg.Floor'], [3, 'Pkg.Floor'], [2, 'Pkg.Old']]);
  // a mesh hidden (Isolate, the Show menu) is left out; one a view mode hides (Wireframe...) is not
  s.tools.pick(s.hit(0), false);
  s.side.visible = false;
  s.tools.grow(false);
  assert.equal(s.said.at(-1)[0], '1 face added: 2 selected.');
  s.side.userData.viewHidden = true; s.side.userData.shownBefore = true;
  s.tools.pick(s.hit(0), false);
  s.tools.grow(false);
  assert.equal(s.said.at(-1)[0], '2 faces added: 3 selected.');
  // moved since the Rebuild: where it is seen now
  s.side.visible = true; s.side.userData.viewHidden = false;
  s.side.position.set(0, 0, 64);
  s.tools.pick(s.hit(0), false);
  s.tools.grow(true);
  assert.equal(s.said.at(-1)[0], '2 faces added: 3 selected.');                  // the floor beyond, the wall; not the side
});

test('the Texture Slip\'s rows: one undo step, folded into the pan and scale rows before them, refused when locked or too many', () => {
  const s = setup(), A = { brush: 'Brush0', poly: 0 }, C = { brush: 'Brush2', poly: 0 };
  s.tools.pick(s.hit(0), false);
  s.tools.pick(s.hit(2), true);
  assert.deepEqual(s.tools.selectedFaces().map(({ id, face }) => [id, face.brush]), [[0, 'Brush0'], [2, 'Brush2']]);
  const slip = [{ op: 'scale', args: [2, 2], targets: [A, C] }, { op: 'pan', args: [3, 1], targets: [A] }, { op: 'pan', args: [5, 0], targets: [C] }];
  assert.deepEqual(s.tools.queueRows(slip, 'Slip the texture', 'Texture slip: x2.'), { left: ROW_LIMIT - 3 });
  assert.deepEqual([s.steps, s.logged, s.changed, s.edits.surfaces], [['Slip the texture'], ['Texture slip: x2.'], ['slip'], slip]);
  // the same faces slipped back to their size: folded into one pan row each, the map's room back
  const back = [{ op: 'scale', args: [0.5, 0.5], targets: [A, C] }, { op: 'pan', args: [1, 0], targets: [A] }];
  assert.deepEqual(s.tools.queueRows(back, 'Slip the texture', 'Texture slip: x0.5.'), { left: ROW_LIMIT - 2 });
  assert.deepEqual(s.edits.surfaces, [{ op: 'pan', args: [4, 1], targets: [A] }, { op: 'pan', args: [5, 0], targets: [C] }]);
  assert.equal(s.steps.length, 2);
  assert.equal(s.tools.queueRows([], 'Slip the texture', ''), false);
  // a row Save would refuse, a queue past 4096 rows: refused, nothing queued, no undo step
  assert.equal(s.tools.queueRows([{ op: 'pan', args: [0.5, 0], targets: [A] }], 'Slip the texture', ''), false);
  assert.equal(s.said.at(-1)[0], 'Pan uses whole texels, between -32767 and 32767.');
  s.edits.surfaces = Array.from({ length: ROW_LIMIT - 1 }, () => ({ op: 'rotate', args: [], targets: [C] }));
  assert.equal(s.tools.queueRows(slip.slice(0, 2), 'Slip the texture', ''), false);
  assert.deepEqual(s.said.at(-1), ['The map can hold 4096 queued surface changes; this would make 4097: take some back first.', 'warn']);
  assert.equal(s.tools.queue('flip-u', [], [A]), true);                  // one more still fits
  assert.equal(s.tools.applyTextureAtHit(s.hit(0), 'Pkg.Floor'), false);
  assert.match(s.said.at(-1)[0], /^The map can hold 4096 queued surface changes; this would make 4097/);
  assert.equal(s.steps.length, 3);
  // a face of a locked structure: refused before anything is queued
  const locked = setup({ canEditFace: (f) => f.brush !== 'Brush2' });
  assert.equal(locked.tools.queueRows(slip, 'Slip the texture', ''), false);
  assert.deepEqual([locked.said.at(-1)[0], locked.steps, locked.edits.surfaces], ['Unlock the target structure before editing its surfaces.', [], undefined]);
  assert.equal(locked.tools.queue('flip-v', [], [{ brush: 'Brush2', poly: '*' }]), false);
  assert.equal(locked.tools.queue('flip-v', [], [A]), true);
});

test('no face selected: the recent textures and Grow say how to select some: a click in Face selection, its key outside it', () => {
  const s = setup({ keyOf: (id) => (id === 'faces' ? 'J' : '') });            // Settings > Keyboard shortcuts gave it J
  assert.equal(s.tools.applyRecent(0), false);                                  // object selection
  assert.deepEqual(s.said.at(-1), ['Select faces first: Alt+click one, or J and click.', 'warn']);
  s.tools.grow(false);
  assert.deepEqual(s.said.at(-1), ['Select a face first: Alt+click one, or J and click.', 'warn']);
  assert.equal(s.tools.noFaces('faces'), 'Select faces first: Alt+click one, or J and click.');   // the same on the tools object
  s.tools.toggle();                                                             // Face selection: its key would turn it off
  assert.equal(s.tools.applyRecent(0), false);
  assert.deepEqual(s.said.at(-1), ['Select faces first: click one (Shift+click adds).', 'warn']);
  s.tools.grow(true);
  assert.deepEqual(s.said.at(-1), ['Select a face first: click one (Shift+click adds).', 'warn']);
  assert.equal(s.tools.noFaces('faces'), 'Select faces first: click one (Shift+click adds).');      // what the Texture Slip says
  const plain = setup();                                                       // no key given: the editor's own
  plain.tools.grow(true);
  assert.equal(plain.said.at(-1)[0], 'Select a face first: Alt+click one, or Q and click.');
});

test('the panel\'s operations: refused in surfaces.py\'s words with false, a Pan of 0, 0 and a Scale of 1, 1 not queued', () => {
  const s = setup(), A = { brush: 'Brush0', poly: 0 };
  // checked once, as Save checks them (queueProblem), whatever refuses them: false, nothing queued
  for (const [op, args, why] of [['pan', [1.5, 0], 'Pan uses whole texels, between -32767 and 32767.'],
    ['pan', [NaN, 0], 'U and V must be finite numbers.'], ['scale', [0, 1], 'Scale factors must be between 0.001 and 1000.'],
    ['texture', ['Pkg.Bad name'], 'Choose a loaded texture by its package and name.']]) {
    assert.equal(s.tools.queue(op, args, [A]), false, op);
    assert.deepEqual(s.said.at(-1), [why, 'warn']);
  }
  // a Pan of 0, 0 and a Scale of 1, 1 change nothing: not a row taking room in the map's queue
  assert.equal(s.tools.queue('pan', [0, 0], [A]), false);
  assert.deepEqual(s.said.at(-1), ['Nothing to move: the texture is already there.', 'warn']);
  assert.equal(s.tools.queue('scale', [1, 1], [A]), false);
  assert.deepEqual(s.said.at(-1), ['Nothing to resize: the texture has that size already.', 'warn']);
  assert.equal(s.tools.queue('pan', [3, 0], []), false);                         // no faces
  assert.deepEqual([s.steps, s.edits.surfaces], [[], undefined]);
  // one of the two is enough
  assert.equal(s.tools.queue('pan', [0, 4], [A]), true);
  assert.equal(s.tools.queue('scale', [1, 2], [A]), true);
  assert.deepEqual(s.edits.surfaces.map((row) => [row.op, row.args]), [['pan', [0, 4]], ['scale', [1, 2]]]);
});

// the Surface panel in a stand-in page: #details takes its HTML, each element by its id kept (what the panel sets on it)
function panelPage() {
  const details = { innerHTML: '', querySelectorAll: () => [] }, byId = new Map();
  const element = (id) => { if (!byId.has(id)) byId.set(id, { id, value: '', hidden: false }); return byId.get(id); };
  return { details, element, document: { querySelector: (sel) => (sel === '#details' ? details : { scrollTop: 0 }), getElementById: element } };
}
test('the panel\'s Slip, with its key, turns the Slip tool on, and says how it works', () => {
  const page = panelPage(), before = globalThis.document, started = [];
  let key = 'Y';
  globalThis.document = page.document;
  try {
    const s = setup({ panel: true, keyOf: (id) => (id === 'faceslip' ? key : ''), slip: () => started.push('slip') });
    s.tools.pick(s.hit(0), false);
    assert.match(page.details.innerHTML, /<button id="sf-slip" [^>]*title="The Slip tool: drag a wall[^"]*">Drag it in the view \(Y\)<\/button>/);
    page.element('sf-slip').onclick();
    assert.deepEqual(started, ['slip']);
    key = 'J';                                                                   // Settings > Keyboard shortcuts gave it J
    s.tools.panel();
    assert.match(page.details.innerHTML, />Drag it in the view \(J\)<\/button>/);
  } finally { globalThis.document = before; }
});

// Size and Position say how the texture lies: a number typed is what it is then, whatever it was, on every face
test('the panel\'s Size and Position: what is typed is what the texture has, Enter or leaving the field applies it, one undo step', () => {
  const page = panelPage(), before = globalThis.document;
  globalThis.document = page.document;
  try {
    // the faces' mappings with their queued rows, as the preview gives them: face 0 at 100%, face 1 at 200%, 2 not known
    const built = [{ u: [1, 0, 0], v: [0, 1, 0], pan: [5, 0] }, { u: [0.5, 0, 0], v: [0, 0.5, 0], pan: [0, 0] }];
    const s = setup({ panel: true, mappingOf: (id) => {
      if (!built[id]) return null;
      const m = { u: [...built[id].u], v: [...built[id].v], pan: [...built[id].pan] };
      for (const r of s.edits.surfaces || []) if (r.targets.some((t) => t.brush === 'Brush' + id)) {
        if (r.op === 'scale') { m.u = m.u.map((x) => x / r.args[0]); m.v = m.v.map((x) => x / r.args[1]); }
        if (r.op === 'pan') m.pan = m.pan.map((x, i) => x + r.args[i]);
      }
      return m;
    } });
    const el = page.element, html = () => page.details.innerHTML, shown = (id) => new RegExp(`id="${id}"[^>]* value="([^"]*)"`).exec(html())?.[1];
    const typed = (id, value) => { el(id).value = value; el(id).onkeydown({ key: 'Enter', preventDefault() {} }); };
    // the stand-in page keeps an element by its id: its value is the one the panel wrote
    const draw = () => { for (const id of ['sf-size', 'sf-size-u', 'sf-size-v', 'sf-pan-u', 'sf-pan-v']) el(id).value = shown(id) ?? ''; s.tools.panel(); };
    s.tools.pick(s.hit(0), false); draw();
    assert.deepEqual([shown('sf-size'), shown('sf-pan-u'), shown('sf-pan-v')], ['100', '5', '0']);
    typed('sf-size', '200'); draw();
    assert.deepEqual([shown('sf-size'), s.edits.surfaces.map((r) => [r.op, r.args])], ['200', [['scale', [2, 2]]]]);
    typed('sf-size', '200'); assert.equal(s.steps.length, 1);                     // the same number: nothing
    typed('sf-size', '50'); draw();
    assert.deepEqual([shown('sf-size'), s.edits.surfaces.map((r) => [r.op, r.args])], ['50', [['scale', [0.5, 0.5]]]]);     // folded
    typed('sf-pan-u', '12'); draw();
    assert.deepEqual([shown('sf-pan-u'), s.edits.surfaces.at(-1)], ['12', { op: 'pan', args: [7, 0], targets: [{ brush: 'Brush0', poly: 0 }] }]);
    assert.deepEqual(s.steps, ['Scale the texture', 'Scale the texture', 'Pan the texture']);
    // two faces of different sizes: mixed, and the number typed gives both that size
    s.edits.surfaces = [];
    s.tools.pick(s.hit(0), false); s.tools.pick(s.hit(1), true); draw();
    assert.deepEqual([shown('sf-size'), shown('sf-pan-u')], ['', '']);
    assert.match(html(), /placeholder="mixed"/);
    typed('sf-size', '100'); draw();
    assert.deepEqual([shown('sf-size'), s.edits.surfaces.map((r) => [r.op, r.args, r.targets.map((t) => t.brush)])], ['100', [['scale', [0.5, 0.5], ['Brush1']]]]);
    el('sf-larger').onclick(); draw(); assert.equal(shown('sf-size'), '125');
    el('sf-smaller').onclick(); draw(); assert.equal(shown('sf-size'), '100');
    // width and height apart, then together again: the height takes the width
    el('sf-apart').onclick(); draw();
    typed('sf-size-v', '300'); draw();
    assert.deepEqual([shown('sf-size-u'), shown('sf-size-v'), shown('sf-size')], ['100', '300', undefined]);
    el('sf-apart').onclick(); draw(); assert.equal(shown('sf-size'), '100');
    // a face whose mapping is not known: 100% is as it was built
    s.edits.surfaces = [];
    s.tools.pick(s.hit(2), false); draw(); assert.equal(shown('sf-size'), '100');
    typed('sf-size', '150'); draw();
    assert.deepEqual([shown('sf-size'), s.edits.surfaces.at(-1).args], ['150', [1.5, 1.5]]);
  } finally { globalThis.document = before; }
});

test('Size\'s slider: the faces follow it, one undo step for the whole drag', () => {
  const page = panelPage(), before = globalThis.document;
  globalThis.document = page.document;
  try {
    const s = setup({ panel: true }), slider = page.element('sf-size-slider');
    s.tools.pick(s.hit(0), false);
    for (const v of [0.2, 0.7, 1, 2]) { slider.value = String(v); slider.oninput(); }
    assert.equal(page.element('sf-size').value, 400);
    assert.deepEqual([s.steps, s.edits.surfaces.map((r) => r.args)], [['Scale the texture'], [[4, 4]]]);
    slider.value = '1'; slider.oninput(); slider.onchange();
    assert.deepEqual([s.steps.length, s.edits.surfaces.map((r) => r.args)], [1, [[2, 2]]]);
    slider.value = '0'; slider.oninput(); slider.onchange();                     // another drag: another step
    assert.deepEqual([s.steps.length, s.edits.surfaces], [2, []]);
    assert.match(s.logged.at(-1), /^Texture size: 100% on 1 face\. Rebuild/);
    const locked = setup({ panel: true, canEditFace: () => false });
    locked.tools.pick(locked.hit(0), false); slider.value = '1'; slider.oninput();
    assert.deepEqual([locked.steps, locked.edits.surfaces], [[], undefined]);
  } finally { globalThis.document = before; }
});

test('the panel\'s texture goes on at once: the ones tried in the picker take each other\'s place; everywhere, on the faces that had it', () => {
  const page = panelPage(), before = globalThis.document, opened = [];
  globalThis.document = page.document;
  try {
    const s = setup({ panel: true, openPicker: (input) => opened.push(input.id) }), field = page.element('sf-texture');
    const put = (ref, id = 'sf-texture') => { page.element(id).value = ref; page.element(id).onchange(); };
    const queued = () => s.edits.surfaces.map((r) => [r.args[0], r.targets.length]);
    s.tools.pick(s.hit(0), false);
    put('Old'); assert.equal(s.edits.surfaces, undefined);                        // what it has, by its short name: nothing
    put('Pkg.A'); put('Pkg.B'); put('Pkg.C');
    assert.deepEqual([queued(), s.steps.length], [[['Pkg.C', 1]], 3]);             // one row, each try undone on its own
    s.tools.queue('rotate'); put('Pkg.D');                                         // something else since: a row of its own
    assert.deepEqual(s.edits.surfaces.map((r) => r.args[0]), ['Pkg.C', undefined, 'Pkg.D']);
    s.tools.pick(s.hit(1), false);
    page.element('sf-replace').onclick();
    assert.deepEqual(opened, ['sf-replace-with']);
    put('Pkg.X', 'sf-replace-with'); put('Pkg.Y', 'sf-replace-with');
    assert.deepEqual(queued().at(-1), ['Pkg.Y', 3]);                               // faces 1, 2, 3: not 0, which has Pkg.D
    assert.equal(s.edits.surfaces.length, 4);
    void field;
  } finally { globalThis.document = before; }
});

test('a typed texture no package has is refused, said, and the field goes back: the Rebuild would stop on it', async () => {
  const page = panelPage(), before = globalThis.document, asked = [];
  globalThis.document = page.document;
  try {
    let later = null;
    const known = { brick: 'Pkg.Walls.Brick', 'pkg.walls.brick': 'Pkg.Walls.Brick' };
    const s = setup({ panel: true, refOf: (name) => { asked.push(name); return later ? later(name) : known[name.toLowerCase()] ?? null; } });
    const put = (ref) => { page.element('sf-texture').value = ref; page.element('sf-texture').onchange(); };
    s.tools.pick(s.hit(0), false);
    put('Nowhere'); put('Pkg.Walls.Nowhere');
    assert.equal(s.edits.surfaces, undefined);
    assert.match(s.said.at(-1)[0], /^No texture is called Pkg\.Walls\.Nowhere: click the picture/);
    put('brick');
    assert.deepEqual(s.edits.surfaces.map((r) => r.args[0]), ['Pkg.Walls.Brick']);  // its whole name, whatever was typed
    later = async (name) => known[name.toLowerCase()] ?? null;                      // the game's list still being read
    s.tools.pick(s.hit(1), false); put('nothing'); await null; await null; await null;
    assert.equal(s.edits.surfaces.length, 1);
    put('BRICK'); await null; await null; await null;
    assert.equal(s.edits.surfaces.at(-1).args[0], 'Pkg.Walls.Brick');
    assert.deepEqual(asked, ['Nowhere', 'Pkg.Walls.Nowhere', 'brick', 'nothing', 'BRICK']);
  } finally { globalThis.document = before; }
});

test('while a texture is read from the game the panel says so; its picture come, the last line and the recent ones only', () => {
  const page = panelPage(), before = globalThis.document; let coming = true;
  globalThis.document = page.document;
  try {
    const s = setup({ panel: true, arriving: (ref) => coming && ref === 'Pkg.New' });
    s.tools.pick(s.hit(0), false); page.element('sf-texture').value = 'Pkg.New'; page.element('sf-texture').onchange();
    assert.match(page.details.innerHTML, /Reading the texture from the game/);
    coming = false; s.tools.pictureCame();
    assert.match(page.element('sf-note').innerHTML, /^1 change here\. The view shows changes at once/);
  } finally { globalThis.document = before; }
});

test('an operation on more faces than a row may name: rows of 8192, one undo step', () => {
  const s = setup(), many = Array.from({ length: 8197 }, (_, i) => ({ brush: 'Brush9', poly: i }));
  assert.equal(s.tools.queue('shadows', ['high'], many), true);
  assert.deepEqual(s.edits.surfaces.map((row) => [row.op, row.targets.length]), [['shadows', 8192], ['shadows', 5]]);
  assert.deepEqual(s.steps, ['Shadow detail']);
  assert.match(s.logged.at(-1), /^Shadow detail: high: 8197 face targets/);
});

// app.js's keyboard handler (from its flying keys to its end) with the page's few things it reads: in Face selection
// Alt+1…9 and Alt+0 put a recent texture on (not while a Rebuild runs), Alt+G and Alt+Shift+G grow; outside it Alt+1…9
// are the selection slots' still; Ctrl+Alt+digit keeps a selection in both; nothing while typing
nodeTest('the keys of Face selection in the 3D view, and the selection slots outside it', () => {
  const app = readFileSync(new URL('../editor/static/app.js', import.meta.url), 'utf8');
  const body = (name) => { const i = app.indexOf(`function ${name}(`); return app.slice(i, app.indexOf('\n}', i) + 2); };
  const i = app.indexOf('const MOVE = {'), j = app.indexOf("$('#lightmode').onchange", i);
  const done = [];
  const c = vm.createContext({ script: 'fixture', mapName: 'fixture', gameView: null, projectHub: null, textureTransfer: null, propertySlider: null,
    inspectorDrag: null, cancelNumberScrub: null, buildJob: null, placing: null, cam: { look: false, keys: {} }, document: { querySelector: () => null }, slotOfDigit,
    waitsForBuild, browserKey, PRESSABLE, status: (text) => done.push('status ' + text),
    surfaceTools: { mode: true, applyRecent: (slot) => done.push('texture ' + slot), grow: (any) => done.push('grow ' + any) },
    recallSelection: (n) => done.push('recall ' + n), keepSelection: (n) => done.push('keep ' + n),
    window: { addEventListener: (type, fn) => { if (type === 'keydown') c.keydown = fn; },
      __menubar: { comboOf: (e) => (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + e.code.replace(/^(Digit|Key)/, '') } } });
  vm.runInContext([body('rebuildWaits'), body('waitsForRebuild'), body('buildKeyGate'), app.slice(i, j)].join('\n'), c);
  const press = (code, mods = {}, target = { tagName: 'CANVAS' }) => {
    done.length = 0;
    c.keydown({ key: code.startsWith('Digit') ? code.slice(5) : code.slice(3).toLowerCase(), code, ctrlKey: false, altKey: false, shiftKey: false,
      ...mods, target, preventDefault() {} });
    return [...done];
  };
  assert.deepEqual(press('Digit3', { altKey: true }), ['texture 2']);
  assert.deepEqual(press('Digit0', { altKey: true }), ['texture 9']);
  assert.deepEqual(press('KeyG', { altKey: true }), ['grow false']);
  assert.deepEqual(press('KeyG', { altKey: true, shiftKey: true }), ['grow true']);
  assert.deepEqual(press('Digit3', { altKey: true, ctrlKey: true }), ['keep 3']);
  assert.deepEqual(press('Digit3', { altKey: true }, { tagName: 'DIV', isContentEditable: true }), ['recall 3']);   // not Face selection's
  assert.deepEqual(press('Digit3', { altKey: true }, { tagName: 'INPUT' }), []);
  // a Rebuild running: a recent texture waits for it (Alt+0 waits at the gate), Grow only selects
  c.buildJob = { map: 'fixture' };
  assert.match(press('Digit3', { altKey: true })[0], /^status Rebuilding fixture: applying a texture waits/);
  assert.match(press('Digit0', { altKey: true })[0], /^status Rebuilding fixture: editing waits/);
  assert.deepEqual(press('KeyG', { altKey: true }), ['grow false']);
  c.buildJob = null;
  // Face selection off: the selection slots
  c.surfaceTools.mode = false;
  assert.deepEqual(press('Digit3', { altKey: true }), ['recall 3']);
  assert.deepEqual(press('Digit0', { altKey: true }), []);
});
