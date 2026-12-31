// BSP faces are addressed by their source brush and polygon, not by the BSP's temporary index.
// Edits are queued for Rebuild: UV changes require new lightmaps in Deus Ex.
import { faceShapes, growFaces, GROW_ANGLE } from './face-grow.js';
import { RECENT_ACTIONS } from './recent-textures.js';
import { indexRows, rowsFor, foldRows, queueProblem, splitTargets, groupBy, isRefusal, ROW_LIMIT } from './texture-slip.js';
import { SIZE, nextSize, sizeOfSlider, sliderOfSize, factorTo, common, shownSize, panBy } from './texture-numbers.js';
import { PF_AUTOUPAN, PF_AUTOVPAN } from './light-effects.js';
const SHADOW_LEVELS = [['ultra-low', 'Ultra Low'], ['low', 'Low'], ['normal', 'Normal'], ['high', 'High']];
const shadowOptions = (selected = '') => SHADOW_LEVELS.map(([value, label]) =>
  `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`).join('');
// the Look of a face: UnrealEd's surface properties (editor/surfaces.py FLAGS, the host's UC_SURFACE flags)
const FLAGS = [[0x400000, 'Unlit', 'Full brightness, no light or shadow on it (screens, lamps, signs)'],
  [0x4, 'Translucent', 'See-through, adding its colours (glass glare, holograms, light beams)'],
  [0x2, 'Masked', 'Its texture\'s first colour is a hole (fences, grates, foliage)'],
  [0x40, 'Modulated', 'Darkens and tints what is behind it (dirty glass, stains)'],
  [0x100, 'Two-sided', 'Drawn from both sides'],
  [0x8000000, 'Mirror', 'Reflects the room (a mirror, polished floors)'],
  [0x1, 'Invisible', 'Not drawn, still solid (invisible walls)'],
  [0x80, 'Fake backdrop', 'Shows the sky (the map\'s sky box) instead of its texture'],
  [0x100000, 'Special lit', 'Lit only by lights set to Special Lit'],
  [0x800, 'No smooth', 'Its texture pixels stay sharp (no filtering)'],
  [PF_AUTOUPAN, 'Auto U Pan', 'Moves the texture along U. Set the zone\'s Inspector > Texture panning > U speed (shared by its surfaces). View > Effects shows it after Rebuild.'],
  [PF_AUTOVPAN, 'Auto V Pan', 'Moves the texture along V. Set the zone\'s Inspector > Texture panning > V speed (shared by its surfaces). View > Effects shows it after Rebuild.']];
// onlyAfterRebuild(ids): how many of these faces show their queued alignment only after a Rebuild (the preview cannot);
// refOf(name): a typed texture's whole name (or a promise of it), null when the game has none called so;
// arriving(ref): its picture is being read from the game (seconds the first time); slip(): the Slip tool on, as Y (the panel's Drag it in the view); mappingOf(id): how a
// face's texture lies now, with its queued changes (surface-texture-preview.js current; null: not known), from which the
// panel's Size and Position are read; openPicker(input): the texture picker on a field
export function createSurfaceTools({ THREE, getEdits, pushUndo, setDirty, deselect, status, log, escapeHtml, textures,
  canShowPanel = () => true, canEditFace = () => true, onChange = () => {},
  recent = { list: () => [], add: () => {} }, picture = () => '', keyOf = () => '', onlyAfterRebuild = () => 0, slip = () => {},
  onMode = () => {}, attachPicker = () => {}, openPicker = () => {}, refOf = (name) => name, arriving = () => false, mappingOf = () => null }) {
  let faces = [], meshes = [], chosen = new Set(), overlays = [], mode = false;
  // the panel's own state: Size's width and height apart (as they are when they differ), the sections open, the texture the
  // picker is trying (its row in the queue: the next one tried takes its place), the faces Replace in whole map is
  // changing, the faces under the last click on an object, Size's slider while it is dragged
  let apart = false, tried = null, replacing = null, clicked = [], sizing = null;
  const open = { select: false, more: false };
  const target = f => ({ brush: f.brush, poly: f.poly });
  const selected = () => [...chosen].map(i => faces[i]).filter(Boolean);
  // the queued rows by face (texture-slip.js indexRows), made again when the queue changes: a face's rows found without
  // going through them all (a big slip queues thousands)
  let indexed = { rows: null, length: -1, index: null };
  function queued() {
    const rows = getEdits().surfaces || [];
    if (indexed.rows !== rows || indexed.length !== rows.length) indexed = { rows, length: rows.length, index: indexRows(rows) };
    return indexed.index;
  }
  // whether a target is a face of a locked structure (a face by its number, a whole brush by '*'): each face looked at once,
  // found as a row's faces are (indexRows)
  function lockedIn(targets) {
    const index = indexRows([{ targets }]);
    return faces.some(f => rowsFor(f, index).length && !canEditFace(f));
  }
  // why Save would refuse the queue with rows added (next: the queue then; surfaces.py), in the user's words, '' when
  // it takes it: the rows it had were checked when they were queued
  function refusal(next, before) {
    if (next.length > ROW_LIMIT) return `The map can hold ${ROW_LIMIT} queued surface changes; this would make ${next.length}: take some back first.`;
    const old = new Set(before);
    return queueProblem(next.filter(row => !old.has(row)));
  }
  const dispose = () => { for (const o of overlays) { o.removeFromParent(); o.geometry.dispose(); o.material.dispose(); } overlays = []; };
  // a mesh the 3D view shows, or only a view mode hides (Wireframe, Zones and Lightmap detail draw copies of it)
  const shown = m => { for (let o = m; o; o = o.parent) if (!o.visible && !(o === m && m.userData.viewHidden && m.userData.shownBefore !== false)) return false; return true; };
  function clear() { chosen.clear(); dispose(); }
  function highlight() {
    dispose();
    for (const mesh of meshes) {
      const positions = [], attr = mesh.geometry.getAttribute('position');
      (mesh.userData.faces || []).forEach((id, triangle) => {
        if (chosen.has(id)) for (let j = triangle * 3; j < triangle * 3 + 3; j++) positions.push(attr.getX(j), attr.getY(j), attr.getZ(j));
      });
      if (!positions.length) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      const fill = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xffd25a, transparent: true, opacity: .18,
        depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: 0xffd25a, depthWrite: false }));
      for (const o of [fill, edge]) { o.raycast = () => {}; mesh.add(o); overlays.push(o); }
    }
  }
  function effective(f, prop) {
    // UnrealEd's Ultra Low is both detail bits together, not High with an extra flag.
    let value = prop === 'texture' ? f.tex : (f.flags & 0x808000) === 0x808000 ? 'ultra-low' :
      f.flags & 0x800000 ? 'high' : f.flags & 0x8000 ? 'low' : 'normal';
    for (const row of rowsFor(f, queued())) if (row.op === prop) value = row.args[0];
    return value;
  }
  // a face's flags with the queued Look changes on top (in their order)
  function flagsOf(f) {
    let v = f.flags || 0;
    for (const row of rowsFor(f, queued())) if (row.op === 'flags') v = (v | row.args[0]) & ~row.args[1];
    return v;
  }
  // what each change of the faces is called as an undo step (the History panel, Edit > Undo); the rest are Align's modes
  const OP_STEPS = { texture: 'Face texture', flags: 'Face flags', shadows: 'Shadow detail', pan: 'Pan the texture',
    scale: 'Scale the texture', rotate: 'Rotate the texture', 'flip-u': 'Flip the texture U', 'flip-v': 'Flip the texture V' };
  // the Pan and the Scale that change nothing: not queued (a row would only take room in the map's queue)
  const NO_CHANGE = { pan: { args: [0, 0], say: 'Nothing to move: the texture is already there.' },
    scale: { args: [1, 1], say: 'Nothing to resize: the texture has that size already.' } };
  // fromStrip: a texture put from the strip of recent textures, which keeps its place there. Refused, saying why, when a
  // face is locked, it changes nothing, or Save would refuse the rows (surfaces.py's checks in its words: refusal): true
  // when queued, else false
  function queue(op, args = [], targets = selected().map(target), fromStrip = false) {
    if (!targets.length) return false;
    if (lockedIn(targets)) {
      status('Unlock the target structure before editing its surfaces.', 'warn'); return false;
    }
    const none = NO_CHANGE[op];
    if (none && args.length === none.args.length && args.every((v, i) => v === none.args[i])) { status(none.say, 'warn'); return false; }
    // more faces than one row may name (Replace in whole map): rows of 8192, one undo step
    const edits = getEdits(), before = edits.surfaces || [], rows = splitTargets(targets).map(part => ({ op, args, targets: part }));
    const why = refusal([...before, ...rows], before);
    if (why) { status(why, 'warn'); return false; }
    pushUndo(OP_STEPS[op] || `Align the texture: ${op}`);
    (edits.surfaces ||= []).push(...rows);
    setDirty();
    if (op === 'texture' && !fromStrip) recent.add(args[0]);
    onChange(op);
    const look = op === 'flags' ? FLAGS.filter(([bit]) => (args[0] | args[1]) & bit).map(([bit, label]) => (args[0] & bit ? '' : 'not ') + label).join(', ') : '';
    log(`${op === 'shadows' ? 'Shadow detail: ' + args[0] : op === 'flags' ? 'Look: ' + look : 'Surface ' + op}: ${targets.length} face target${targets.length === 1 ? '' : 's'}. Rebuild to apply${op === 'texture' ? '.' : ' and recalculate lighting.'}`);
    if (chosen.size) panel();
    return true;
  }
  // Rows made elsewhere (the Texture Slip: texture-slip.js slipResult), queued as one undo step named label, folded into
  // the pan and scale rows before them where that takes fewer (foldRows: the map holds ROW_LIMIT rows for good);
  // refused, saying why, when a face is locked or Save would refuse the queue. line: what the log says of them. It gives
  // { left: the rows the map can still take }, or false.
  function queueRows(rows, label, line) {
    if (!rows.length) return false;
    if (lockedIn(rows.flatMap(row => row.targets))) { status('Unlock the target structure before editing its surfaces.', 'warn'); return false; }
    const edits = getEdits(), before = edits.surfaces || [], next = foldRows(before, rows), why = refusal(next, before);
    if (why) { status(why, 'warn'); return false; }
    pushUndo(label);
    edits.surfaces = next;
    setDirty();
    onChange('slip');
    log(line);
    if (chosen.size) panel();
    return { left: ROW_LIMIT - next.length };
  }
  // The panel's texture field and picker: put on the faces at once. The picker tries one texture after the other: each
  // takes the place of the one tried before it, as long as that is the queue's last row (nothing else changed since)
  function tryTexture(ref, targets) {
    const rows = getEdits().surfaces || [], last = rows.at(-1);
    const again = !!tried && last === tried.row && tried.key === JSON.stringify(targets);
    if (again && last.args[0] === ref) return false;
    if (!queue('texture', [ref], targets)) return false;
    const now = getEdits().surfaces;
    tried = targets.length <= 4096 ? { row: now.at(-1), key: JSON.stringify(targets) } : null;
    if (again) { now.splice(now.length - 2, 1); onChange('texture'); if (chosen.size) panel(); }
    return true;
  }
  // ---- Size and Position: numbers that say how the texture lies, not steps added to it
  // the selected faces with their size (width and height: 1 = a texel a unit) and position (texels); one whose mapping is
  // not known (an old map, an alignment only a Rebuild shows) counts from as built: 1 and 0, with its queued rows
  function lies() {
    return [...chosen].filter(i => faces[i]).map(id => {
      const f = faces[id], m = mappingOf(id);
      if (m && !isRefusal(m)) return { f, size: [m.u, m.v].map(a => 1 / Math.hypot(...a)), pan: m.pan.slice(0, 2) };
      const size = [1, 1], pan = [0, 0];
      for (const { op, args } of rowsFor(f, queued())) for (const i of [0, 1]) if (op === 'scale') size[i] *= args[i]; else if (op === 'pan') pan[i] += args[i];
      return { f, size, pan };
    });
  }
  const rowsAs = (op, list, argsOf) => groupBy(list, argsOf).flatMap(({ key, items }) =>
    splitTargets(items.map(({ f }) => target(f))).map(targets => ({ op, args: key, targets })));
  const facesSaid = n => `${n} face${n === 1 ? '' : 's'}`;
  // the rows that give the faces this size (a number, null: as it is), or make it `by` times larger
  const sizeRows = (list, want, by = 1) => rowsAs('scale', list, ({ size }) => {
    const k = want.map((w, i) => (w === null ? by : factorTo(size[i], w)));
    return k[0] === 1 && k[1] === 1 ? null : k;
  });
  function setSize(want, by) {
    const list = lies(), rows = sizeRows(list, want, by);
    if (!rows.length) { panel(); return false; }
    const said = by ? (by > 1 ? 'larger' : 'smaller') : want.filter(w => w !== null).map(shownSize).filter((v, i, a) => a.indexOf(v) === i).join(' x ') + '%';
    return !!queueRows(rows, OP_STEPS.scale, `Texture size: ${said} on ${facesSaid(list.length)}. Rebuild to apply and recalculate lighting.`) || (panel(), false);
  }
  function setPan(axis, want) {
    const list = lies(), rows = rowsAs('pan', list, ({ pan }) => {
      const d = [0, 0]; d[axis] = panBy(pan[axis], want);
      return d[axis] ? d : null;
    });
    if (!rows.length) { panel(); return false; }
    return !!queueRows(rows, OP_STEPS.pan, `Texture position: ${axis ? 'V' : 'U'} ${want} on ${facesSaid(list.length)}. Rebuild to apply and recalculate lighting.`) || (panel(), false);
  }
  // Size's slider: the faces follow it as it moves, one undo step for the whole drag
  function slideSize(value) {
    const edits = getEdits();
    if (!sizing) {
      const list = lies();
      if (lockedIn(list.map(({ f }) => target(f)))) { status('Unlock the target structure before editing its surfaces.', 'warn'); return null; }
      sizing = { list, before: edits.surfaces || [], pushed: false };
    }
    const size = sizeOfSlider(value), next = foldRows(sizing.before, sizeRows(sizing.list, [size, size])), why = refusal(next, sizing.before);
    if (why) { status(why, 'warn'); return size; }
    if (!sizing.pushed) { pushUndo(OP_STEPS.scale); sizing.pushed = true; }
    edits.surfaces = next;
    setDirty();
    onChange('scale');
    sizing.size = size;
    return size;
  }
  function endSlide() {
    const s = sizing;
    sizing = null;
    if (s?.pushed) log(`Texture size: ${shownSize(s.size)}% on ${facesSaid(s.list.length)}. Rebuild to apply and recalculate lighting.`);
    panel();
  }
  function selectIds(ids, keep = false) {
    if (!keep) { apart = false; replacing = null; }
    tried = null;
    deselect(); chosen = new Set(ids); highlight(); panel();
    document.querySelector('#right').scrollTop = 0;
  }
  // what to do with no face selected (what: 'faces', 'a face'): in Face selection a click; outside it Alt+click or Face
  // selection's key (Settings > Keyboard shortcuts may have moved it), which in Face selection would turn it off
  const noFaces = (what) => mode ? `Select ${what} first: click one (Shift+click adds).`
    : `Select ${what} first: Alt+click one, or ${keyOf('faces') || 'Q'} and click.`;
  // the texture in place `slot` of the strip (0 the first) on the selected faces: one undo step, as Apply
  function applyRecent(slot) {
    const ref = recent.list()[slot];
    if (!chosen.size) { status(noFaces('faces'), 'warn'); return false; }
    if (!ref) { status(`No recent texture ${slot + 1} yet: apply a texture from the list, the picker or a drag first.`, 'warn'); return false; }
    const n = chosen.size, done = queue('texture', [ref], undefined, true);
    if (done) status(`${ref.split('.').pop()} on ${n} face${n === 1 ? '' : 's'}: Rebuild to see it in the game.`, 'ok');
    return done;
  }
  // Grow, as ProBuilder's Grow Selection (face-grow.js): the faces next to the selected ones join them, in their plane
  // or at any angle; the faces as the 3D view shows them now
  function grow(anyAngle) {
    if (!chosen.size) { status(noFaces('a face'), 'warn'); return; }
    const shapes = faceShapes(meshes.filter(shown).map(m => {
      m.updateWorldMatrix(true, false);
      return { pos: m.geometry.getAttribute('position').array, faces: m.userData.faces || [], matrix: m.matrixWorld.elements };
    }));
    const more = growFaces(shapes, chosen, { maxAngle: anyAngle ? 180 : GROW_ANGLE });
    if (!more.length) {
      status(anyAngle ? 'No face shown shares an edge with the selection.'
        : `No face next to the selection lies in its plane (within ${GROW_ANGLE}°): Grow (any angle) takes every neighbour.`, 'warn');
      return;
    }
    selectIds([...chosen, ...more], true);
    status(`${more.length} face${more.length === 1 ? '' : 's'} added: ${chosen.size} selected.`, 'ok');
  }
  // the strip of recent textures: each with its picture (or its name) and its key
  function recentStrip() {
    const list = recent.list();
    if (!list.length) return `<div class="hint">The textures you apply show here, to use again (${escapeHtml(keyOf(RECENT_ACTIONS[0]))}, ${escapeHtml(keyOf(RECENT_ACTIONS[1]))}…).</div>`;
    return `<div class="surface-recent">${list.map((ref, i) => {
      const key = keyOf(RECENT_ACTIONS[i]), url = picture(ref);
      return `<button data-sf-recent="${i}" title="${escapeHtml(ref)}${key ? ` (${escapeHtml(key)} in Face selection)` : ''}" aria-label="Recent texture ${i + 1}: ${escapeHtml(ref)}">`
        + (url ? `<img src="${escapeHtml(url)}" alt="">` : `<span class="surface-recent-name">${escapeHtml(ref.split('.').pop())}</span>`)
        + (key ? `<span class="surface-recent-key">${escapeHtml(key.split('+').pop())}</span>` : '') + '</button>';
    }).join('')}</div>`;
  }
  const bindRecent = (el) => { for (const b of el.querySelectorAll('[data-sf-recent]')) b.onclick = () => applyRecent(+b.dataset.sfRecent); };
  // the panel's last line: what is waiting on the selected faces
  function note() {
    const pending = new Set(selected().flatMap(f => rowsFor(f, queued()))).size, later = onlyAfterRebuild([...chosen]);
    if (selected().some(f => arriving(effective(f, 'texture')))) return 'Reading the texture from the game: a few seconds the first time.';
    return `${pending ? `${pending} change${pending === 1 ? '' : 's'} here. ` : ''}The view shows changes at once; <b>Rebuild</b> puts them in the game.${later ? ` ${later} of these faces show${later === 1 ? 's' : ''} it only after a Rebuild.` : ''}`;
  }
  // a texture's picture came from the game after the panel was drawn: the last line and the recent textures again,
  // the fields left alone (one may be being typed)
  function pictureCame() {
    if (!chosen.size || !canShowPanel()) return;
    const el = document.querySelector('#details'), line = document.getElementById('sf-note'), strip = el.querySelector?.('.surface-recent');
    if (line) line.innerHTML = note();
    if (strip) { strip.outerHTML = recentStrip(); bindRecent(el); }
  }
  function panel() {
    if (!canShowPanel()) return;
    const el = document.querySelector('#details'), list = selected();
    if (!list.length) return;
    const texValues = new Set(list.map(f => effective(f, 'texture'))), shadowValues = new Set(list.map(f => effective(f, 'shadows')));
    const texture = texValues.size === 1 ? [...texValues][0] : '', shadow = shadowValues.size === 1 ? [...shadowValues][0] : '';
    const options = [...new Set([...textures(), ...list.map(f => f.tex), ...texValues])].filter(t => t && t !== 'none').sort();
    const brushes = [...new Set(list.map(f => f.brush))], slipKey = keyOf('faceslip');
    const source = list.length === 1 ? `${list[0].brush} · face ${list[0].poly}` : brushes.length === 1 ? brushes[0] : `${brushes.length} brushes`;
    // a Look flag's checkbox: ticked when every selected face has it, mixed when some do
    const flagBox = ([bit, label, title]) => { const n = list.filter(f => flagsOf(f) & bit).length;
      return `<label title="${escapeHtml(title)}"><input type="checkbox" data-sf-flag="${bit}" ${n === list.length ? 'checked' : ''} ${n && n < list.length ? 'data-mixed="1"' : ''}> ${label}</label>`; };
    // Size and Position as they are now: a number when every face has it, else empty (mixed)
    const lie = lies(), size = [0, 1].map(i => common(lie.map(l => l.size[i]))), pan = [0, 1].map(i => common(lie.map(l => l.pan[i]), 0.5));
    const uneven = lie.some(l => Math.abs(l.size[0] / l.size[1] - 1) > 0.005), split = uneven || apart;
    const sizeField = (id, label, v) => `<input id="${id}" type="number" min="${SIZE.min * 100}" max="${SIZE.max * 100}" step="5" value="${v === null ? '' : shownSize(v)}" placeholder="mixed" aria-label="${label}" title="${label}, in %: 100 = one texture pixel a unit, 200 = twice as large, 50 = half. Enter to apply">`;
    const panField = (i) => `<input id="sf-pan-${'uv'[i]}" type="number" step="1" min="-32767" max="32767" value="${pan[i] === null ? '' : Math.round(pan[i])}" placeholder="mixed" aria-label="Position ${'UV'[i]}" title="${i ? 'Up and down' : 'Across'}, in texture pixels. Enter to apply">`;
    const name = texture.split('.').pop(), from = texture.split('.').slice(0, -1).join(' \u00b7 '), slipTip = 'The Slip tool: drag a wall in the 3D view and its texture slides, the wheel sizes it. Esc leaves the tool';
    const link = `<button id="sf-apart" class="surface-link" aria-pressed="${!split}" title="${split ? 'Width and height apart. Click to keep them the same' : 'Width and height the same. Click to set them apart'}" aria-label="Width and height the same"><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true"><path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.500-2.500a3.500 3.500 0 0 0-5-5L10 5M11.500 8.500a3.500 3.500 0 0 0-5 0L4 11a3.500 3.500 0 0 0 5 5l1-1"/></svg></button>`;
    const active = document.activeElement?.id || '';
    el.innerHTML = `<div class="box surface-panel"><b>Texture · ${list.length} face${list.length === 1 ? '' : 's'}</b>
      <div class="hint surface-source" title="${escapeHtml(list.map(f => f.brush + ' · face ' + f.poly).join(', '))}">${escapeHtml(source)} · Shift+click adds faces</div>
      <div class="surface-tex"><input id="sf-texture" list="sf-texlist" data-tp-full="1" aria-label="Texture" placeholder="${texture ? 'Choose a texture' : 'Mixed: choose one'}" value="${escapeHtml(name)}" title="${escapeHtml(texture || 'Several textures')}. Type a name, or click the picture to choose with pictures: it goes on at once"><datalist id="sf-texlist">${options.map(t => `<option value="${escapeHtml(t)}">`).join('')}</datalist><span class="hint surface-from">${escapeHtml(texture ? from || 'This map' : 'Several textures')}</span></div>
      <div class="surface-line"><label for="${split ? 'sf-size-u' : 'sf-size'}">${split ? 'Width' : 'Size'}</label>${split ? sizeField('sf-size-u', 'Width', size[0]) : sizeField('sf-size', 'Size', size[0])}<span>%</span>${link}</div>
      ${split ? `<div class="surface-line"><label for="sf-size-v">Height</label>${sizeField('sf-size-v', 'Height', size[1])}<span>%</span><i></i></div>`
        : `<div class="surface-line surface-slide"><button id="sf-smaller" title="Smaller" aria-label="Smaller">\u2212</button><input id="sf-size-slider" type="range" min="${SIZE.slider[0]}" max="${SIZE.slider[1]}" step="0.02" value="${size[0] === null ? 0 : sliderOfSize(size[0])}" aria-label="Size"${size[0] === null ? ' disabled title="The faces have different sizes: type one, or use - and +"' : ''}><button id="sf-larger" title="Larger" aria-label="Larger">+</button></div>`}
      <div class="surface-line"><label for="sf-pan-u">Position</label><span>U</span>${panField(0)}<span>V</span>${panField(1)}</div>
      <button id="sf-slip" class="surface-wide" title="${slipTip}">Drag it in the view${slipKey ? ` (${escapeHtml(slipKey)})` : ''}</button>
      <div class="surface-few"><button data-sf-op="rotate" title="Turn the texture a quarter turn">Rotate</button><button data-sf-op="flip-u" title="Mirror it left to right">Flip H</button><button data-sf-op="flip-v" title="Mirror it top to bottom">Flip V</button><button data-sf-op="tile" title="The whole texture once on each face (a picture, a sign, a screen)">Fit</button></div>
      <label class="surface-label">Recent textures</label>${recentStrip()}
      <details class="surface-section" data-sf-open="select"${open.select ? ' open' : ''}><summary>Select more faces</summary>
        <div class="surface-two"><button id="sf-brush" title="Every face of the same brush">Whole brush</button><button id="sf-same" ${texture ? '' : 'disabled '}title="Every face of the map with this texture">Same texture</button>
        <button id="sf-grow" title="Adds the faces that share an edge with these and lie in their plane (${escapeHtml(keyOf('facegrow'))} in Face selection)">Grow</button><button id="sf-grow-all" title="Adds every face that shares an edge with these (${escapeHtml(keyOf('facegrowall'))} in Face selection)">Grow round corners</button></div></details>
      <details class="surface-section" data-sf-open="more"${open.more ? ' open' : ''}><summary>Align, shadows, look</summary>
        <label class="surface-label" for="sf-align">Align</label><div class="row"><select id="sf-align"><option value="floor">Floor</option><option value="wall">Wall</option><option value="tile">One Tile</option><option value="tile-u">One Tile U (keep proportions)</option><option value="tile-v">One Tile V (keep proportions)</option><option value="cylinder">Around a cylinder (all sides)</option></select><button id="sf-set-align">Align</button></div>
        <div id="sf-cylinder-hint" class="hint" hidden>Wraps all side faces of each brush. Requires a closed vertical outline and the same texture on every side.</div>
        <label class="surface-label" for="sf-shadows">Shadows</label><select id="sf-shadows">${shadow ? '' : '<option value="">Mixed</option>'}${shadowOptions(shadow)}</select>
        <div class="hint">Ultra Low: coarsest shadows, smallest lightmaps. High: finest, largest.</div>
        <label class="surface-label">Look</label>
        <div class="surface-flags">${FLAGS.map(flagBox).join('')}</div>
        ${texture ? `<label class="surface-label">Whole map</label><button id="sf-replace" class="surface-wide" title="Choose a texture: it goes on every face of the map that has ${escapeHtml(texture)}">Replace everywhere\u2026</button><input id="sf-replace-with" class="surface-ghost" data-tp-full="1" tabindex="-1" aria-hidden="true">` : ''}</details>
      <div class="hint surface-foot"><span id="sf-note">${note()}</span> <button id="sf-clear" class="surface-text">Done</button></div></div>`;
    const $ = id => document.getElementById(id);
    // the texture field: typed (this map's names in its list) or picked with pictures, any texture of the game
    attachPicker($('sf-texture'));
    // a texture typed (its short name, or Package.Group.Name) or picked goes on at once
    const targets = list.map(target), mine = (t) => options.find(o => (t.includes('.') ? o : o.split('.').pop()).toLowerCase() === t.toLowerCase());
    $('sf-texture').onchange = () => {
      const input = $('sf-texture'), t = input.value.trim();
      // a name no texture has stays out of the map: the Rebuild would stop on it (1 Jan 2027)
      const put = (ref) => {
        if (ref && ref !== texture) tryTexture(ref, targets);
        else if (!ref && $('sf-texture') === input) { status(`No texture is called ${t}: click the picture to choose one.`, 'warn'); panel(); }
      };
      const ref = t && (mine(t) || refOf(t));
      if (ref?.then) ref.then(put); else if (t) put(ref);
    };
    // the same texture in the whole map: picked, or replaced (each texture tried in the place of the last)
    const sameIds = () => faces.map((f, i) => effective(f, 'texture') === texture ? i : -1).filter(i => i >= 0);
    if (texture) $('sf-same').onclick = () => { const ids = sameIds(); selectIds(ids); status(`${ids.length} face${ids.length === 1 ? '' : 's'} with ${texture}.`); };
    if (texture) $('sf-replace').onclick = () => { replacing = { ids: sameIds(), was: texture }; tried = null; $('sf-replace-with').value = texture; openPicker($('sf-replace-with')); };
    if (texture) $('sf-replace-with').onchange = () => {
      const t = $('sf-replace-with').value.trim(), all = replacing;
      if (!t || !all || !tryTexture(t, all.ids.map(i => target(faces[i])))) return;
      status(`${all.was} replaced by ${t} on ${facesSaid(all.ids.length)}: Rebuild to see it in the game.`, 'ok');
    };
    // Size and Position: typed, applied with Enter, on leaving the field or with its arrows; Esc puts the number back
    const field = (id, apply) => {
      const input = $(id), was = input.value;
      let done = false;
      const commit = () => {
        const v = parseFloat(String(input.value).replace(',', '.'));
        if (done || input.value === was) return;
        done = true;                                         // the panel is drawn again: this field is gone
        if (Number.isFinite(v)) apply(v); else panel();
      };
      input.onchange = commit;
      input.onfocus = () => input.select?.();
      input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { e.stopPropagation(); input.value = was; input.blur(); } };
    };
    const percent = (v) => Math.min(SIZE.max, Math.max(SIZE.min, v / 100));
    if (split) {
      field('sf-size-u', v => setSize([percent(v), null]));
      field('sf-size-v', v => setSize([null, percent(v)]));
    } else {
      field('sf-size', v => setSize([percent(v), percent(v)]));
      for (const [id, way] of [['sf-smaller', -1], ['sf-larger', 1]]) $(id).onclick = () => {
        if (size[0] === null) setSize([null, null], way > 0 ? 1.25 : 0.8);
        else { const s = nextSize(size[0], way); setSize([s, s]); }
      };
      $('sf-size-slider').oninput = () => { const v = slideSize(+$('sf-size-slider').value); if (v !== null) $('sf-size').value = shownSize(v); };
      $('sf-size-slider').onchange = endSlide;
    }
    $('sf-apart').onclick = () => {
      apart = !split;
      // together again: each face's height as its width
      const rows = split ? rowsAs('scale', lie, ({ size: [w, h] }) => { const k = factorTo(h, w); return k === 1 ? null : [1, k]; }) : [];
      if (!rows.length || !queueRows(rows, OP_STEPS.scale, `Texture size: height as width on ${facesSaid(lie.length)}. Rebuild to apply and recalculate lighting.`)) panel();
    };
    for (const i of [0, 1]) field('sf-pan-' + 'uv'[i], v => setPan(i, Math.round(v)));
    for (const d of el.querySelectorAll('[data-sf-open]')) d.ontoggle = () => { open[d.dataset.sfOpen] = d.open; };
    $('sf-set-align').onclick = () => { const op = $('sf-align').value; queue(op, [], op === 'cylinder' ? [...new Set(list.map(f => f.brush))].map(brush => ({ brush, poly: '*' })) : list.map(target)); };
    $('sf-align').onchange = () => { $('sf-cylinder-hint').hidden = $('sf-align').value !== 'cylinder'; };
    for (const b of el.querySelectorAll('[data-sf-op]')) b.onclick = () => queue(b.dataset.sfOp);
    $('sf-shadows').onchange = () => { if ($('sf-shadows').value) queue('shadows', [$('sf-shadows').value]); };
    for (const c of el.querySelectorAll('[data-sf-flag]')) {
      if (c.dataset.mixed) c.indeterminate = true;
      c.onchange = () => { const bit = +c.dataset.sfFlag; queue('flags', c.checked ? [bit, 0] : [0, bit]); };
    }
    $('sf-brush').onclick = () => { const brushes = new Set(list.map(f => f.brush)); selectIds(faces.map((f, i) => brushes.has(f.brush) ? i : -1).filter(i => i >= 0)); };
    bindRecent(el);
    $('sf-grow').onclick = () => grow(false);
    $('sf-grow-all').onclick = () => grow(true);
    $('sf-slip').onclick = () => slip();
    $('sf-clear').onclick = () => deselect();
    if (active.startsWith('sf-')) $(active)?.focus?.({ preventScroll: true });     // drawn again after a change: the same field
  }
  return {
    get mode() { return mode; }, get hasSelection() { return chosen.size > 0; }, get geometry() { return meshes.slice(); }, clear, panel, pictureCame,
    applyRecent, grow, queueRows,
    noFaces,                                  // what to do with no face selected (the Texture Slip says it too)
    queue,                                    // an operation of the panel on targets (the selected faces), one undo step
    // the faces selected: [{ id: its place in the faces loaded, face, tex: its texture now (a queued one, else as built) }]
    selectedFaces: () => [...chosen].filter(i => faces[i]).map(id => ({ id, face: faces[id], tex: effective(faces[id], 'texture') })),
    textureOf: (face) => effective(face, 'texture'),          // a face's texture now (a queued one, else as built)
    faceAt(hit) {
      if (!hit || !meshes.includes(hit.object)) return null; // Unbuilt copies share their source's face IDs.
      const id = hit?.object.userData.faces?.[hit.faceIndex];
      return id !== undefined && id >= 0 && faces[id] ? faces[id] : null;
    },
    applyTextureAtHit(hit, texture) {
      const face = this.faceAt(hit);
      if (!face) { status('Drop on a built wall, floor or ceiling. Rebuild new blocks first.', 'warn'); return false; }
      return queue('texture', [texture], [target(face)]);
    },
    load(data, geometry) { clear(); tried = replacing = sizing = null; clicked = []; faces = data; meshes = geometry; },
    toggle() {
      mode = !mode; deselect(); onMode(mode);
      status(mode ? 'Textures: click a wall, floor or ceiling to edit its texture, Shift+click to add. Q, or Esc with no face selected, goes back to objects.'
        : 'Object selection. Alt+click selects a face.');
    },
    // Face selection left (Esc with no face selected): -> whether it was on
    exit() { if (!mode) return false; this.toggle(); return true; },
    pick(hit, add) {
      const id = hit?.object.userData.faces?.[hit.faceIndex];
      if (id === undefined || id < 0 || !faces[id]) { status('Select a built wall, floor or ceiling. Rebuild newly added geometry first.', 'warn'); return; }
      const ids = add ? new Set(chosen) : new Set();
      if (add && ids.has(id)) ids.delete(id); else ids.add(id);
      if (!ids.size) { deselect(); return; }
      selectIds(ids);
    },
    // the faces under a click that picked an object (nearest first): its Inspector offers the one clicked
    remember(hits) { clicked = hits.map(h => (meshes.includes(h.object) ? h.object.userData.faces?.[h.faceIndex] ?? -1 : -1)).filter(i => i >= 0); },
    structurePanel(name) {
      const ids = faces.map((f, i) => f.structure === name ? i : -1).filter(i => i >= 0);
      if (!ids.length) return;
      const box = document.createElement('div'), here = clicked.find(i => faces[i]?.structure === name); box.className = 'box surface-panel';
      box.innerHTML = `<b>Textures</b><div class="surface-two">${here === undefined ? '' : '<button id="sf-here" title="The wall, floor or ceiling you clicked: its texture, size and position (Alt+click does it at once)">Edit the one clicked</button>'}<button id="sf-structure" title="Their texture, size and position together">Edit all ${ids.length} faces</button></div><label class="surface-label" for="sf-structure-shadow">Shadows for the whole structure</label><select id="sf-structure-shadow"><option value="">Choose detail…</option>${shadowOptions()}</select><div class="hint">Applies to every face of its brushes. Rebuild recalculates the lighting.</div>`;
      document.querySelector('#details').appendChild(box);
      box.querySelector('#sf-structure').onclick = () => selectIds(ids);
      if (here !== undefined) box.querySelector('#sf-here').onclick = () => selectIds([here]);
      box.querySelector('select').onchange = e => {
        if (!e.target.value) return;
        queue('shadows', [e.target.value], [...new Set(ids.map(i => faces[i].brush))].map(brush => ({ brush, poly: '*' })));
        e.target.value = '';
      };
    },
  };
}
