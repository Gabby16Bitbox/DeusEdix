// The pointer of the 3D view says what a click there does now, as Premiere's and Photoshop's tools do: the slip tool
// over a face it can roll, a dropper while a texture is picked, a pencil while drawing, a ruler while measuring...
// (31 Dec 2026: the Texture Slip went on with the plain arrow, nothing said the pointer had become a tool). The Texture
// Editor draws its own tools' pointers with svgCursor too.

// a symbol as a CSS cursor: white over black, seen on any texture; hx, hy: its point, where the tool acts; top: drawn
// over it as it is (a filled arrow); dim: how much of it shows (a tool that can do nothing here)
export function svgCursor(body, hx, hy, fallback, { top = '', dim = 1 } = {}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"${dim < 1 ? ` opacity="${dim}"` : ''}>`
    + `<g stroke="#000" stroke-width="3.5" stroke-opacity=".8">${body}</g><g stroke="#fff" stroke-width="1.5">${body}</g>${top}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hx} ${hy}, ${fallback}`;
}
const ARROW = '<path d="M3 2v14.5l4-3.6 2.6 5.9 2.7-1.2-2.6-5.7h5.300z" fill="#fff" stroke="#000" stroke-width="1.3"/>';
const POINT = '<path d="M5 1v8M1 5h8"/>';                  // a small cross at the point, the tool's sign beside it
const SLIP = '<path d="M3.5 5v14M20.5 5v14M6.5 12h11M9.5 9l-3 3 3 3M14.5 9l3 3-3 3"/>';
export const VIEW_CURSORS = {
  slip: svgCursor(SLIP, 12, 12, 'ew-resize'),
  slipoff: svgCursor(SLIP + '<path d="M6 20 18 4"/>', 12, 12, 'not-allowed', { dim: 0.6 }),
  picker: svgCursor('<path transform="translate(2 2)" d="m5 12 7-7 3 3-7 7H6l-3 2 1-3zM11 4l5 5M13 5l2-2a1.5 1.5 0 0 1 2 2l-2 2"/>', 5, 19, 'crosshair'),
  target: svgCursor('<circle cx="12" cy="12" r="6"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>', 12, 12, 'crosshair'),
  pencil: svgCursor('<path d="m3 21 1.2-4.800L15.5 5l3.5 3.500L7.8 19.800zM13.2 7.300l3.5 3.5"/>', 3, 21, 'crosshair'),
  ruler: svgCursor(POINT + '<path d="M9 18.5 18.5 9l4 4L13 22.500zM12.5 15l1.8 1.800M15.5 12l1.8 1.8"/>', 5, 5, 'crosshair'),
  place: svgCursor(POINT + '<path d="M16.5 12v9M12 16.500h9"/>', 5, 5, 'copy'),
  fill: svgCursor(POINT + '<path d="M12 12h9v9h-9zM12 16.500h9M16.5 12v9"/>', 5, 5, 'crosshair'),
  face: svgCursor('<path d="M14.5 14.500h7v7h-7zM14.5 18h7M18 14.500v7"/>', 3, 2, 'default', { top: ARROW }),
  vertex: svgCursor('<path d="m18 14.5 3.5 3.5-3.5 3.5-3.5-3.500z"/>', 3, 2, 'default', { top: ARROW }),
};

// the pointer's name for what the view is doing ('' the arrow). mode: shortcut-help.js modeOf's; the rest: what app.js
// has going on beside it: texture (a texture being picked), link (an object or a place being picked), fill (Fill an
// opening), over (a slip, or the Slip tool: over a face it can roll; null: not known yet)
const OF_MODE = { aim: 'target', draw: 'pencil', stairs: 'pencil', roof: 'pencil', route: 'pencil', measure: 'ruler',
  place: 'place', block: 'place', faces: 'face', vertices: 'vertex' };
export function cursorFor({ mode = '', texture = false, link = false, fill = false, over = null } = {}) {
  if (!mode || mode === 'fly') return '';
  if (mode === 'slip' || mode === 'sliptool') return over === false ? 'slipoff' : 'slip';
  if (texture) return 'picker';
  if (link) return 'target';
  if (fill) return 'fill';
  return OF_MODE[mode] || '';
}

// Keeps the canvas's pointer as state() says, looked at once a frame after the mouse or a key did something (nothing
// else changes what a click does). A pointer that is not one of these ('grab' over a drag handle, the pose tool's) is
// the one of who set it, and stays.
const OURS = new Set(['', 'crosshair', ...Object.values(VIEW_CURSORS)]);
export function createViewCursor({ win, canvas, state, frame = (fn) => win.requestAnimationFrame(fn) }) {
  let asked = false;
  // the browser writes a url() its own way: what was set here is known by what the canvas read back
  const wrote = new Map();
  const ours = (value) => OURS.has(value) || [...wrote.values()].includes(value);
  function refresh() {
    asked = false;
    if (!ours(canvas.style.cursor)) return;
    const name = cursorFor(state()), want = name ? VIEW_CURSORS[name] : '';
    if (canvas.style.cursor === (wrote.get(name) ?? want)) return;
    canvas.style.cursor = want;
    wrote.set(name, canvas.style.cursor);
  }
  const ask = () => { if (!asked) { asked = true; frame(refresh); } };
  for (const type of ['pointermove', 'pointerdown', 'pointerup', 'keydown', 'keyup']) win.addEventListener(type, ask, true);
  return { refresh, ask };
}
