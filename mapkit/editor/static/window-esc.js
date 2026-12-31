// Esc closes the window in front, as its own Close button does (31 Dec 2026: some of the editor's windows closed with Esc,
// others did not). Writing in one of its fields, the first Esc only leaves the field: nothing typed is lost by a slip.
// (The Character Creator asks before it leaves changes behind.) The other big tools (Story, Animation Studio, Texture Editor...) keep their own Esc and are not here.

export const CLOSE_BUTTONS = { linkbox: 'lkclose', mapbox: 'msclose', facbox: 'fclose', soundbox: 'sbclose', checkbox: 'ckclose', logicbox: 'lgclose',
  pkgbox: 'pkclose', newbox: 'nmclose', mimportbox: 'miclose', playbox: 'pcancel', charbox: 'ch-close' };
// (the Play window without a Player start in the map has a Close of its own)
const OTHER = { playbox: 'ps-close' };

const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=color]), textarea, select, [contenteditable=true]';

// the window of these that is in front: shown, and not under another thing at its title
export function frontWindow(doc) {
  for (const [id, close] of Object.entries(CLOSE_BUTTONS)) {
    const el = doc.getElementById(id), button = el && (doc.getElementById(close) || doc.getElementById(OTHER[id]));
    if (!button || !el.getClientRects().length || !el.contains(button)) continue;
    const r = button.getBoundingClientRect(), over = doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!over || el.contains(over)) return { el, button };       // (its title scrolled out of sight: no one is over it)
  }
  return null;
}

// a "keydown": true when it was used here. busy(): a tool of the 3D view is at work (Esc ends that first)
export function closeOnEsc(e, { doc, busy = () => false }) {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || busy()) return false;
  const front = frontWindow(doc);
  if (!front) return false;
  if (front.el.contains(e.target) && e.target.matches?.(TYPING)) e.target.blur();
  else front.button.click();
  e.preventDefault();
  e.stopImmediatePropagation();
  return true;
}
