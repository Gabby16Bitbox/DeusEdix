// The 3D view's toolbar (static/viewport-toolbar.js, on a stand-in page): the tools, one lit at a time; the Show menu, its
// rows and its page Kinds of objects; Esc closes the list open (Show, a step's list), and only it: the editor's own Esc
// (the end of a placing, an empty selection) waits for the next one.
import test from 'node:test';
import assert from 'node:assert/strict';

// the few parts of a page the toolbar uses: an element finds the same element again for a selector
function element() {
  const found = new Map();
  return { dataset: {}, style: {}, attrs: {}, children: [], innerHTML: '', textContent: '', value: '', title: '', hidden: false,
    classList: { add() {}, remove() {}, toggle() {} }, firstElementChild: { textContent: '' },
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, addEventListener() {},
    appendChild(child) { child.parentElement = this; this.children.push(child); return child; },
    remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((x) => x !== this); this.parentElement = null; },
    contains(x) { for (let n = x; n; n = n.parentElement) if (n === this) return true; return false; },
    querySelector(sel) { if (!found.has(sel)) found.set(sel, Object.assign(element(), { parentElement: this })); return found.get(sel); },
    querySelectorAll: () => [] };
}
const listeners = {};
globalThis.document = { createElement: element, head: element(), body: element(), querySelector: () => null, activeElement: null,
  addEventListener() {} };
globalThis.window = { addEventListener(type, fn, capture) { (listeners[type] ||= []).push({ fn, capture }); } };
const { createViewportToolbar } = await import('../editor/static/viewport-toolbar.js');

const kinds = [{ id: 'light', label: 'Lights', icons: true, hidden: false, locked: false, noIcons: false }];
const bar = createViewportToolbar({ getMode: () => 'translate', getSnap: () => true, getSteps: () => ({ move: 16, rotate: 15 }), getIcons: () => true,
  getKinds: () => kinds, countKinds: () => ({ light: 3 }), getIconSize: () => 32, getNav: () => ({}), getSceneView: () => ({}), getLightMode: () => 'shaded' });
const button = (k) => bar.el.querySelector(`[data-vp="${k}"]`);
const holder = (k) => bar.el.querySelector(`[data-combo="${k}"]`);
// Esc pressed: what the 3D view's toolbar let through to the editor
function esc() {
  const e = { key: 'Escape', stopped: false, prevented: false, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
  for (const { fn, capture } of listeners.keydown || []) if (capture && !e.stopped) fn(e);
  return e;
}

// the list a menu shows now, and a click on one of its rows
const listOf = (b) => b.el.querySelector('[data-combo="show"]').children.at(-1);
const choose = (b, a) => listOf(b).onclick({ target: { closest: (sel) => (sel.includes('[data-a') ? { dataset: { a } } : null) } });
const press = (b, k) => b.el.querySelector(`[data-vp="${k}"]`).onclick({ stopPropagation() {} });
// a row as it is written: ticked, not to be chosen now, its words
const row = (b, a) => { const m = new RegExp(`<div data-a="${a}" role="menuitem" class="([^"]*)" title="([^"]*)"><span class="vp-check">(.*?)</span>([^<]*)`).exec(listOf(b).innerHTML); return m && { off: m[1] === 'vp-off', on: !!m[3], label: m[4], tip: m[2] }; };
const plain = { getMode: () => 'translate', getSnap: () => false, getSteps: () => ({ move: 16, rotate: 15 }), getIcons: () => true, getKinds: () => [],
  countKinds: () => ({}), getIconSize: () => 32, getNav: () => ({}), getSceneView: () => ({}), getLightMode: () => 'lit' };

test('Esc closes the Show menu, its Kinds of objects and a step\'s list, and the editor does not see it', () => {
  for (const [open, k] of [[() => press(bar, 'show'), 'show'], [() => { press(bar, 'show'); choose(bar, 'kinds'); }, 'show'],
    [() => holder('move').querySelector('button').onclick({ stopPropagation() {} }), 'move']]) {
    open();
    assert.equal(holder(k).children.length, 1, `${k}: open`);
    const first = esc();
    assert.equal(holder(k).children.length, 0, `${k}: closed`);
    assert.ok(first.stopped && first.prevented, `${k}: the placing and the selection stay`);
    const second = esc();
    assert.equal(second.stopped, false, `${k}: nothing open, the next Esc is the editor's`);
  }
});

test('other keys go on to the editor while a list is open', () => {
  press(bar, 'show');
  const e = { key: 'Delete', stopped: false, stopImmediatePropagation() { this.stopped = true; }, preventDefault() {} };
  for (const { fn } of listeners.keydown || []) fn(e);
  assert.equal(e.stopped, false);
  assert.equal(holder('show').children.length, 1);
  esc();
});

test('one tool is lit: the Slip tool or Textures while on, else the gizmo\'s', () => {
  let tool = 'gizmo';
  const b = createViewportToolbar({ ...plain, getFaces: () => tool !== 'gizmo', toggleFaces: () => { tool = tool === 'faces' ? 'gizmo' : 'faces'; },
    getSlip: () => tool === 'slip', toggleSlip: () => { tool = tool === 'slip' ? 'gizmo' : 'slip'; }, setMode: () => { tool = 'gizmo'; } });
  const lit = () => ['translate', 'rotate', 'scale', 'faces', 'slip'].filter((k) => b.el.querySelector(`[data-vp="${k}"]`).attrs['aria-pressed'] === 'true');
  assert.match(b.el.innerHTML, /data-vp="slip" class="vp-text vp-short" title="Slip \(Y\): drag a wall, floor or ceiling to slide its texture; [^"]*" aria-label="Slip">.*<span>Slip<\/span>/);
  assert.deepEqual(lit(), ['translate']);
  press(b, 'slip'); assert.deepEqual(lit(), ['slip']);
  press(b, 'faces'); assert.deepEqual(lit(), ['faces']);
  press(b, 'rotate'); assert.deepEqual(lit(), ['translate']);              // getMode says translate here
});

test('the Show menu has everything the bar\'s pictures did, each with its name, and says what of the map is out of sight', () => {
  const done = [], view = { isolated: 0, hidden: 0, reveal: false, canIsolate: false, pilot: '', canPilot: false };
  let icons = true, kindsNow = [{ id: 'light', label: 'Lights', icons: true, hidden: false, locked: false, noIcons: false }];
  const b = createViewportToolbar({ ...plain, getIcons: () => icons, setIcons: (v) => { icons = v; }, getKinds: () => kindsNow, getGrid: () => true, setGrid: (v) => done.push(['grid', v]),
    getNav: () => ({ paths: true, walk: false }), setNavLayer: (k) => done.push(k), testRoute: () => done.push('route'), fillPaths: () => done.push('fill'),
    getSceneView: () => view, toggleIsolation: () => done.push('isolate'), toggleReveal: () => done.push('reveal'), togglePilot: () => done.push('pilot') });
  const show = b.el.querySelector('[data-vp="show"]');
  press(b, 'show');
  assert.deepEqual([...listOf(b).innerHTML.matchAll(/data-a="(\w+)"/g)].map((m) => m[1]), ['icons', 'grid', 'effects', 'audio', 'isolate', 'reveal', 'pilot', 'paths', 'walk', 'route', 'fill', 'kinds']);
  assert.deepEqual([row(b, 'icons').on, row(b, 'grid').on, row(b, 'paths').on, row(b, 'walk').on], [true, true, true, false]);
  assert.deepEqual([row(b, 'isolate').off, row(b, 'reveal').off, row(b, 'pilot').off], [true, true, true]);     // nothing selected, nothing hidden
  choose(b, 'isolate');
  assert.deepEqual(done, []);
  choose(b, 'icons');                                                      // a tick: the menu stays open and follows
  assert.equal(row(b, 'icons').on, false);
  assert.deepEqual([show.attrs['aria-pressed'], /\. Now icons hidden$/.test(show.title)], ['true', true]);
  choose(b, 'icons');
  assert.equal(show.attrs['aria-pressed'], 'false');
  choose(b, 'grid'); choose(b, 'walk');
  assert.deepEqual(done.splice(0), [['grid', false], 'walk']);
  Object.assign(view, { canIsolate: true, canPilot: true, hidden: 2 });
  kindsNow = [{ ...kindsNow[0], hidden: true }];
  b.refresh();
  assert.deepEqual([row(b, 'isolate').off, row(b, 'reveal').label, row(b, 'pilot').off], [false, 'Hidden objects (2)', false]);
  assert.match(show.title, /\. Now 1 hidden, 2 objects hidden with the eye$/);
  choose(b, 'pilot');                                                      // an action: the menu closes
  assert.deepEqual([done.splice(0), listOf(b)], [['pilot'], undefined]);
  for (const a of ['isolate', 'reveal', 'route', 'fill']) { press(b, 'show'); choose(b, a); assert.deepEqual([done.splice(0), listOf(b)], [[a], undefined]); }
  // its page: Kinds of objects, and back
  press(b, 'show'); choose(b, 'kinds');
  assert.match(listOf(b).innerHTML, /data-a="back"/);
  choose(b, 'back');
  assert.ok(row(b, 'icons'));
  esc();
});

// G25/G26: the views of the last rebuild are view-modes.js's (Lightmap detail with them), Effects a button pressed on and off
test('the views of the last rebuild come from VIEW_MODES, and Effects is switched on and off', () => {
  let on = false;
  const fx = createViewportToolbar({ ...plain, viewModes: [['wire', 'Wireframe'], ['lightmap', 'Lightmap detail']], getEffects: () => ({ on, shown: on }), setEffects: (v) => { on = v; } });
  assert.match(fx.el.innerHTML, /<optgroup label="Views of the last rebuild"><option value="wire">Wireframe<\/option><option value="lightmap">Lightmap detail<\/option><\/optgroup>/);
  press(fx, 'show');
  assert.equal(row(fx, 'effects').on, false);
  // what each game does (part B2 of batch 6): not "as their LightType, LightPeriod, LightPhase"
  assert.match(row(fx, 'effects').tip, /^Effects: in the Lit view, lamps pulse, blink, flicker and strobe as the project's game draws them \(a blink at random, a flickering lamp dark in Revision\), coronas glow/);
  choose(fx, 'effects');
  assert.deepEqual([on, row(fx, 'effects').on], [true, true]);
  choose(fx, 'effects');
  assert.equal(on, false);
  esc();
});

// G27: Hear the map, after Effects, switched on and off
test('Hear the map is a row switched on and off', () => {
  let on = false;
  const b = createViewportToolbar({ ...plain, getAudio: () => ({ on }), setAudio: (v) => { on = v; } });
  press(b, 'show');
  assert.deepEqual([row(b, 'audio').label, row(b, 'audio').on], ['Hear the map', false]);
  choose(b, 'audio');
  assert.deepEqual([on, row(b, 'audio').on], [true, true]);
  choose(b, 'audio');
  assert.equal(on, false);
  esc();
});

// issue 2 of the public repository: how to edit a wall's texture was not to be found
test('Textures is a button of the toolbar, with its name, pressed while Face selection is on', () => {
  let on = false;
  const tx = createViewportToolbar({ getMode: () => 'translate', getSnap: () => false, getSteps: () => ({ move: 16, rotate: 15 }),
    getIcons: () => true, getKinds: () => [], countKinds: () => ({}), getIconSize: () => 32, getNav: () => ({}), getSceneView: () => ({}),
    getLightMode: () => 'lit', getFaces: () => on, toggleFaces: () => { on = !on; } });
  assert.match(tx.el.innerHTML, /data-vp="faces" class="vp-text" title="Textures \(Q\): click a wall[^"]*"[^>]*>.*<span>Textures<\/span>/);
  const faces = tx.el.querySelector('[data-vp="faces"]');
  assert.equal(faces.attrs['aria-pressed'], 'false');
  faces.onclick();
  assert.deepEqual([on, faces.attrs['aria-pressed']], [true, 'true']);
});
