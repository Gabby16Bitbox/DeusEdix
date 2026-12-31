// The Slip tool of the 3D view's toolbar, as Premiere's (Y): while it is on, a wall, a floor or a ceiling is dragged and
// its texture goes with the pointer; the wheel while dragging sizes it, Shift is finer, Ctrl snaps (texture-slip-ui.js
// does each slip; one undo step each). A face not selected yet is selected by the press, with Shift it joins the others;
// a press on one of the selected faces slips them all. It stays on for the next face until Esc, Y again, another tool
// (W, E, R, Q or a click on it), or a map closed or opened. Y with the pointer over a selected face is quicker still: the
// slip starts there at once, no button held (31 Dec 2026: Y was only to be guessed, the pointer said nothing).
const typing = (t) => !!t && (['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName) || t.isContentEditable);
export const SLIP_TOOL_HELP = 'Slip: drag a wall, floor or ceiling to slide its texture, turn the wheel meanwhile to size it';

// api: { win, canvas, slip: texture-slip-ui.js's, pointed(e): the built face under the pointer ({ id } or { why }),
//   selected(id), pick(e, add): the face under the pointer selected (add: with the others), why(): '' or why no slip can
//   start now (a map, a Rebuild, Play...), busy(): another tool has the view's clicks, flying(), status(text, kind),
//   onChange(on), frame(fn) }
export function createSlipTool(api) {
  const { win, canvas, slip } = api;
  const frame = api.frame || ((fn) => win.requestAnimationFrame(fn));
  let on = false, over = null, asked = false, last = null;

  function start() {
    if (on) return true;
    const why = api.why();
    if (why) { api.status(why, 'warn'); return false; }
    on = true; over = null;
    listen(true);
    api.status(`${SLIP_TOOL_HELP} (Shift finer, Ctrl snaps). Esc ends it.`);
    api.onChange(true);
    return true;
  }
  function end(say = false) {
    if (!on) return false;
    on = false; over = null;
    listen(false);
    if (say) api.status('Slip tool off.');
    api.onChange(false);
    return true;
  }
  const toggle = () => (on ? !end(true) : start());
  // Y (at: the pointer's last event over the view, or none): over a selected face its slip starts at once; else the tool
  function key(at) {
    if (on) { end(true); return; }
    if (slip.active) return;
    const face = at && !api.why() ? api.pointed(at) : null;
    if (face && !face.why && api.selected(face.id)) slip.start(at);
    else start();
  }

  function down(e) {
    if (e.target !== canvas || slip.active) return;
    if (api.busy()) { end(); return; }
    if (e.button !== 0 || e.altKey) return;                  // the right button flies, Alt turns round, as always
    e.preventDefault(); e.stopImmediatePropagation();
    const held = canvas.ownerDocument?.activeElement;
    if (typing(held)) held.blur();                           // the keys are the view's again
    const face = api.pointed(e);
    if (face.why) { api.status(face.why, 'warn'); return; }
    if (!api.selected(face.id)) api.pick(e, e.shiftKey);
    if (api.selected(face.id)) slip.start(e, { drag: true });
  }
  // whether the pointer is over a face it can slip, for the pointer's look: one look a frame
  function move(e) {
    if (e.target !== canvas || e.buttons || slip.active) return;
    last = e;
    if (asked) return;
    asked = true;
    frame(() => { asked = false; if (on) over = !api.pointed(last).why; });
  }
  function keydown(e) {
    if (slip.active || typing(e.target) || e.ctrlKey || e.altKey || e.metaKey || api.flying()) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); end(true); }
    else if (['w', 'e', 'r'].includes(e.key.toLowerCase())) end();       // the tool chosen takes its place
  }
  const LISTENERS = [['pointerdown', down], ['pointermove', move], ['keydown', keydown]];
  function listen(yes) { for (const [type, fn] of LISTENERS) win[yes ? 'addEventListener' : 'removeEventListener'](type, fn, true); }

  return { start, end, toggle, key, get on() { return on; }, get over() { return over; } };
}
