// The 3D view gives its memory back, leaves time to the page, and a view taken away is said (view-memory.js)
import assert from 'node:assert/strict';
import { freeGeometry, createRetired, drawGap, drawDue, watchView } from '../editor/static/view-memory.js';

const thing = () => ({ freed: 0, dispose() { this.freed++; } });
const shared = thing(), own = thing(), objects = [{ geometry: shared }, {}, { geometry: shared }, { geometry: own }];
assert.equal(freeGeometry({ traverse: (f) => objects.forEach(f) }), 2);
assert.deepEqual([shared.freed, own.freed], [1, 1]);
assert.equal(freeGeometry(null), 0);

const retired = createRetired(), a = thing(), b = thing();
retired.add([a, null, b]);
assert.deepEqual([a.freed, b.freed, retired.size], [1, 1, 2]);      // at once...
assert.equal(retired.free(), 2);                                    // ...and when the old map is off the screen
assert.deepEqual([a.freed, b.freed, retired.size], [2, 2, 0]);
assert.equal(retired.free(), 0);

// how many of a screen's frames are drawn when one takes `cost` ms
const rate = (hz, cost, least) => { let last = -1e9, n = 0; for (let i = 0; i < hz; i++) { const now = i * 1000 / hz; if (drawDue(now - last, cost, least)) { last = now; n++; } } return n; };
for (const cost of [0, 3, 9, 25]) { assert.equal(rate(60, cost), 60); assert.equal(rate(75, cost), 75); }      // common screens: every frame
assert.equal(rate(144, 2), 144);
assert.ok(rate(240, 9) <= 80, 'a heavy map on a fast screen leaves time to the page');
assert.ok(rate(360, 1) <= 180);
for (const hz of [60, 75, 144, 240]) assert.ok(rate(hz, 3, 33) >= 24 && rate(hz, 3, 33) <= 31, 'what moves by itself: about 30 a second');
assert.ok(rate(144, 3, 100) <= 11);
assert.equal(drawGap(NaN), 5.5);

const canvas = new EventTarget(), said = [], timers = new Map(); let id = 0;
const off = watchView(canvas, { lost: () => said.push('lost'), back: () => said.push('back'), gone: () => said.push('gone'),
  timer: (f) => { timers.set(++id, f); return id; }, stop: (i) => timers.delete(i) });
const lose = () => { const e = new Event('webglcontextlost', { cancelable: true }); canvas.dispatchEvent(e); return e.defaultPrevented; };
assert.equal(lose(), true);                                         // (without it the browser never gives the view back)
canvas.dispatchEvent(new Event('webglcontextrestored'));
assert.equal(timers.size, 0);
lose(); lose();
assert.equal(timers.size, 1);
[...timers.values()][0]();
assert.deepEqual(said, ['lost', 'back', 'lost', 'lost', 'gone']);
off(); assert.equal(lose(), false);
console.log('view memory: ok');
