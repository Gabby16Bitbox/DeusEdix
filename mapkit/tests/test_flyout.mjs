// The submenus of the menu bar and of the right-click menu (flyout.js)
import assert from 'node:assert/strict';
import test from 'node:test';
import { flyAt, gatherRows } from '../editor/static/flyout.js';

test('the commands of a submenu are one row, where the first of them is; one alone stays a row', () => {
  const items = [{ label: 'Connect' }, { sub: 'Logic', label: 'Group' }, { sep: true }, { label: 'Copy' }, { sub: 'Select', label: 'All' },
    { sub: 'Logic', label: 'Phases' }, { label: 'Delete' }];
  assert.deepEqual(gatherRows(items), [{ index: 0 }, { sub: 'Logic', inside: [1, 5] }, { index: 2 }, { index: 3 }, { index: 4 }, { index: 6 }]);
});
test('no separator first, last or next to another', () => {
  const items = [{ sep: true }, { label: 'A' }, { sep: true }, { sep: true }, { sub: 'S', label: 'b' }, { sep: true }, { sub: 'S', label: 'c' }, { sep: true }];
  assert.deepEqual(gatherRows(items).map((r) => (r.sub ? 'S' : items[r.index].sep ? '-' : items[r.index].label)), ['A', '-', 'S']);
  assert.deepEqual(gatherRows([]), []);
});
test('every command is still there, once', () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ label: 'c' + i, ...(i % 3 ? { sub: 's' + (i % 7) } : {}) }));
  assert.deepEqual(gatherRows(items).flatMap((r) => r.inside || [r.index]).sort((a, b) => a - b), items.map((_, i) => i));
});
test('a submenu opens at the right of its menu, at the left when there is no room, never out of the window', () => {
  const menu = { left: 100, right: 340 }, row = { top: 200 };
  assert.deepEqual(flyAt({ menu, row, w: 200, h: 100, vw: 1280, vh: 720 }), { left: 337, top: 195 });
  assert.deepEqual(flyAt({ menu: { left: 900, right: 1140 }, row, w: 200, h: 100, vw: 1280, vh: 720 }), { left: 703, top: 195 });
  assert.deepEqual(flyAt({ menu, row: { top: 680 }, w: 200, h: 300, vw: 1280, vh: 720 }), { left: 337, top: 416 });
  const small = flyAt({ menu: { left: 20, right: 260 }, row: { top: 10 }, w: 300, h: 900, vw: 400, vh: 720 });
  assert.deepEqual(small, { left: 4, top: 4 });
});
