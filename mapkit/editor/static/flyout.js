// The submenus of the menu bar (menubar.js) and of the right-click menu (app.js): which rows go together, and where the
// submenu opens.

// A menu's items in the order given, those with the same `sub` gathered in one row where the first of them is: { sub, inside:
// [index of each] }; the others { index }. A submenu of one command would be a click for nothing: that command stays a row.
export function gatherRows(items) {
  const rows = [], subs = new Map();
  items.forEach((it, index) => {
    if (!it.sub) { rows.push({ index }); return; }
    if (!subs.has(it.sub)) { const row = { sub: it.sub, inside: [] }; subs.set(it.sub, row); rows.push(row); }
    subs.get(it.sub).inside.push(index);
  });
  // no separator first, last or twice in a row (gathering may have emptied what was between two)
  const out = [], isSep = (r) => !!items[r?.index]?.sep;
  for (const row of rows) {
    const r = row.inside?.length === 1 ? { index: row.inside[0] } : row;
    if (!isSep(r) || (out.length && !isSep(out.at(-1)))) out.push(r);
  }
  if (isSep(out.at(-1))) out.pop();
  return out;
}

// Where a submenu w x h opens: at the right of its menu, its first row level with the row it hangs from; at the menu's left
// when the window ends there; moved up when the window ends below. In pixels of the window.
export function flyAt({ menu, row, w, h, vw, vh, edge = 4, lap = 3, pad = 5 }) {
  const left = menu.right - lap + w <= vw - edge ? menu.right - lap : Math.max(edge, menu.left + lap - w);
  return { left: Math.round(left), top: Math.round(Math.max(edge, Math.min(row.top - pad, vh - edge - h))) };
}

// The pointer may cut the corner over other rows on its way to a submenu: they wait a moment before they change what is open.
export const FLY_WAIT = { open: 60, change: 180 };
