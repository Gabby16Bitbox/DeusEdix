// face-paint-copy.js: a copy of a block or a drawing takes its painted faces (29 Nov 2026, a tester's wish).
import test from 'node:test';
import assert from 'node:assert/strict';
import { stableBase, paintRowsOf, retarget, portableRows, copyFacePaint } from '../editor/static/face-paint-copy.js';

const rows = () => [
  { op: 'texture', args: ['CoreTexMetal.Ladder.ladder_a'], targets: [{ brush: 'UCBlk_UCEditBox3', poly: 2 }, { brush: 'UCBlk_UCEditBox30', poly: 1 }] },
  { op: 'pan', args: [8, 0], targets: [{ brush: 'ucblk_uceditbox3_2', poly: 0 }] },
  { op: 'texture', args: ['grayconcrete'], targets: [{ brush: 'UCBlk_Other', poly: 0 }] },
];

test('the base is surfaces.stable_name: non-word characters made _, 40 at most', () => {
  assert.equal(stableBase('Wall 1'), 'UCBlk_Wall_1');
  assert.equal(stableBase('Bútor'), 'UCBlk_Bútor');
  assert.equal(stableBase('x'.repeat(50)), 'UCBlk_' + 'x'.repeat(40));
});

test('only the targets on the block\'s own pieces, not a block whose name starts the same', () => {
  const got = paintRowsOf(rows(), 'UCEditBox3');
  assert.deepEqual(got.map((r) => r.targets), [[{ brush: 'UCBlk_UCEditBox3', poly: 2 }], [{ brush: 'ucblk_uceditbox3_2', poly: 0 }]]);
});

test('retargeted to the copy\'s pieces, in order, after the rows already there', () => {
  const edits = { surfaces: rows() };
  assert.equal(copyFacePaint(edits, 'UCEditBox3', 'UCEditBox7'), 2);
  assert.deepEqual(edits.surfaces.slice(3).map((r) => [r.op, r.targets]), [
    ['texture', [{ brush: 'UCBlk_UCEditBox7', poly: 2 }]], ['pan', [{ brush: 'UCBlk_UCEditBox7_2', poly: 0 }]]]);
  assert.equal(edits.surfaces.length, 5);
});

test('nothing when the copy would share the brush name, or the queue is full', () => {
  const long = 'x'.repeat(45), edits = { surfaces: [{ op: 'rotate', args: [], targets: [{ brush: stableBase(long), poly: 0 }] }] };
  assert.equal(copyFacePaint(edits, long, long + '_copy1'), 0);
  assert.equal(copyFacePaint({ surfaces: rows() }, 'UCEditBox3', 'UCEditBox7', 1), 0);
});

test('in another map: textures named without their package (the map\'s own) or MyLevel are left out', () => {
  const r = retarget(paintRowsOf([...rows(), { op: 'texture', args: ['MyLevel.Pic'], targets: [{ brush: 'UCBlk_UCEditBox3', poly: 4 }] },
    { op: 'texture', args: ['grime'], targets: [{ brush: 'UCBlk_UCEditBox3', poly: 5 }] }], 'UCEditBox3'), 'UCEditBox3', 'UCEditBox9');
  const { kept, dropped } = portableRows(r);
  assert.equal(dropped, 2);
  assert.deepEqual(kept.map((x) => x.op), ['texture', 'pan']);
});
