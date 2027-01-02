// How things stand in a room, for the AI assistant's place_object and check_placement (agent.js): which side of a model
// is its front, what hangs from the ceiling, and what floats, sinks or looks at a wall. 1 Jan 2027: furnishing a flat,
// chairs looked away from their table, a computer showed its back to its chair and a chandelier hung 13 units under the
// ceiling. No page and no three.js in here: tests/test_placement.mjs.

export const YAW = 65536;
// The front of a model at yaw 0, as a yaw: each one placed at yaw 0 and looked at from four sides (1 Jan 2027). Almost
// all look toward -y. A computer's front is the open side of its keyboard: who uses it sits there.
const SOUTH = ['ChairLeather', 'CouchLeather', 'WHChairDining', 'OfficeChair', 'Chair1', 'WHChairOvalOffice', 'WHChairPink', 'WHRedCouch',
  'ComputerPersonal', 'Toilet', 'Toilet2', 'WHPiano', 'WHCabinet', 'Pinball', 'WaterCooler', 'Phone', 'SatelliteDish'];
export const FRONT = { ...Object.fromEntries(SOUTH.map((c) => [c.toLowerCase(), 49152])), faucet: 0, showerhead: 0, computersecurity: 0 };
// what looks at somebody sitting at it or near it: a wall right in front of these is a mistake
const SEATS = new Set(['chairleather', 'couchleather', 'whchairdining', 'officechair', 'chair1', 'whchairovaloffice', 'whchairpink', 'whredcouch', 'computerpersonal']);
// fixed to a wall, never on a desk or in the air: keypads, the camera console (ComputerSecurity), readers, alarms
const ON_WALL = /^(keypad\d?|computersecurity|retinalscanner|alarmunit|lightswitch|button1|cardreader|phone\d*wall)$/i;
const HANGS = /chandelier|hanging|lantern|ceilingfan|shoplight/i;

const short = (cls) => String(cls || '').split('.').pop().toLowerCase();
export const frontOf = (cls) => FRONT[short(cls)] ?? null;
export const onWall = (cls) => ON_WALL.test(short(cls));
export const hangs = (cls) => HANGS.test(short(cls)) && !/motor/i.test(short(cls));

// the yaw that turns the front of a `cls` standing at `from` toward `to`; a class with no known front: its own +x
export function lookYaw(cls, from, to) {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  if (!(Math.hypot(dx, dy) > 0.01)) throw new Error('look_at: a point away from the object, not right over or under it.');
  const way = Math.atan2(dy, dx) * YAW / (2 * Math.PI);
  return ((Math.round(way - (frontOf(cls) ?? 0)) % YAW) + YAW) % YAW;
}

const r1 = (v) => Math.round(v * 10) / 10;
export const TOUCH = 1.5;                       // closer than this, it touches
// objects: [{ name, cls, lo, hi, yaw }], lo/hi the corners of the model as it is seen; hit(from, direction, name, map) ->
// how far the first surface is that way (the map, the blocks and, unless `map`, the other objects), or null. -> [{ name, cls, problem, gap }]
export function checkPlacement(objects, hit) {
  const out = [];
  for (const o of objects) {
    const c = o.lo.map((v, i) => (v + o.hi[i]) / 2), half = o.hi.map((v, i) => (v - o.lo[i]) / 2);
    const say = (problem, gap) => out.push({ name: o.name, cls: o.cls, problem, ...(gap === undefined ? {} : { gap: r1(gap) }) });
    // from the middle and four points inside its outline: the nearest counts (the feet of a table over a step)
    const points = [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]].map(([x, y]) => [c[0] + x * half[0], c[1] + y * half[1], c[2]]);
    const gap = (dir) => { const d = points.map((p) => hit(p, [0, 0, dir], o.name)).filter((v) => v !== null); return d.length ? Math.min(...d) - half[2] : Infinity; };
    const below = gap(-1), above = gap(1);
    if (hangs(o.cls)) {
      if (Math.abs(below) <= TOUCH && above > TOUCH) continue;                         // put down on a table
      if (above > TOUCH) say(Number.isFinite(above) ? `hangs ${r1(above)} under the ceiling: its wire or rod must touch it` : 'hangs from nothing: no ceiling over it', above);
      else if (above < -TOUCH - 2) say(`goes ${r1(-above)} into the ceiling`, above);
      continue;
    }
    if (onWall(o.cls)) {
      const near = Math.min(...[[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]].map((d) => { const v = hit(c, d, o.name, true); return v === null ? Infinity : v - (d[0] ? half[0] : half[1]); }));
      if (near > TOUCH) say(Number.isFinite(near) ? `is ${r1(near)} off the wall: its back must touch it` : 'belongs on a wall: there is none near it', near);
      else if (near < -TOUCH - 2) say(`goes ${r1(-near)} into the wall`, near);
      continue;
    }
    if (below < -TOUCH - 2) { say(`sinks ${r1(-below)} into what is under it`, below); continue; }
    if (below > TOUCH && above > TOUCH) {
      const walls = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]].map((d) => { const v = hit(c, d, o.name); return v === null ? Infinity : v - (d[0] ? half[0] : half[1]); });
      if (Math.min(...walls) > TOUCH) { say(Number.isFinite(below) ? `floats ${r1(below)} over what is under it` : 'floats: nothing under it', below); continue; }
    }
    if (SEATS.has(short(o.cls))) {
      const a = ((o.yaw || 0) + frontOf(o.cls)) * 2 * Math.PI / YAW, d = [Math.cos(a), Math.sin(a), 0];
      const free = (k) => { const v = hit([c[0], c[1], o.hi[2] + 4], [d[0] * k, d[1] * k, 0], o.name, true); return v === null ? Infinity : v - Math.max(half[0], half[1]); };
      if (free(1) < 20 && free(-1) > 40) say('looks at a wall: its front is against it, turn it with look_at');
    }
  }
  return out;
}
