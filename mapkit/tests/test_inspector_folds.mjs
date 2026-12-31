// The Inspector's foldouts (inspector-folds.js): how a section opens, and that only the user's own choice is kept
import assert from 'node:assert/strict';
import test from 'node:test';
import { FOLDS_KEY, LIGHT_MORE, PARTS, createFolds, lightMoreOpen, partOf, partOpen, readFolds } from '../editor/static/inspector-folds.js';

const store = (start = {}) => { const data = new Map(Object.entries(start)); return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), data }; };
const section = (key, drawn, open) => ({ dataset: { inspectorSection: key, drawn: drawn ? 'open' : '' }, open });

test('a section opens as suggested until the user chooses; the toggle of its first drawing is no choice', () => {
  const s = store(), folds = createFolds(s);
  assert.equal(folds.open('transform', true), true);
  assert.equal(folds.open('scripting-tag', false), false);
  folds.toggled(section('transform', true, true));                 // the browser's toggle for a <details open> put in the page
  assert.equal(s.data.has(FOLDS_KEY), false);
  folds.toggled(section('transform', true, false));                // folded by the user
  assert.equal(folds.open('transform', true), false);
  folds.toggled(section('transform', false, true));                // and opened again
  assert.equal(folds.open('transform', false), true);
  assert.equal(createFolds(s).open('transform', false), true);     // after a reload
});
test('of the choices kept before, only what was folded was surely chosen', () => {
  const s = store({ 'deusedix.inspector.folds': '{"scripting-tag":true,"Light":true,"textures":false}' });
  assert.deepEqual(readFolds(s), { textures: false });
  const folds = createFolds(s);
  assert.equal(folds.open('scripting-tag', false), false);
  assert.equal(folds.open('Light', true), true);
});
test('a browser without storage, or with something else in it, still folds', () => {
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const folds = createFolds(broken);
  folds.toggled(section('Light', true, false));
  assert.equal(folds.open('Light', true), false);
  assert.deepEqual(readFolds(store({ [FOLDS_KEY]: '[1]', 'deusedix.inspector.folds': 'x' })), {});
});
test("a light's rarer settings are open only when it uses one", () => {
  const fields = [['LightType', 'LT_Steady'], ['LightEffect', 'LE_None'], ['LightCone', '128'], ['LightPeriod', '32'], ['bCorona', 'False']].map(([prop, d]) => ({ prop, default: [d] }));
  const with_ = (own) => (f) => own[f.prop] ?? f.default[0];
  assert.equal(lightMoreOpen(fields, with_({})), false);
  assert.equal(lightMoreOpen(fields, with_({ bCorona: false })), false);           // the same, as a checkbox has it
  assert.equal(lightMoreOpen(fields, with_({ LightType: 'LT_Pulse' })), true);
  assert.equal(lightMoreOpen(fields, with_({ LightEffect: 'LE_Spotlight' })), true);
  assert.equal(lightMoreOpen(fields, with_({ LightCone: '40' })), true);
  assert.equal(LIGHT_MORE.has('LightRadius'), false);
});
test("a zone's damage, gravity and echoes: folded, each open when the zone uses it", () => {
  const fields = [['ZoneName', '""'], ['bPainZone', 'False'], ['DamagePerSec', '0'], ['bGravityZone', 'False'], ['ZoneGroundFriction', '8.000000'], ['bWaterZone', 'False'],
    ['bReverbZone', 'False']].map(([prop, d]) => ({ prop, default: [d] }));
  const open = (own) => PARTS.filter((p) => p.of === 'Zone' && partOpen(p, fields, (f) => own[f.prop] ?? f.default[0])).map((p) => p.key);
  assert.deepEqual(open({}), []);
  assert.deepEqual(open({ ZoneGroundFriction: 8, bPainZone: false }), []);          // the same, as the fields have them
  assert.deepEqual(open({ DamagePerSec: '9' }), []);                                // it hurts no one while Hurts is off
  assert.deepEqual(open({ bPainZone: 'True' }), ['zone-damage']);
  assert.deepEqual(open({ ZoneGroundFriction: '0.2', bReverbZone: 'True' }), ['zone-gravity', 'zone-reverb']);
  assert.equal(partOf('Zone', 'ZoneName'), null);
  assert.equal(partOf('Zone', 'DamageType').key, 'zone-damage');
  assert.equal(partOf('Light', 'LightCone').key, 'light-more');
  assert.equal(partOf('Sound', 'LightCone'), null);
});
test('a class that is a water zone by itself is not one with a setting of its own', () => {
  const water = PARTS.find((p) => p.key === 'zone-gravity');
  assert.equal(partOpen(water, [{ prop: 'bWaterZone', default: ['True'] }], () => true), false);
});
