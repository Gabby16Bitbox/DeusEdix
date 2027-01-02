// How things stand in a room (editor/static/placement.js): the front of a model turned toward a point, and what floats,
// sinks, hangs with a gap or looks at a wall. The cases are the ones a flat furnished through the assistant had on
// 1 Jan 2027: chairs away from their table, a computer's back to its chair, a chandelier 13 units under the ceiling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlacement, lookYaw, frontOf, hangs } from '../editor/static/placement.js';

// where the front of a class turned by `yaw` looks, as a direction
const way = (cls, yaw) => { const a = (yaw + (frontOf(cls) ?? 0)) * 2 * Math.PI / 65536; return [Math.cos(a), Math.sin(a)].map((v) => Math.round(v * 1000) / 1000 + 0); };

test('a chair looks at its table, and the computer at the chair that looks at it', () => {
  assert.deepEqual(way('WHChairDining', lookYaw('WHChairDining', [0, -40, 0], [0, 0, 0])), [0, 1]);
  assert.deepEqual(way('DeusEx.CouchLeather', lookYaw('DeusEx.CouchLeather', [100, 0, 0], [0, 0, 0])), [-1, 0]);
  const pc = way('ComputerPersonal', lookYaw('ComputerPersonal', [180, 24, 40], [180, 64, 0]));
  const seat = way('OfficeChair', lookYaw('OfficeChair', [180, 64, 0], [180, 24, 40]));
  assert.deepEqual(pc, [0, 1]); assert.deepEqual(seat, [0, -1]);
});
test('models with their front on another side, and a class nobody measured', () => {
  assert.equal(lookYaw('Faucet', [0, 0, 0], [10, 0, 0]), 0);
  assert.equal(lookYaw('ComputerSecurity', [0, 0, 0], [10, 0, 0]), 0);
  assert.equal(lookYaw('ChairLeather', [0, 0, 0], [0, -10, 0]), 0);
  assert.equal(lookYaw('SomethingElse', [0, 0, 0], [0, 10, 0]), 16384);
  assert.throws(() => lookYaw('ChairLeather', [5, 5, 0], [5, 5, 90]), /look_at/);
});

// a room: floor at 0, ceiling at 160, walls at 0 and 512 both ways
const room = (from, dir) => {
  const limits = [[0, 512], [0, 512], [0, 160]]; let best = null;
  dir.forEach((v, i) => { if (Math.abs(v) < 1e-9) return; const d = ((v > 0 ? limits[i][1] : limits[i][0]) - from[i]) / v; if (d > 1e-9 && (best === null || d < best)) best = d; });
  return best;
};
const thing = (cls, at, size, yaw = 0) => ({ name: cls, cls, yaw, lo: [at[0] - size[0] / 2, at[1] - size[1] / 2, at[2]], hi: [at[0] + size[0] / 2, at[1] + size[1] / 2, at[2] + size[2]] });
const problems = (...list) => checkPlacement(list, room).map((p) => p.problem);

test('what hangs touches the ceiling', () => {
  assert.ok(hangs('Chandelier') && hangs('HKHangingLantern2') && !hangs('CouchLeather') && !hangs('CeilingFanMotor'));
  assert.deepEqual(problems(thing('Chandelier', [256, 256, 119], [60, 60, 41])), []);
  assert.match(problems(thing('Chandelier', [256, 256, 106], [60, 60, 41]))[0], /hangs 13 under the ceiling/);
  assert.match(checkPlacement([thing('Chandelier', [256, 256, 106], [60, 60, 41])], (f, d) => (d[2] > 0 ? null : room(f, d)))[0].problem, /no ceiling/);
});
test('what stands touches what is under it; on a wall it touches the wall', () => {
  assert.deepEqual(problems(thing('Plant1', [256, 256, 0.5], [40, 40, 60]), thing('SecurityCamera', [10, 256, 110], [20, 20, 20])), []);
  assert.match(problems(thing('Plant1', [256, 256, 9], [40, 40, 60]))[0], /floats 9/);
  assert.match(problems(thing('CoffeeTable', [256, 256, -8], [70, 70, 28]))[0], /sinks 8/);
});
test('a chair against the wall it looks at is told; with its back to the wall it is fine', () => {
  const back = 16384;      // its front (-y at yaw 0) turned toward +x
  assert.deepEqual(problems(thing('ChairLeather', [26, 256, 0], [46, 46, 44], back)), []);
  assert.match(problems(thing('ChairLeather', [26, 256, 0], [46, 46, 44], back + 32768))[0], /looks at a wall/);
});
test('a keypad and the camera console lie against a wall, not on a desk and not in the air', () => {
  assert.deepEqual(problems(thing('ComputerSecurity', [6.5, 256, 50], [13, 30, 40]), thing('Keypad1', [256, 1, 50], [10, 2, 14])), []);
  assert.match(problems(thing('ComputerSecurity', [30, 256, 50], [13, 30, 40]))[0], /is 23.5 off the wall/);
  assert.match(problems(thing('Keypad3', [1, 256, 50], [10, 10, 14]))[0], /goes 4 into the wall/);
});
