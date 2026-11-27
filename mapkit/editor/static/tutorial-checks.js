// Checks use saved editor data, not whether a dialog was merely opened.
import { usablePlayerStarts } from './player-start.js';

export function playerStartInRoom(actors, edits, room) {
  if (!room?.origin || !room?.cells) return false;
  return usablePlayerStarts(actors, edits).some(a => {
    const p = edits.moved?.[a.name]?.loc || a.loc;
    // Accept the reception floor, not just the small suggested placement marker.
    // Keep the spawn clear of the outer walls, the floor and Hale's raised booth.
    return Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
      && p[2] >= 32 && p[2] <= 100
      && room.cells.some(([x0, y0, x1, y1]) => p[0] >= room.origin[0] + x0 + 18
        && p[0] <= room.origin[0] + x1 - 18 && p[1] >= room.origin[1] + y0 + 18
        && p[1] <= room.origin[1] + y1 - 18);
  });
}

export function crateOnStockpile(edits, bounds, top = 2) {
  const [x0, y0, x1, y1] = bounds;
  return (edits.added || []).some(a => {
    if (!/^Crate/.test(a.cls?.split('.').pop() || '') || edits.deleted?.[a.name]) return false;
    const moved = edits.moved?.[a.name], loc = moved?.loc || a.loc;
    const scale = Math.abs(moved?.scale ?? a.scale ?? 1);
    const radius = a.radius * scale, halfHeight = a.height * scale;
    if (!loc?.every(Number.isFinite) || !Number.isFinite(radius) || !Number.isFinite(halfHeight)) return false;
    // Placement adds half a unit above the surface. Floor beside/below it is not the stockpile.
    return loc[0] - radius >= x0 && loc[0] + radius <= x1
      && loc[1] - radius >= y0 && loc[1] + radius <= y1
      && Math.abs(loc[2] - halfHeight - top - .5) <= 1;
  });
}

export function textureDone(edits, name) {
  return !edits.deleted?.[name] && (edits.retexture || []).some(r =>
    r.kind === 'actor' && r.name === name && !!edits.textures?.[r.tex]?.pcx);
}

export function roomCameras(edits, room) {
  if (!room?.origin || !room?.cells) return [];
  const inside = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
    && p[2] >= 16 && p[2] < room.size[2] - 8
    && room.cells.some(([x0, y0, x1, y1]) => p[0] > room.origin[0] + x0 + 8
      && p[0] < room.origin[0] + x1 - 8 && p[1] > room.origin[1] + y0 + 8 && p[1] < room.origin[1] + y1 - 8);
  return (edits.added || []).filter(a => a.cls.split('.').pop() === 'UCCutscene' && !edits.deleted?.[a.name])
    .map(a => ({ name: a.name, cut: edits.cutscenes?.[a.name] }))
    .filter(a => a.cut?.keys?.length && a.cut.keys.every(k => Number.isFinite(k.t) && k.t >= 0 && inside(k.p)));
}

export function movingShot(cut) {
  const keys = cut.keys || [];
  return keys.some((a, i) => keys.slice(i + 1).some(b => b.t > a.t + .1 && (a.s || 0) === (b.s || 0)
    && (a.p.some((v, k) => Math.abs(v - b.p[k]) > 1)
      || (a.r || []).some((v, k) => Math.abs(v - (b.r?.[k] || 0)) > 50)
      || Math.abs((a.fov || 75) - (b.fov || 75)) > 1)));
}

export function previewedShot(edits, room, previews) {
  return roomCameras(edits, room).some(({ name, cut }) => movingShot(cut)
    && previews[name] === JSON.stringify(cut.keys));
}

export function screeningLinked(edits, room, button) {
  if (edits.deleted?.[button]) return false;
  const cameras = new Set(roomCameras(edits, room).filter(a => movingShot(a.cut)).map(a => a.name));
  return (edits.links || []).some(l => l.src === button && l.when === 'used'
    && (l.do || []).some(a => a.verb === 'cutplay' && cameras.has(a.target)));
}

// ---- the advanced wing's operations room and armoury (27 Nov 2026): a mission in phases, a ready-made pattern
// A Phases block's phases as the editor names them (app.js phaseList / blockFlagName): "Briefing, Retrieval" -> ids
export function phaseIds(value) {
  const seen = new Set();
  return String(value ?? '').replace(/^"|"$/g, '').split(',').map((t) => t.trim()).filter(Boolean)
    .map((t) => { let s = [...t].map((ch) => (/^[A-Za-z0-9_]$/.test(ch) ? ch : '_')).join(''); if (/^[0-9]/.test(s)) s = 'X_' + s; return s.slice(0, 60); })
    .filter((id) => id && !seen.has(id.toLowerCase()) && seen.add(id.toLowerCase()));
}
const inRoom = (p, room) => !!room?.cells && Array.isArray(p) && room.cells.some(([x0, y0, x1, y1]) =>
  p[0] > room.origin[0] + x0 && p[0] < room.origin[0] + x1 && p[1] > room.origin[1] + y0 && p[1] < room.origin[1] + y1);
// the Phases blocks the recruit placed in a room: [{name, phases: [ids]}] (their Inspector edit over their own props)
export function phaseBlocksIn(edits, room) {
  return (edits.added || []).filter((a) => String(a.cls || '').split('.').pop() === 'UCBPhases' && !edits.deleted?.[a.name]
    && inRoom(edits.moved?.[a.name]?.loc || a.loc, room))
    .map((a) => ({ name: a.name, phases: phaseIds(edits.props?.[a.name]?.Phases ?? a.props?.Phases) }));
}
// at least n phases the recruit wrote: a new Phases block already says "Start, Middle, End" (its class's default)
export const ownPhases = (phases, n) => phases.length >= n && phases.join(',').toLowerCase() !== 'start,middle,end';
const steps = (l) => [...(l.do || []), ...(l.else || [])].filter((x) => x && !['if', 'else', 'end'].includes(x.verb));
// a rule of src that sends one of the blocks on (its next phase, or a phase by name)
export function phaseMoved(edits, blocks, src) {
  const names = new Set(blocks.map((b) => b.name));
  return (edits.links || []).some((l) => l.src === src && steps(l).some((x) => x.verb === 'input' && names.has(x.target)
    && /^(next|goto_.+)$/i.test(String(x.a || ''))));
}
// a rule on the k-th phase's start (k from 1) of one of the blocks, with a step of its own
export function phaseEntered(edits, blocks, k) {
  return blocks.some((b) => b.phases.length >= k && (edits.links || []).some((l) => l.src === b.name && l.when === 'output'
    && String(l.port || '').toLowerCase() === ('enter_' + b.phases[k - 1]).toLowerCase()
    // a message counts once it has its words: done on an empty one, the lesson moved on while the recruit typed
    && steps(l).some((x) => x.verb !== 'message' || String(x.a || '').trim())));
}
// a pattern of the project placed with these objects in its places ({keycard: 'TutorialKeycard', ...})
export function patternPlaced(edits, slug, slots) {
  return (edits.logic?.instances || []).some((i) => i && i.pattern === slug
    && Object.entries(slots).every(([k, v]) => i.slots?.[k] === v));
}
