// Esc closes the window in front (window-esc.js)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CLOSE_BUTTONS, closeOnEsc, frontWindow } from '../editor/static/window-esc.js';

// a page with some of the windows open; over: what is at a window's title
function page(open, over = null) {
  const els = {}, pressed = [];
  for (const [id, close] of Object.entries(CLOSE_BUTTONS)) {
    const button = { id: close, click: () => pressed.push(close), getBoundingClientRect: () => ({ left: 10, top: 10, width: 40, height: 20 }) };
    els[close] = button;
    els[id] = { id, inside: new Set([button]), contains(x) { return x === this || this.inside.has(x); }, getClientRects: () => (open.includes(id) ? [1] : []) };
  }
  const doc = { getElementById: (id) => els[id] || null, elementFromPoint: () => over ?? els[CLOSE_BUTTONS[open[0]]] ?? null };
  return { doc, els, pressed };
}
const esc = (target = {}, more = {}) => ({ key: 'Escape', target, stopped: 0, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped++; }, ...more });

test('Esc presses the Close of the window shown, and no one else hears it', () => {
  const p = page(['mapbox']), e = esc();
  assert.equal(closeOnEsc(e, { doc: p.doc }), true);
  assert.deepEqual(p.pressed, ['msclose']); assert.equal(e.stopped, 1); assert.equal(e.defaultPrevented, true);
});
test('writing in one of its fields, Esc leaves the field; the next one closes', () => {
  const p = page(['mapbox']); let blurred = 0;
  const field = { matches: () => true, blur: () => { blurred++; } }; p.els.mapbox.inside.add(field);
  assert.equal(closeOnEsc(esc(field), { doc: p.doc }), true); assert.deepEqual([blurred, p.pressed.length], [1, 0]);
  assert.equal(closeOnEsc(esc(), { doc: p.doc }), true); assert.deepEqual(p.pressed, ['msclose']);
});
test('no window, another key, a tool at work, or Esc already used: left alone', () => {
  assert.equal(closeOnEsc(esc(), { doc: page([]).doc }), false);
  const p = page(['checkbox']);
  assert.equal(closeOnEsc(esc({}, { key: 'a' }), { doc: p.doc }), false);
  assert.equal(closeOnEsc(esc(), { doc: p.doc, busy: () => true }), false);
  assert.equal(closeOnEsc(esc({}, { defaultPrevented: true }), { doc: p.doc }), false);
  assert.deepEqual(p.pressed, []);
});
test('a window under another thing is not closed', () => {
  assert.equal(frontWindow(page(['linkbox'], { id: 'texedit' }).doc), null);
  assert.equal(frontWindow(page(['linkbox']).doc).button.id, 'lkclose');
});
test('the buttons are those of the page', () => {
  const app = ['app.js', 'characters.js'].map((f) => readFileSync(new URL('../editor/static/' + f, import.meta.url), 'utf8')).join('\n');
  for (const id of Object.values(CLOSE_BUTTONS)) assert.match(app, new RegExp(`<button id="${id}"[^>]*>(Close|Cancel)</button>`), id);
});
