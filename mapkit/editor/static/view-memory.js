// The 3D view and the graphics card: what leaves the scene gives its memory back, the drawing leaves time to the page on
// any screen, and a view the driver or the browser takes away is said and brought back (1 Jan 2027: a player's report).

// The buffers of everything under `root`. Safe for geometry other objects share: three.js sends it again when it is drawn.
export function freeGeometry(root) {
  const done = new Set();
  root?.traverse((o) => { if (o.geometry && !done.has(o.geometry)) { done.add(o.geometry); o.geometry.dispose(); } });
  return done.size;
}

// Materials and textures of the map that goes: freed when asked, and once more when nothing draws them. Until the new map
// is there the old one is still on the screen, and drawing it sent them to the card again, where they stayed for good.
export function createRetired() {
  let old = [];
  return {
    add(items) { for (const x of items) if (x) { x.dispose(); old.push(x); } },
    free() { const n = old.length; for (const x of old) x.dispose(); old = []; return n; },
    get size() { return old.length; },
  };
}

// The least time between two drawings, in ms, when one takes `cost`: up to 180 a second when it is cheap; when it is not,
// as much time for the page as for the view, yet never fewer than the 75 a second of a common screen.
export const drawGap = (cost) => Math.min(12, Math.max(5.5, 2 * (cost || 0)));
// `least`: what moves by itself asks for less. (A screen's frames come a little early or late.)
export const drawDue = (since, cost, least = 0) => since >= Math.max(drawGap(cost), least) - 0.6;

export function graphicsName(gl) {
  try { return String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)); } catch { return 'unknown'; }
}

// The view taken away (the driver restarted, or too many 3D views open): the browser gives it back by itself, or after
// `patience` ms `gone` is called
export function watchView(canvas, { lost = () => {}, back = () => {}, gone = () => {}, patience = 4000, timer = setTimeout, stop = clearTimeout }) {
  let waiting = 0;
  const onLost = (e) => { e.preventDefault(); lost(); stop(waiting); waiting = timer(gone, patience); };
  const onBack = () => { stop(waiting); waiting = 0; back(); };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onBack);
  return () => { stop(waiting); canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onBack); };
}
