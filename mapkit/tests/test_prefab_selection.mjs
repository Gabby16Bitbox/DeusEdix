// collectPrefabSelection: what the page lets you save as a prefab (29 Nov 2026, a tester's report).
import test from 'node:test';
import assert from 'node:assert/strict';
import { collectPrefabSelection } from '../editor/static/prefab-selection.js';

const piece = (extra = {}) => ({ built: true, label: 'Kitchen unit', copyable: false, rotatable: true, gameplay: false, ...extra });
const pick = name => ({ userData: { kind: 'structure', name } });

test('a piece of an original map (not copyable in its own map) can be saved as a prefab', () => {
  assert.deepEqual(collectPrefabSelection([pick('s_Brush12')], { s_Brush12: piece() }),
    { structures: ['s_Brush12'], actors: [], boxes: [] });
});

test('gameplay structures and ones that cannot turn are still refused', () => {
  assert.throws(() => collectPrefabSelection([pick('d')], { d: piece({ gameplay: true }) }), /doors, lifts or mission objects/);
  assert.throws(() => collectPrefabSelection([pick('r')], { r: piece({ rotatable: false }) }), /doors, lifts or mission objects/);
});

test('a structure not rebuilt yet asks for a Rebuild', () => {
  assert.throws(() => collectPrefabSelection([pick('n')], { n: piece({ built: false }) }), /Rebuild first/);
});
