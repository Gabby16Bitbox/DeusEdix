// The Slip tool (static/texture-slip-tool.js) and the 3D view's pointers (static/view-cursors.js), on stand-ins: the tool
// stays on from face to face, a press picks the face and starts its slip with the button held, Y over a selected face
// slips at once, the other tools and Esc end it; and the pointer says what a click does now.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlipTool } from '../editor/static/texture-slip-tool.js';
import { createViewCursor, cursorFor, svgCursor, VIEW_CURSORS } from '../editor/static/view-cursors.js';
import { MODES, modeOf } from '../editor/static/shortcut-help.js';

function stage() {
  const listeners = {}, log = [], canvas = { ownerDocument: { activeElement: null }, style: { cursor: '' } };
  const win = { addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); }, removeEventListener: (t, fn) => { listeners[t] = (listeners[t] || []).filter((x) => x !== fn); },
    requestAnimationFrame: (fn) => fn() };
  const st = { log, canvas, win, listeners, faces: new Set(), under: { id: 'wall' }, why: '', busy: false, flying: false, slip: { active: false, start: (at, o) => log.push(['slip', at.clientX, o?.drag === true]) } };
  st.tool = createSlipTool({ win, canvas, slip: st.slip, pointed: () => st.under, selected: (id) => st.faces.has(id),
    pick: (e, add) => { log.push(['pick', st.under.id, add]); if (!add) st.faces.clear(); st.faces.add(st.under.id); },
    why: () => st.why, busy: () => st.busy, flying: () => st.flying, status: (t, k) => log.push(['status', t, k]), onChange: (on) => log.push(['on', on]) });
  // an event as the page sends it; what it let through to the others
  st.send = (type, e = {}) => { const ev = { type, target: canvas, button: 0, buttons: 0, clientX: 5, clientY: 5, shiftKey: false, altKey: false, key: '', stopped: false, preventDefault() {}, stopImmediatePropagation() { this.stopped = true; }, ...e };
    for (const fn of [...(listeners[type] || [])]) fn(ev); return ev; };
  st.take = () => log.splice(0);
  return st;
}

test('on, it stays on from face to face: a press picks the face and slips it with the button held', () => {
  const s = stage();
  s.tool.toggle();
  assert.equal(s.tool.on, true);
  assert.match(s.take()[0][1], /^Slip: drag a wall, floor or ceiling to slide its texture, turn the wheel meanwhile to size it \(Shift finer, Ctrl snaps\)\. Esc ends it\.$/);
  assert.equal(s.send('pointerdown').stopped, true);                       // the page's own click and gizmo never see it
  assert.deepEqual(s.take(), [['pick', 'wall', false], ['slip', 5, true]]);
  assert.equal(s.tool.on, true);
  s.under = { id: 'floor' };
  s.send('pointerdown', { shiftKey: true });                               // with the others
  assert.deepEqual(s.take(), [['pick', 'floor', true], ['slip', 5, true]]);
  s.send('pointerdown');                                                   // on one already selected: all of them slip
  assert.deepEqual(s.take(), [['slip', 5, true]]);
});

test('off the faces it says why, and leaves the camera its buttons', () => {
  const s = stage();
  s.tool.start(); s.take();
  s.under = { why: 'No built wall here.' };
  s.send('pointerdown');
  assert.deepEqual(s.take(), [['status', 'No built wall here.', 'warn']]);
  assert.equal(s.send('pointerdown', { button: 2 }).stopped, false);
  assert.equal(s.send('pointerdown', { altKey: true }).stopped, false);
  assert.equal(s.send('pointerdown', { target: {} }).stopped, false);      // a panel
  assert.deepEqual(s.take(), []);
});

test('Y: over a selected face its slip at once, else the tool on, and off again', () => {
  const s = stage(), at = { clientX: 40, clientY: 9 };
  s.faces.add('wall');
  s.tool.key(at);
  assert.deepEqual([s.take(), s.tool.on], [[['slip', 40, false]], false]);
  s.faces.clear();
  s.tool.key(at);
  assert.equal(s.tool.on, true);
  s.tool.key(at);
  assert.equal(s.tool.on, false);
  s.faces.add('wall');
  s.tool.key(null);                                                        // chosen in the menu, the pointer elsewhere
  assert.equal(s.tool.on, true);
});

test('Esc, another tool\'s key and another tool taking the clicks end it; not the keys that fly, nor a text field\'s', () => {
  const s = stage();
  s.tool.start();
  s.flying = true;
  s.send('keydown', { key: 'w' });
  assert.equal(s.tool.on, true);
  s.flying = false;
  s.send('keydown', { key: 'e', target: { tagName: 'INPUT' } });
  assert.equal(s.tool.on, true);
  assert.equal(s.send('keydown', { key: 'e' }).stopped, false);            // Rotate gets its key
  assert.equal(s.tool.on, false);
  s.tool.start();
  assert.equal(s.send('keydown', { key: 'Escape' }).stopped, true);        // the selection stays
  assert.equal(s.tool.on, false);
  s.tool.start(); s.take(); s.busy = true;
  assert.equal(s.send('pointerdown').stopped, false);
  assert.equal(s.tool.on, false);
  assert.deepEqual(Object.values(s.listeners).map((l) => l.length), [0, 0, 0]);
});

test('it does not start without a map, and the keys are the slip\'s while one goes on', () => {
  const s = stage();
  s.why = 'Open a map first.';
  assert.equal(s.tool.start(), false);
  assert.deepEqual(s.take(), [['status', 'Open a map first.', 'warn']]);
  s.why = ''; s.tool.start(); s.slip.active = true;
  assert.equal(s.send('keydown', { key: 'Escape' }).stopped, false);
  assert.equal(s.tool.on, true);
});

test('the pointer over a face it cannot slip says so', () => {
  const s = stage();
  s.tool.start();
  s.send('pointermove');
  assert.equal(s.tool.over, true);
  s.under = { why: 'x' };
  s.send('pointermove');
  assert.equal(s.tool.over, false);
});

test('each thing a click does has its pointer', () => {
  assert.equal(cursorFor({ mode: 'sliptool' }), 'slip');
  assert.equal(cursorFor({ mode: 'sliptool', over: false }), 'slipoff');
  assert.equal(cursorFor({ mode: 'slip', over: true }), 'slip');
  assert.equal(cursorFor({ mode: 'faces' }), 'face');
  assert.equal(cursorFor({ mode: 'faces', texture: true }), 'picker');
  assert.equal(cursorFor({ mode: 'select', link: true }), 'target');
  assert.equal(cursorFor({ mode: 'select', fill: true }), 'fill');
  for (const [m, c] of [['draw', 'pencil'], ['stairs', 'pencil'], ['route', 'pencil'], ['measure', 'ruler'], ['place', 'place'], ['block', 'place'], ['aim', 'target'], ['vertices', 'vertex']]) assert.equal(cursorFor({ mode: m }), c, m);
  for (const m of ['', 'select', 'move', 'rotate', 'scale', 'fly', 'pilot', 'cutscene']) assert.equal(cursorFor({ mode: m }), '', m);
  // every mode there is has been thought of: the names above are the shortcut helper's
  assert.deepEqual(MODES.map((m) => m.id).filter((id) => !['select', 'move', 'rotate', 'scale', 'draw', 'stairs', 'roof', 'place', 'block', 'route', 'vertices', 'measure', 'faces', 'slip', 'sliptool', 'aim', 'pilot', 'fly', 'cutscene'].includes(id)), []);
  assert.equal(modeOf({ map: true, slipTool: true, faces: true }), 'sliptool');
  assert.equal(modeOf({ map: true, slipTool: true, slip: true }), 'slip');
  for (const [k, c] of Object.entries(VIEW_CURSORS)) assert.match(c, /^url\("data:image\/svg\+xml,%3Csvg[^"]*%3C%2Fsvg%3E"\) \d+ \d+, [a-z-]+$/, k);
  assert.match(svgCursor('<path d="M0 0"/>', 1, 2, 'default', { dim: 0.5 }), /opacity%3D%220.5%22/);
});

test('the pointer follows what is going on, and leaves another tool\'s own', () => {
  const listeners = {}, canvas = { style: {} };
  // as Chrome: a url() is read back in its own writing
  let css = ''; Object.defineProperty(canvas.style, 'cursor', { get: () => css, set: (v) => { css = v.replace('data:', 'data: '); } });
  let mode = 'select', asked = 0;
  const c = createViewCursor({ win: { addEventListener: (t, fn) => { listeners[t] = fn; } }, canvas, state: () => ({ mode }), frame: (fn) => { asked++; fn(); } });
  listeners.pointermove();
  assert.equal(css, '');
  mode = 'measure'; c.ask();
  assert.match(css, /^url\("data: image/);
  const ruler = css;
  c.ask();
  assert.equal(css, ruler);
  mode = 'select'; c.ask();
  assert.equal(css, '');
  mode = 'faces'; canvas.style.cursor = 'grab'; c.ask();
  assert.equal(css, 'grab');                                               // a drag handle under the pointer
  canvas.style.cursor = 'crosshair'; c.ask();
  assert.notEqual(css, 'crosshair');
  assert.equal(asked, 6);
});
