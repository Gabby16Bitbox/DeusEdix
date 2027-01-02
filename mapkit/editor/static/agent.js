// An AI assistant at the editor (Tools > AI assistant...). The assistant's MCP server (deusedix_mcp.py) posts its
// calls to the project's server (editor/agent_bridge.py); this page asks for them (/api/agent/next, a long poll), runs
// each with the editor's own steps (window.__editor.agentKit, window.__story) and posts the answer back. So what it
// changes is in the editor at once, unsaved and undoable like a click's change. OPS is what it can do; the server
// keeps the same list (agent_bridge.OPS).
import * as THREE from 'three';
import { ensureIds, graphOf } from './story-graph.js';
import { DRAW_DEFAULTS } from './draw-tools.js';
import { createPlay } from './story-sim.js';
import { wayOf } from './door-room.js';
import { checkPlacement, lookYaw } from './placement.js';

const E = () => window.__editor, K = () => window.__editor?.agentKit;
// the map's level logic (app.js logicKit: the rules, what objects can do, Try it, the proposals)
function L() { need(); return E().logicKit; }
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (v) => Math.round(v * 10) / 10;
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

// the page's last errors, for editor_state (an assistant cannot see the browser's console)
const errors = [];
function remember(text) { errors.push(String(text).slice(0, 400)); if (errors.length > 30) errors.shift(); }
window.addEventListener('error', (e) => remember(e.message + (e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : '')));
window.addEventListener('unhandledrejection', (e) => remember('Unhandled: ' + (e.reason?.message || e.reason)));

function need() {
  if (!K()) throw new Error('The editor is still starting.');
  if (!E().mapName) throw new Error('No map is open: open_map first (list_maps gives their names).');
  if (E().playing) throw new Error('The game is running in the editor: stop it first.');
  return K();
}
// a call that changes the map (or saves, builds, opens another): not while a Rebuild runs, as the user's own edits wait
// (the view is look-only then: the build has the map as it was saved, a change made meanwhile would be taken back)
const REBUILDING = 'A Rebuild is running: wait for it to end or cancel it.';
function needEditable() {
  const k = need();
  if (E().building) throw new Error(REBUILDING);
  return k;
}
const nameOf = (p) => p.userData.actor?.name || p.userData.box?.name || p.userData.drawn?.name || p.userData.name || '';
function proxyNamed(name) {
  return E().proxies.children.find((p) => nameOf(p) === name) || E().structures?.[name]?.obj || null;
}
function proxyOrFail(name) {
  const p = proxyNamed(name);
  if (!p) throw new Error(`${name}: not in the map (find_objects gives the names).`);
  return p;
}
function messages(n) {          // the Messages panel, newest first
  return [...(document.getElementById('log')?.children || [])].slice(0, n)
    .map((d) => (d.className ? d.className + ': ' : '') + d.textContent);
}
function dialogueOf(story, id) {
  const d = story.dialogues.find((x) => x.id === id) || story.dialogues.find((x) => x.title === id);
  if (!d) throw new Error(`No dialogue "${id}" in this map's story (story_list gives them).`);
  return d;
}
async function story() {
  if (!window.__story) throw new Error('The Story is still starting.');
  need();
  if (!(await window.__story.ensure())) throw new Error('The story of this map could not be read.');
  return window.__story.data();
}
// a picture at most `width` wide (the canvas is as big as the view)
function scaled(url, width) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (img.width <= width) return resolve(url);
      const c = document.createElement('canvas');
      c.width = width; c.height = Math.round(img.height * width / img.width);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => reject(new Error('The picture of the view could not be made.'));
    img.src = url;
  });
}
function paletteItem(cls) {
  const want = String(cls).toLowerCase(), items = K().palette().flatMap((c) => c.items || []);
  return items.find((it) => String(it.cls).toLowerCase() === want)
    || items.find((it) => String(it.cls).toLowerCase().split('.').pop() === want.split('.').pop()) || null;
}

// the objects with a model as they stand in the view, checked by placement.js; lights, triggers and who walks are left out
function standing(names = null, near = null, radius = 1024) {
  const k = K(), ed = E(), list = [];
  let waiting = 0;                                // their model not in the view (yet: they load after the map)
  for (const a of k.allActors()) {
    if (names && !names.includes(a.name)) continue;
    if (ed.edits.deleted?.[a.name] || k.isCharacter(a)) continue;
    const box = k.modelBox?.(a.name);
    if (!box) { if (ed.palette?.(a.cls)?.mesh || names) waiting++; continue; }
    if (near && Math.hypot(...box.lo.map((v, i) => (v + box.hi[i]) / 2 - near[i])) > radius) continue;
    list.push({ name: a.name, cls: a.cls, ...box, yaw: (ed.edits.moved?.[a.name] || a).rot?.[1] || 0 });
  }
  return Object.assign(checkPlacement(list, k.surfaceFrom), { checked: list.length, waiting });
}

const OPS = {
  state() {
    const ed = E(), k = K(), sel = ed?.selected;
    if (!ed) return { starting: true };
    return { project: ed.project?.name || null, map: ed.mapName, script: ed.script, dirty: ed.dirty,
      storyDirty: !!window.__story?.dirty, playing: ed.playing, building: !!ed.building, viewMode: ed.viewMode,
      selected: !sel ? [] : sel.userData.members?.length ? sel.userData.members.map(nameOf) : [nameOf(sel)],
      camera: k ? k.UE(ed.camera.position) : null, yaw: k ? k.radToYaw(-ed.cam.yaw) : null, pitch: Math.round(ed.cam.pitch * 1000) / 1000,
      undo: k?.undoDepth ?? 0, redo: k?.redoDepth ?? 0, placing: !!k?.placing,
      status: document.getElementById('status')?.textContent || '', messages: messages(12), errors: errors.slice(-10) };
  },
  maps() {
    if (!K()) throw new Error('The editor is still starting.');
    return K().mapList().map((m) => ({ script: m.script, name: m.name ?? m.map ?? m.title, kind: m.kind, built: m.built }));
  },
  async open_map({ script, save = false, discard = false }) {
    const ed = E(), k = K();
    if (!k) throw new Error('The editor is still starting.');
    if (ed.building) throw new Error(REBUILDING);
    // the map list comes a moment after the page (13 Nov 2026: the first open_map after a reload said "No map")
    for (let t = 0; t < 40 && !k.mapList().length; t++) await sleep(250);
    const want = String(script).toLowerCase(), found = k.mapList().find((m) => m.script === script)
      || k.mapList().find((m) => [m.script, m.name, m.map].some((x) => String(x ?? '').toLowerCase() === want));
    if (!found) throw new Error(`No map "${script}" in this project (list_maps gives them).`);
    script = found.script;                       // its script, or its map's name
    if (ed.script === script) return OPS.state();
    const changes = ed.dirty || !!window.__story?.dirty;
    if (changes && save && !(await k.save())) throw new Error('Saving the open map failed (editor_state has its messages).');
    if (changes && !save && !discard) throw new Error('The open map has unsaved changes: call again with save true, or discard true to lose them.');
    const opening = k.openMap(script);
    if (changes && !save) { await sleep(60); document.querySelector('[data-leave="discard"]')?.click(); }
    if (!(await opening)) throw new Error(`${script} did not open: it is not one of list_maps, or the editor is busy.`);
    return OPS.state();
  },
  find({ text = '', cls = '', near = null, radius = 512, limit = 50 }) {
    const k = need(), ed = E(), out = [];
    for (const a of k.allActors()) {
      if (ed.edits.deleted?.[a.name]) continue;
      const p = k.proxyOf(a.name);
      out.push({ name: a.name, cls: a.cls, label: k.hierLabel(a), loc: p ? k.UE(p.position) : a.loc });
    }
    for (const b of ed.edits.boxes || [])
      out.push({ name: b.name, cls: 'block', label: (typeof b.label === 'string' && b.label.trim()) || k.boxKind(b), kind: k.boxKind(b), loc: b.lo.map((v, i) => r1((v + b.hi[i]) / 2)), size: b.hi.map((v, i) => r1(v - b.lo[i])) });
    for (const d of ed.edits.drawn || []) out.push({ name: d.name, cls: 'drawn', label: d.kind, loc: d.pts?.[0] || null });
    for (const e of ed.edits.prefabs || []) out.push(pasteInfo(e));       // library doors, lifts, pieces, prefabs
    const t = text.toLowerCase(), c = cls.toLowerCase();
    let hits = out.filter((o) => (!t || `${o.name} ${o.cls} ${o.label}`.toLowerCase().includes(t)) && (!c || String(o.cls).toLowerCase() === c));
    if (near) {
      const dist = (o) => (o.loc ? Math.hypot(o.loc[0] - near[0], o.loc[1] - near[1], o.loc[2] - near[2]) : Infinity);
      hits = hits.filter((o) => dist(o) <= radius).sort((a, b) => dist(a) - dist(b));
    }
    return { count: hits.length, objects: hits.slice(0, Math.max(1, Math.min(500, limit))) };
  },
  object({ name }) {
    const k = need(), ed = E();
    const a = k.allActors().find((x) => x.name === name);
    if (a) {
      const moved = ed.edits.moved?.[name], p = k.proxyOf(name);
      return { name, cls: a.cls, label: k.hierLabel(a), loc: p ? k.UE(p.position) : (moved || a).loc, rot: (moved || a).rot || [0, 0, 0],
        scale: (moved || a).scale || 1, props: Object.assign({}, a.props, ed.edits.props?.[name]), changed: ed.edits.props?.[name] || {},
        added: ed.edits.added.some((x) => x.name === name), moved: !!moved, deleted: !!ed.edits.deleted?.[name],
        character: k.isCharacter(a), classes: k.chainOf(a.cls), structure: k.structureOf(name) };
    }
    const b = (ed.edits.boxes || []).find((x) => x.name === name);
    if (b) return Object.assign({ kind: k.boxKind(b) }, JSON.parse(JSON.stringify(b)));
    const d = (ed.edits.drawn || []).find((x) => x.name === name);
    if (d) return JSON.parse(JSON.stringify(d));
    const e = pasteNamed(name);
    if (e) return JSON.parse(JSON.stringify(pasteInfo(e)));
    throw new Error(`${name}: not in the map (find_objects gives the names).`);
  },
  select({ names, focus = false }) {
    const k = need(), ps = names.map(proxyOrFail);
    if (ps.length === 1) k.select(ps[0]); else k.setMulti(ps);
    if (focus) k.focusSelected();
    return { selected: OPS.state().selected };
  },
  place({ cls, at, toward, exact = false, yaw, props, size, tex, look_at, hang }) {
    const k = needEditable(), ed = E(), block = cls === 'block', found = block ? null : paletteItem(cls);
    toward ??= hang ? [0, 0, 1] : [0, 0, -1];
    if (look_at !== undefined && !(Array.isArray(look_at) && look_at.length >= 2 && look_at.every(Number.isFinite))) throw new Error('look_at: the point its front looks at, [x, y, z].');
    if (look_at) yaw = lookYaw(found?.cls || cls, at, look_at);
    // a palette item places what its own button places (app.js placingOf, through the kit: its class, size, preset or
    // your character): given as it is, a decoration's mesh made placeWith take it for a model and throw (TrashCan1,
    // 27 Oct 2026)
    const item = block ? { box: true, size: size || [128, 128, 128], tex: tex || 'ClenGreyCncrt_A' }
      : found ? k.placingOf(found) : { cls, name: cls, radius: 16, height: 16 };
    k.startPlacing(item);
    const r = exact ? { p: k.T(at), n: new THREE.Vector3(0, 1, 0), hit: k.T(at), tex: null }
      : k.placeOnRay(new THREE.Raycaster(k.T(at), k.T(toward).normalize()));
    if (!r) { k.cancelPlacing(); throw new Error(`Nothing to place it on from [${at}] along [${toward}]: give exact true, or another point.`); }
    k.placeWith(r, { quiet: true });
    k.cancelPlacing();
    const p = ed.selected, name = p ? nameOf(p) : '';
    if (!name) throw new Error('It could not be placed there.');
    const e = ed.edits.added.find((x) => x.name === name);
    if (e && (yaw !== undefined || props)) {      // part of the placement's own undo step
      if (yaw !== undefined) e.rot = [e.rot?.[0] || 0, ((Math.round(yaw) % k.YAW) + k.YAW) % k.YAW, e.rot?.[2] || 0];
      if (props) for (const [key, v] of Object.entries(props)) (e.props = e.props || {})[key] = String(v);
      k.rebuildProxies(); k.select(k.proxyOf(name)); k.setDirty();
    }
    const model = e && !block ? k.modelBox?.(name) : null;
    if (model && hang && !exact) {                // the end of its wire or rod on the ceiling, whatever its collision height
      const top = k.surfaceFrom([e.loc[0], e.loc[1], model.hi[2] - 1], [0, 0, 1], name);
      if (top !== null && Math.abs(top - 1) > 0.1) { e.loc = [e.loc[0], e.loc[1], r1(e.loc[2] + top - 1)]; k.rebuildProxies(); k.select(k.proxyOf(name)); k.setDirty(); }
    }
    const warning = model ? standing([name])[0]?.problem : '';
    return { ...OPS.object({ name }), ...(warning ? { warning: `${warning} (check_placement)` } : {}) };
  },
  // what floats, sinks, hangs with a gap or looks at a wall (placement.js), for the objects named, near a point, or all
  placement({ names = null, near = null, radius = 1024 }) {
    need();
    const found = standing(names, near, radius);
    return { checked: found.checked, ...(found.waiting ? { notLoaded: found.waiting } : {}), problems: found.slice(0, 200), ...(found.length ? {} : { note: 'Everything touches what it stands on, hangs from or is fixed to.' }) };
  },
  async picture({ tex, at, toward = [0, 0, -1], exact = false, width = 128, height, thickness = 4, face }) {
    const k = needEditable(), script = E().script;
    const vector = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
    if (typeof tex !== 'string' || !tex.trim() || !vector(at) || !vector(toward) || !toward.some(v => v !== 0))
      throw new Error('Give a texture, a finite position and a nonzero placement direction.');
    if (face !== undefined && !['-x', '+x', '-y', '+y'].includes(face)) throw new Error('Picture face: -x, +x, -y or +y.');
    const valid = v => Number.isFinite(v) && v > 0 && v <= 16384;
    if (!valid(width) || !valid(thickness) || (height !== undefined && !valid(height))) throw new Error('Picture dimensions must be positive and at most 16384.');
    const img = await k.signPicture(tex);
    if (!img) throw new Error(`Texture "${tex}" could not be loaded; no picture was placed.`);
    needEditable();
    if (E().script !== script) throw new Error('The map changed while the picture was loading.');
    height ??= width * img.height / img.width;
    if (!valid(height)) throw new Error('The picture height is outside the supported range.');
    const item = { box: true, sign: true, size: [thickness, thickness, height],
      picture: { tex, width, height, thickness, face, exact } };
    k.startPlacing(item);
    let name;
    try {
      const r = exact ? { p: k.T(at), n: new THREE.Vector3(0, 1, 0), hit: k.T(at), tex: null }
        : k.placeOnRay(new THREE.Raycaster(k.T(at), k.T(toward).normalize()));
      if (!r) throw new Error('No surface at that position: use exact or another placement ray.');
      name = await k.placeWith(r, { quiet: true });
    } finally { if (k.placing === item) k.cancelPlacing(); }
    if (!name) throw new Error('The picture could not be placed.');
    return OPS.object({ name });
  },
  // a door of the game's library (Objects > Movers) in a doorway (17 Nov 2026, Gabby: the assistant's doors opened
  // toward JC and hit him). at: the floor in the doorway's middle; through: the way one walks through it (yaw);
  // opens: 'into' (the way that takes it into the room `into` is in), 'away' (from whoever opens it, game class
  // UCDoorMover), 'built' or 'other' (its map's own way, or the other); meets: what it does when someone is in its way
  // (MEETS: ignore, the default, goes through them; stop, return, crush)
  async door({ at, through = 0, opens = 'into', into, piece = '', width, meets }) {
    const k = needEditable(), script = E().script;
    const vector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
    if (!vector(at)) throw new Error('at: the floor in the middle of the doorway, [x, y, z].');
    if (!['into', 'away', 'built', 'other'].includes(opens)) throw new Error('opens: into, away, built or other.');
    if (meets !== undefined && !MEETS.includes(meets)) throw new Error('meets: ' + MEETS.join(', ') + '.');
    if (opens === 'into' && !vector(into)) throw new Error('A door opens into a room: give into, a point [x, y, z] inside the room it should swing into (the room the player enters through it, not the corridor he comes from), or opens "away".');
    const catalog = await k.api('/api/pieces');
    const doors = (catalog.items || []).filter((it) => it.kind === 'door');
    if (!doors.length) throw new Error('The game\'s doors are not read yet: in Objects > Movers, read the game\'s maps (the Pieces scan), then try again.');
    const t = String(piece || '').toLowerCase(), hinged = (it) => !(it.travel || []).some((v) => Math.abs(v) > 1);
    const wide = (it) => Math.max(it.size[0], it.size[1]);
    let pool = doors.filter((it) => it.id === piece);
    if (!pool.length && t) pool = doors.filter((it) => `${it.id} ${it.label} ${it.map}`.toLowerCase().includes(t));
    if (!pool.length && t) throw new Error(`No library door matches "${piece}" (try wood, metal, glass, a map name, or leave it out).`);
    if (!pool.length) pool = doors;
    // a hinged door for into/away/other (a sliding one has no way to choose); then the size closest to the doorway's
    const want = Number.isFinite(width) && width > 0 ? width : 64;
    const best = [...pool].sort((a, b) => (hinged(b) - hinged(a)) * (opens === 'built' ? 0 : 1)
      || Math.abs(wide(a) - want) + Math.abs(a.size[2] - 128) - Math.abs(wide(b) - want) - Math.abs(b.size[2] - 128))[0];
    const clip = await k.api('/api/piece_prefab?id=' + encodeURIComponent(best.id), {});
    if (!clip || clip.kind !== 'prefab' || !clip.mover) throw new Error(`The door ${best.id} could not be made ready.`);
    needEditable();
    if (E().script !== script) throw new Error('The map changed while the door was made ready.');
    // the door's thin side across the way through: turned so that it closes the doorway
    const thinX = best.size[0] < best.size[1];             // as it stands in its map, which is the piece's yaw 0
    const yaw = ((Math.round(through) + (thinX ? 0 : -k.YAW / 4)) % k.YAW + k.YAW) % k.YAW;
    const item = { prefab: clip, radius: 4, height: 0, turn: yaw };
    k.startPlacing(item);
    const before = (E().edits.prefabs || []).length;
    try {
      const r = k.placeOnRay(new THREE.Raycaster(k.T([at[0], at[1], at[2] + 40]), k.T([0, 0, -1]).normalize()))
        || { p: k.T(at), n: new THREE.Vector3(0, 1, 0), hit: k.T(at), tex: null };
      k.placeWith(r, { quiet: true });
    } finally { if (k.placing === item) k.cancelPlacing(); }
    const entry = (E().edits.prefabs || [])[before];
    if (!entry) throw new Error('The door could not be placed there.');
    entry.moverSettings = { ...entry.moverSettings, opens, ...(opens === 'into' ? { into: into.map((v) => Math.round(v)) } : {}),
      ...(meets ? { meets } : {}) };
    // room to open (door-room.js; the Discord's gate in a narrow alley): 'into' a room with no room for it takes the
    // way that has room, and says so; any other way that goes into something is said too
    let room = null, warning = '';
    if (hinged(best)) {
      try {
        const got = await k.doorRoom(entry);
        room = got.room;
        const way = wayOf(opens, entry.moverSettings.into, got.middle), free = way === 'built' ? 'other' : 'built';
        if (opens === 'into' && room && !room[way] && room[free]) {
          entry.moverSettings = { ...entry.moverSettings, opens: free };
          delete entry.moverSettings.into;
          warning = `No room for it to open into that room (something is in the way there): it opens the other way (opens "${free}").`;
        } else warning = (await k.doorRoom(entry)).note;
      } catch (_) { /* the check is a help: the door is placed all the same */ }
    }
    k.setDirty(); k.rebuildProxies();
    return { ...pasteInfo(entry), piece: best.id, hinged: hinged(best), ...(room ? { room } : {}), ...(warning ? { warning } : {}),
      note: hinged(best) ? 'Rebuild to play it.' : 'This door slides: it has no side to open toward.' };
  },
  move({ name, loc, yaw, scale, size }) {
    const k = needEditable(), p = proxyOrFail(name);
    if (p.userData.kind === 'structure') throw new Error(`${name} is a structure: move it with the gizmo, or run_js.`);
    k.pushUndo(`Assistant: move ${name}`);
    if (loc) p.position.copy(k.T(loc));
    if (yaw !== undefined) p.rotation.y = k.yawToRad(yaw);
    if (size && p.userData.box) p.scale.set(size[0], size[2], size[1]);
    if (scale !== undefined && !p.userData.box) p.scale.setScalar(scale / k.builtScale(name));
    k.commit(p);
    return OPS.object({ name });
  },
  set({ name, props }) {
    const k = needEditable(), a = k.allActors().find((x) => x.name === name);
    if (!a) return setPiece(k, name, props);
    // "label" names a block (setPiece); on an object the game has no such property: it was saved and did nothing
    // (26 Nov 2026, Blackout Protocol: a switch "labelled" kept its old name)
    const labelKey = Object.keys(props || {}).find((key) => key.toLowerCase() === 'label');
    if (labelKey && props[labelKey] !== null && !(OPS.object({ name }).classes || []).some((c) => /^UC(Link|Rule|RuleAlso)$/.test(c)))
      throw new Error(`${name} has no property label: the name an object shows in the editor and the game is FamiliarName`
        + " (a character's BindName is the name its conversations and the rules know it by).");
    for (const [key, v] of Object.entries(props)) { if (v === null) k.unsetProp(a, key); else k.setProp(a, key, String(v)); }
    k.rebuildProxies();
    const p = k.proxyOf(name);
    if (p) k.select(p); else k.showDetails();
    return OPS.object({ name });
  },
  classes({ text = '', category = '', limit = 40 }) {
    const k = need(), t = text.toLowerCase(), c = category.toLowerCase();
    const byClass = new Map();                   // one entry a class, with every category it is in ("Most used" too)
    for (const cat of K().palette()) for (const it of cat.items || []) {
      const key = it.cls + '|' + it.name;
      if (!byClass.has(key)) byClass.set(key, { cls: it.cls, name: it.name, categories: [] });
      byClass.get(key).categories.push(cat.category);
    }
    const hits = [...byClass.values()].filter((it) => (!t || `${it.cls} ${it.name}`.toLowerCase().includes(t))
      && (!c || it.categories.some((x) => String(x).toLowerCase().includes(c))));
    return { count: hits.length, classes: hits.slice(0, Math.max(1, Math.min(300, limit))),
      categories: k.palette().map((cat) => cat.category), blocks: 'place_object with cls "block" (size, tex) makes a block' };
  },
  async textures({ text = '', limit = 40 }) {
    need();
    const t = text.toLowerCase(), index = await K().api('/api/texture_index');
    const hits = (index.packages || []).flatMap((pkg) => pkg.textures.map(([name, ref]) => ({ name, ref, package: pkg.name })))
      .filter((x) => !t || `${x.name} ${x.package}`.toLowerCase().includes(t));
    return { count: hits.length, textures: hits.slice(0, Math.max(1, Math.min(300, limit))) };
  },
  // a wall, road, floor, ceiling (points along it / round it), stairs or a roof (A and B), as Tools > Draw makes them
  draw({ kind, points, closed = false, settings = {} }) {
    const k = needEditable(), ed = E(), defaults = DRAW_DEFAULTS[kind];
    if (!defaults) throw new Error(`kind: one of ${Object.keys(DRAW_DEFAULTS).join(', ')}.`);
    const two = kind === 'stairs' || kind === 'roof', least = kind === 'floor' || kind === 'ceiling' ? 3 : 2;
    if (!Array.isArray(points) || points.some((q) => !Array.isArray(q) || q.length !== 3 || q.some((v) => !Number.isFinite(+v))))
      throw new Error('points: a list of [x, y, z].');
    if (two ? points.length !== 2 : points.length < least) throw new Error(two ? `${kind}: two points, A and B.` : `${kind}: at least ${least} points.`);
    const unknown = Object.keys(settings).filter((key) => !(key in defaults));
    if (unknown.length) throw new Error(`Not settings of a ${kind}: ${unknown.join(', ')} (its settings: ${Object.keys(defaults).join(', ')}).`);
    const used = new Set((ed.edits.drawn || []).map((x) => x.name));
    let i = 0;
    while (used.has('UCDrawn' + i)) i++;
    const r1p = (v) => Math.round(+v * 10) / 10;
    const piece = { name: 'UCDrawn' + i, kind, pts: points.map((q) => [r1p(q[0]), r1p(q[1])]), z: r1p(points[0][2]), ...settings };
    if (closed && (kind === 'wall' || kind === 'road')) piece.closed = true;
    if (two && points[1][2] !== points[0][2]) piece.rise = r1p(points[1][2] - points[0][2]);
    k.pushUndo(`Assistant: draw a ${kind}`);
    (ed.edits.drawn = ed.edits.drawn || []).push(piece);
    k.setDirty(); k.rebuildProxies();
    const p = proxyNamed(piece.name);
    if (p) { k.select(p); k.warnHiddenKinds([p], 'Drawn'); }       // the Show menu hides or locks the blocks: the user is told
    return OPS.object({ name: piece.name });
  },
  // several calls in one: in order, each as on its own; it stops at the first that fails
  async batch({ calls }) {
    need();
    const results = [];
    for (const [index, { op, args = {} }] of calls.entries()) {
      const fn = OPS[op];
      if (!fn || op === 'batch') return { done: index, results, error: { index, message: `Not a call a batch can make: ${op}` } };
      const { pending, asked } = answering(args, () => fn(args));
      try {
        const value = await pending;
        results.push(asked.length ? { value, asked } : value);
      } catch (e) {
        return { done: index, results, error: { index, message: e?.message || String(e), asked } };
      }
    }
    return { done: calls.length, results };
  },
  delete({ names }) {
    const k = needEditable(), deleted = [], kept = [];
    for (const n of names) {
      const p = proxyNamed(n);
      if (!p) { kept.push(n); continue; }
      k.select(p); k.deleteSelected();
      (proxyNamed(n) && !E().edits.deleted?.[n] ? kept : deleted).push(n);
    }
    return { deleted, notDeleted: kept };
  },
  undo({ steps = 1 }) { const k = needEditable(); let n = 0; while (n < steps && k.undoStep()) n++; return { undone: n, left: k.undoDepth }; },
  redo({ steps = 1 }) { const k = needEditable(); let n = 0; while (n < steps && k.redoStep()) n++; return { redone: n, left: k.redoDepth }; },
  async save() {
    // only what the save wrote (13 Nov 2026, Edge Lab: the newest four rows said "Map exit placed: choose where it
    // leads" again on each save, written when the exit was placed)
    const k = needEditable(), before = document.getElementById('log')?.children.length || 0, saved = await k.save();
    const after = document.getElementById('log')?.children.length || 0;
    return { saved, dirty: E().dirty, storyDirty: !!window.__story?.dirty, messages: messages(Math.max(0, after - before)) };
  },
  async rebuild({ mode = 'auto' }) {
    needEditable();
    const before = document.getElementById('log')?.children.length || 0;
    await E().rebuild(mode);
    const after = document.getElementById('log')?.children.length || 0;
    return { messages: messages(Math.max(0, after - before)), dirty: E().dirty };
  },
  async view({ from, look_at: lookAt, focus, width = 960, keep = false, clean = true, mode }) {
    const k = need(), before = k.lightMode;
    if (mode && !['lit', 'unlit', 'shaded'].includes(mode)) throw new Error('mode: lit, unlit or shaded.');
    if (mode && mode !== before) { k.setLightMode(mode); await new Promise((r) => requestAnimationFrame(() => r())); }
    let shot;
    try { shot = k.viewShot({ from, lookAt, focus: focus ? proxyOrFail(focus) : null, keep, clean }); }
    finally { if (mode && mode !== before) k.setLightMode(before); }
    const image = await scaled(shot.url, Math.max(160, Math.min(1600, width | 0 || 960)));
    return { image, camera: shot.camera, yaw: shot.yaw, pitch: shot.pitch };
  },
  async story_list() {
    const s = await story();
    return { dialogues: s.dialogues.map((d) => ({ id: d.id, title: d.title, owner: d.owner, start: d.start, once: d.once, steps: (d.steps || []).length })),
      events: (s.events || []).length,
      infolinks: (s.infolinks || []).map((il) => ({ id: il.id, title: il.title, caller: il.caller, lines: (il.lines || []).length })),
      unsaved: !!window.__story.dirty };
  },
  async story_get({ dialogue, infolink }) {
    if (infolink) return { infolink: JSON.parse(JSON.stringify(infoLinkOf(await story(), infolink))), callers: window.__story.callers() };
    const d = dialogueOf(await story(), dialogue);
    d.steps = d.steps || [];
    ensureIds(d.steps);                  // as the Graph view does: ids are not a change
    const g = graphOf(d.steps);
    return { dialogue: JSON.parse(JSON.stringify(d)),
      graph: { start: g.start, nodes: g.nodes.map((n) => ({ id: n.id, type: n.step.type, outs: n.outs.map((o) => Object.assign({ port: o.port, to: o.to }, o.text ? { text: o.text } : {}, o.broken ? { broken: true } : {})) })),
        unreachable: g.nodes.filter((n) => !g.reachable.has(n.id)).map((n) => n.id) } };
  },
  async story_write({ dialogue, owner, fields, steps, infolink }) {
    await story();
    if (infolink) return writeInfoLink(infolink, fields || {});
    if (!dialogue && !owner) throw new Error('Give the dialogue to change, or the owner (a character\'s name) of a new one.');
    if (steps &&(!Array.isArray(steps) || steps.some((s) => !s || typeof s.type !== 'string')))
      throw new Error('steps: the whole list of steps, each with its type (as story_get gives them).');
    // a dialogue's, a step's and an answer's conditions are states only: the game's conversations check flags
    // (story.py checks them so at the build; 13 Nov 2026, Deep Ops: an answer kept to "credits >= 200" was taken here,
    // then never shown by story_play, with no word why)
    const notStates = (reqs, where) => (Array.isArray(reqs) ? reqs : []).filter((c) => c && typeof c === 'object' && ((c.type && c.type !== 'flag') || !c.flag))
      .map((c) => `${where}: ${c.type || 'a condition with no state'}`);
    const wrong = [...notStates(fields && fields.requires, 'the dialogue'),
      ...(steps || []).flatMap((s, i) => [...notStates(s.requires, `step ${i + 1}`),
        ...(s.options || []).flatMap((o, k) => notStates(o && o.requires, `step ${i + 1}, answer ${k + 1}`))])];
    if (wrong.length) throw new Error(`A dialogue's conditions are states only (the game's conversations check flags): ${wrong.join('; ')}. `
      + 'For the player\'s credits, health or skill points use a checkvalue step (valueType EP_Credits..., condition, amount, goto); '
      + 'for an item a checkitem step; or a rule (Logic) that sets a state.');
    if (!dialogue) dialogue = (await window.__story.newDialogue(owner)).id;     // after the checks: a refused write makes none
    await window.__story.edit((s) => {
      const d = dialogueOf(s, dialogue);
      for (const [key, v] of Object.entries(fields || {})) {
        if (key === 'id' || key === 'steps') continue;
        if (v === null) delete d[key]; else d[key] = v;
      }
      if (steps) d.steps = JSON.parse(JSON.stringify(steps));
    });
    return OPS.story_get({ dialogue });
  },
  async story_play({ dialogue, state = {}, choices = [] }) {
    const d = dialogueOf(await story(), dialogue);
    d.steps = d.steps || [];
    ensureIds(d.steps);                  // the ids story_get shows, on what is said
    const play = createPlay(d.steps, state), said = [], queue = [...choices];
    const now = () => ({ flags: play.state.flags, credits: play.state.credits, health: play.state.health,
      skillpoints: play.state.skillpoints, items: [...play.state.items] });
    for (let i = 0; i < 500; i++) {
      const e = play.next();
      if (e.type === 'line') said.push({ who: e.who, text: e.text, id: e.id });
      else if (e.type === 'effect') said.push({ effect: e.text, id: e.id });
      else if (e.type === 'choice') {
        if (!queue.length) return { said, waiting: { id: e.id, options: e.options }, state: now() };
        const k = queue.shift(), o = e.options.find((x) => x.k === k);
        if (!o || !o.shown) throw new Error(`Answer ${k} is not shown at ${e.id}: ${JSON.stringify(e.options)}`);
        said.push({ jc: o.text, answer: k, id: e.id });
        play.choose(k);
      } else return { said, end: e.why, at: e.id, state: now() };
    }
    return { said, end: 'Stopped after 500 steps', state: now() };
  },
  // the level logic: read (with the ids), what an object offers, the problems, a run in the simulator, a proposal the
  // user accepts or not in the Logic window (it changes nothing itself), and what became of it
  async logic_read({ object = '', format = 'both' }) { return L().read({ object, format }); },
  async logic_offer({ object = '' }) { return L().offer({ object }); },
  async logic_check() { return L().check(); },
  async logic_try({ fire = [], seconds = 5, start = {}, from = '' }) { return L().tryRun({ fire, seconds, start, from }); },
  async logic_propose({ ops, summary = '', fire, seconds = 5, start, from }) { needEditable(); return L().propose({ ops, summary, fire, seconds, start, from }); },
  logic_proposal() { return L().status(); },
  async logic_why({ rule = '', object = '' }) { return L().why({ rule, object }); },
  async logic_log({ rule = '', last = 200, raw = false }) { return L().log({ rule, last, raw }); },
  // the project's patterns of rules (P8): listed, or one placed in the open map now (one undoable step)
  async logic_patterns({ action = 'list', pattern = '', slots = {} }) {
    if (action === 'place') needEditable();
    return L().patterns({ action, pattern, slots });
  },
  async run_js({ code }) { return await new AsyncFunction(code)(); },
};

// start(): a call's own first steps, the editor's confirm() questions they ask answered (args.confirm, else no) and
// kept in `asked`. Only those: one asked later, while it saves or loads, may come from the user's own click, and the
// user answers it. {pending: its promise, asked}
function answering(args, start) {
  const asked = [], saved = [window.confirm, window.alert, window.prompt];
  window.confirm = (q) => { asked.push(String(q)); return args.confirm === true; };
  window.alert = (q) => { asked.push(String(q)); };
  window.prompt = (q) => { asked.push(String(q)); return null; };
  let pending;
  try { pending = Promise.resolve(start()); } catch (e) { pending = Promise.reject(e); } finally { [window.confirm, window.alert, window.prompt] = saved; }
  return { pending, asked };
}
// an InfoLink of the map's Story by its id or its title
function infoLinkOf(s, key) {
  const il = (s.infolinks || []).find((x) => x.id === key) || (s.infolinks || []).find((x) => x.title === key);
  if (!il) throw new Error(`No InfoLink "${key}" in this map (story_list gives them; infolink "new" makes one).`);
  return il;
}
// an InfoLink written (infolink "new": a new one): title, caller (a bind name of story_get's callers, its name follows;
// or any name with name), once, lines [{text}], do (the Story's actions when it plays), hush (false: talking goes on)
async function writeInfoLink(key, fields) {
  const callers = window.__story.callers(), FIELDS = ['title', 'caller', 'name', 'once', 'lines', 'do', 'hush', 'style'];
  const unknown = Object.keys(fields).filter((k) => !FIELDS.includes(k));
  if (unknown.length) throw new Error(`Not fields of an InfoLink: ${unknown.join(', ')} (it has: ${FIELDS.join(', ')}).`);
  if ('lines' in fields && (!Array.isArray(fields.lines) || !fields.lines.length || fields.lines.some((l) => !l || typeof l.text !== 'string')))
    throw new Error('lines: a list of {text}, what the caller says (one line each).');
  if ('do' in fields && (!Array.isArray(fields.do) || fields.do.some((a) => !a || typeof a.type !== 'string')))
    throw new Error("do: a list of the Story's actions, each with its type (as a dialogue's do steps).");
  const known = fields.caller && callers.find(([b]) => b.toLowerCase() === String(fields.caller).toLowerCase());
  if (fields.caller && !known && !fields.name)
    throw new Error(`"${fields.caller}" has no portrait in the game: one of ${callers.map(([b]) => b).join(', ')}, or give its name too (a caller with no portrait).`);
  if (key === 'new') key = (await window.__story.newInfoLink()).id;
  else infoLinkOf(await story(), key);
  await window.__story.edit((s) => {
    const il = infoLinkOf(s, key);
    for (const [k, v] of Object.entries(fields)) { if (v === null && k !== 'caller') delete il[k]; else if (v !== null) il[k] = JSON.parse(JSON.stringify(v)); }
    if (known) { il.caller = known[0]; if (!fields.name) il.name = known[1]; }
  });
  return { infolink: JSON.parse(JSON.stringify(infoLinkOf(await story(), key))) };
}
// a placed piece of the library (a door, a lift, a piece, a prefab): named paste~<its number>, as the editor names it
const pasteNamed = (name) => (E().edits.prefabs || []).find((e) => 'paste~' + e.pid === name) || null;
function pasteInfo(e) {
  const pivot = e.pivot || [0, 0, 0], off = e.offset || [0, 0, 0];
  return { name: 'paste~' + e.pid, cls: e.mover ? e.mover.kind : 'piece', label: e.label || '', loc: pivot.map((v, i) => r1(v + off[i])),
    yaw: e.yaw || 0, ...(e.mover ? { mover: { ...e.mover, ...e.moverSettings } } : {}) };
}
// what a library door does when someone is in its way (the Inspector's Meets someone; moving_pieces.MEETS)
const MEETS = ['ignore', 'stop', 'return', 'crush'];
// a placed door's opening (opens, into) and meets as the Inspector's Opens and Meets someone set them
function setPaste(k, e, props) {
  const unknown = Object.keys(props).filter((key) => !['opens', 'into', 'meets'].includes(key));
  if (unknown.length || !e.mover || e.mover.kind !== 'door')
    throw new Error(`paste~${e.pid}: ${e.mover?.kind === 'door' ? 'a door takes opens (into, away, built, other), into (a point in the room it opens into) and meets (ignore, stop, return, crush)' : 'only a door\'s opens can be set here; move it with the gizmo'}.`);
  const next = { ...e.moverSettings };
  for (const [key, v] of Object.entries(props)) { if (v === null) delete next[key]; else next[key] = v; }
  const vector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (next.opens && !['into', 'away', 'built', 'other'].includes(next.opens)) throw new Error('opens: into, away, built or other.');
  if (next.meets && !MEETS.includes(next.meets)) throw new Error('meets: ' + MEETS.join(', ') + '.');
  if (next.opens === 'into' && !vector(next.into)) throw new Error('opens "into" needs into: a point [x, y, z] inside the room the door swings into.');
  k.pushUndo(`Assistant: door paste~${e.pid} opens`);
  e.moverSettings = next;
  k.setDirty(); k.rebuildProxies();
  if (!k.doorRoom) return pasteInfo(e);
  // and whether it has room to open that way (door-room.js)
  return k.doorRoom(e).then(({ room, note }) => ({ ...pasteInfo(e), ...(room ? { room } : {}), ...(note ? { warning: note } : {}) }))
    .catch(() => pasteInfo(e));
}
// a block's or a drawn piece's fields, as their panels set them (their size: move_object; null: back to the default)
function setPiece(k, name, props) {
  const paste = pasteNamed(name);
  if (paste) return setPaste(k, paste, props);
  const ed = E(), b = (ed.edits.boxes || []).find((x) => x.name === name), d = (ed.edits.drawn || []).find((x) => x.name === name);
  if (!b && !d) throw new Error(`${name}: nothing of that name in the map (find_objects gives the names).`);
  // a block also takes mover (a moving block, as the Inspector's Kind) and door (the Inspector's Quick door: how it
  // slides open, its own size in 2 s; 13 Nov 2026, Deep Ops: the assistant could not make a door at all); its label
  // (the name the rules show) and climb / climbOff (the Inspector's Kind "Climbable area" and its "starts off"; 26 Nov
  // 2026, Blackout Protocol: the assistant could name no block and make no ladder)
  const allowed = b ? ['tex', 'solid', 'mover', 'door', 'label', 'climb', 'climbOff'] : [...Object.keys(DRAW_DEFAULTS[d.kind] || {}), 'closed'];
  const unknown = Object.keys(props).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new Error(`Not fields of ${name}: ${unknown.join(', ')} (it has: ${allowed.join(', ')}${b ? '; its size and place: move_object' : ''}).`);
  const SLIDES = ['up', 'down', '+x', '-x', '+y', '-y'];
  if (b && props.door != null && !SLIDES.includes(props.door)) throw new Error(`door is how it slides open: ${SLIDES.join(', ')}.`);
  if (b && (b.hole || b.water || b.portal || b.climb) && (props.mover || props.door)) throw new Error(`${name}: holes, water, portals and climbable areas cannot move; a solid or detail block can.`);
  if (b && props.climb && (b.mover || b.hole || b.water || b.portal)) throw new Error(`${name}: a moving block, a hole, water or a portal cannot be a climbable area; a solid block can.`);
  if (b && props.climbOff != null && !(props.climb || (b.climb && props.climb !== false))) throw new Error(`${name}: climbOff (it starts off) is for a climbable area: give climb true too.`);
  if (b && props.label != null && typeof props.label !== 'string') throw new Error('label is a text (null or "": none).');
  k.pushUndo(`Assistant: change ${name}`);
  for (const [key, v] of Object.entries(props)) {
    if (b && key === 'door') {
      if (v === null) { if (ed.edits.motions) delete ed.edits.motions[name]; continue; }
      const size = [0, 1, 2].map((i) => b.hi[i] - b.lo[i]);
      const off = { up: [0, 0, size[2]], down: [0, 0, -size[2]], '+x': [size[0], 0, 0], '-x': [-size[0], 0, 0], '+y': [0, size[1], 0], '-y': [0, -size[1], 0] }[v];
      b.mover = true; b.solid = true; delete b.sky;
      (ed.edits.motions ||= {})[name] = { pos: [{ t: 0, v: [0, 0, 0], e: 1 }, { t: 2, v: off, e: 1 }], rot: [], scale: [], mode: 'once', autoplay: false };
    } else if (b && key === 'climb') {               // as the Inspector's Kind "Climbable area (ladder)"
      if (v) { b.climb = true; b.solid = true; delete b.water; delete b.portal; delete b.hole; delete b.sky; } else { delete b.climb; delete b.climbOff; }
    } else if (b && key === 'climbOff') {
      if (v) b.climbOff = true; else delete b.climbOff;
    } else if (b && key === 'label') {
      if (v && v.trim()) b.label = v.trim(); else delete b.label;
    } else if (b && key === 'mover') {
      if (v) { b.mover = true; b.solid = true; delete b.sky; } else { delete b.mover; if (ed.edits.motions) delete ed.edits.motions[name]; }
    } else if (v === null) delete (b || d)[key]; else (b || d)[key] = v;
  }
  k.setDirty(); k.rebuildProxies();
  const p = proxyNamed(name);
  if (p) k.select(p);
  return OPS.object({ name });
}

// one call, told in the corner while it runs
async function run({ op, args }) {
  const fn = OPS[op];
  if (!fn) return { ok: false, error: `This page cannot do "${op}": reload it (it may be older than the server).` };
  working(op);
  const { pending, asked } = answering(args || {}, () => fn(args || {}));
  try {
    let value = await pending;
    value = JSON.parse(JSON.stringify(value ?? null));
    if (asked.length) value = value && typeof value === 'object' && !Array.isArray(value) ? Object.assign(value, { asked }) : { value, asked };
    return { ok: true, value };
  } catch (e) {
    return { ok: false, error: (e?.message || String(e)) + (asked.length ? ` (the editor asked: ${asked.join(' | ')})` : '') };
  } finally {
    working(null);
  }
}
// what the assistant is doing, in a corner of the editor: the user always sees when it acts
let badge = null, badgeTimer = 0;
function working(op) {
  if (!badge) {
    badge = document.createElement('div');
    badge.className = 'agent-badge'; badge.setAttribute('role', 'status');
    badge.style.cssText = 'position:fixed;right:12px;bottom:34px;z-index:50;padding:4px 10px;border-radius:12px;font-size:11px;'
      + 'background:var(--panel, #1b1f27);color:var(--ink, #e8e8e8);border:1px solid var(--accent, #d9b45a);pointer-events:none;';
    document.body.appendChild(badge);
  }
  clearTimeout(badgeTimer);
  if (op) { badge.textContent = `AI assistant: ${op.replace(/_/g, ' ')}`; badge.hidden = false; }
  else badgeTimer = setTimeout(() => { badge.hidden = true; }, 1500);
}

// this load of the page: the server hands calls only to the newest load that still asks, never to the long poll a
// reloaded page left behind (agent_bridge.Calls)
const PAGE = (crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`).replace(/[^\w-]/g, '');

async function loop() {
  for (;;) {
    let job;
    try {
      const r = await fetch(`/api/agent/next?page=${PAGE}`);
      if (r.status === 409) return;             // not a project's page, or its project was closed
      job = r.ok ? await r.json() : null;
    } catch (_) { job = null; }
    if (!job || job.off) { await sleep(job?.off ? 4000 : 10000); continue; }
    if (job.superseded) { await sleep(3000); continue; }    // a newer load of this page (another tab) takes the calls
    if (!job.id) continue;
    const answer = await run(job);
    let body;
    try { body = JSON.stringify(Object.assign({ id: job.id }, answer)); }
    catch (e) { body = JSON.stringify({ id: job.id, ok: false, error: 'The answer could not be sent: ' + e.message }); }
    await fetch('/api/agent/result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).catch(() => {});
  }
}
if (window.__projectContext?.id) loop();

// ---------------------------------------------------------------- Tools > AI assistant...
let dialog = null;
async function call(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The request failed.');
  return j;
}
const quote = (part) => (/[\s"]/.test(part) ? `"${part}"` : part);
async function render() {
  const $ = (s) => dialog.querySelector(s);
  let info;
  try { info = await call('/api/agent/status'); } catch (e) { $('main').innerHTML = `<p class="as-bad">${esc(e.message)}</p>`; return; }
  // shown with the user's folders as %LOCALAPPDATA%... (no user name in a screenshot); copied as it really is
  const command = 'claude mcp add deusedix -- ' + info.command.map(quote).join(' ');
  const shown = 'claude mcp add deusedix -- ' + (info.shown || info.command).map(quote).join(' ');
  const seen = info.lastCall === null ? 'No assistant has called yet.' : info.lastCall < 90 ? `Connected: last call ${info.lastCall} s ago.` : `Last call ${Math.round(info.lastCall / 60)} min ago.`;
  $('main').innerHTML = `<label class="as-switch"><input type="checkbox" id="as-allow" ${info.allowed ? 'checked' : ''}> Let an AI assistant use this editor</label>
    <p class="as-note">An assistant connected through MCP (Claude Code, or any other MCP client) can then look at the open map and change it
      as you would: its changes are unsaved and undoable (Ctrl+Z) until it, or you, saves. It works on the project open here.</p>
    ${info.allowed ? `<label class="as-switch as-adv"><input type="checkbox" id="as-advanced" ${info.advanced ? 'checked' : ''}> Also allow advanced tools</label>
    <p class="as-note">Advanced tools run JavaScript in the editor's page and send any request to the project's server: whatever the editor can do.
      Text in maps, dialogues and mods made by other people could steer an assistant, so allow them only while you need them.</p>
    <p class="as-state">${esc(seen)}</p>` : ''}
    <label for="as-cmd">To connect Claude Code, run this once in a terminal:</label>
    <div class="as-row"><input type="text" id="as-cmd" readonly value="${esc(shown)}"><button type="button" id="as-copy">Copy</button></div>
    <p class="as-note">Other assistants: start <code id="as-server">${esc((info.shown || info.command).map(quote).join(' '))}</code> as an MCP server (stdio).</p>`;
  const update = async (e, body) => {
    try { await call('/api/projects/assistant', body); } catch (err) { e.target.checked = !e.target.checked; alert(err.message); }
    render();
  };
  $('#as-allow').onchange = (e) => update(e, { allow: e.target.checked });
  if ($('#as-advanced')) $('#as-advanced').onchange = (e) => update(e, { allow: true, advanced: e.target.checked });
  $('#as-copy').onclick = () => { navigator.clipboard?.writeText(command); $('#as-copy').textContent = 'Copied'; };
  // text copied from the dialog is the real command too (%LOCALAPPDATA% means nothing to PowerShell)
  for (const [el, real] of [[$('#as-cmd'), command], [$('#as-server'), info.command.map(quote).join(' ')]])
    el.addEventListener('copy', (e) => { e.preventDefault(); e.clipboardData.setData('text/plain', real); });
}
function open() {
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.className = 'map-dialog assistant-dialog'; dialog.setAttribute('aria-labelledby', 'as-title');
    document.body.appendChild(dialog);
    const css = document.createElement('style');
    css.textContent = `.assistant-dialog main { max-width:560px; }
      .assistant-dialog .as-switch { display:flex; gap:8px; align-items:center; font-weight:600; margin:4px 0 8px; }
      .assistant-dialog .as-adv { font-weight:400; margin-top:10px; }
      .assistant-dialog .as-note { color:var(--dim); font-size:11px; margin:6px 0 10px; }
      .assistant-dialog .as-state { color:var(--ok); margin:0 0 10px; }
      .assistant-dialog .as-bad { color:var(--bad); }
      .assistant-dialog .as-row { display:flex; gap:6px; margin-top:4px; } .assistant-dialog .as-row input { flex:1; min-width:0; font-family:monospace; font-size:11px; }`;
    document.head.appendChild(css);
  }
  dialog.innerHTML = `<form method="dialog"><header><h2 id="as-title">AI assistant</h2><button type="button" data-close>Close</button></header>
    <main><p class="as-note">Reading…</p></main><footer><button type="button" data-close class="primary">Done</button></footer></form>`;
  for (const b of dialog.querySelectorAll('[data-close]')) b.onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
  render();
}
window.__assistant = { open, ops: Object.keys(OPS) };
