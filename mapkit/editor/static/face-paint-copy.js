// The faces painted on a block or a drawing go with its copies (Duplicate, Alt+drag, Copy and Paste; 29 Nov 2026, a
// tester's wish). A face change is a row of edits.surfaces on the built brushes of the block: UCBlk_<name>, then
// UCBlk_<name>_<n> for its other pieces (surfaces.stable_name). A copy is built with the same pieces in the same
// order under its own name, so the rows on the original's brushes, given the copy's names, paint the copy the same.

const PREFIX = 'UCBlk_';

// surfaces.stable_name's base: the name's non-word characters made _, 40 characters at most
export function stableBase(name) {
  return PREFIX + (String(name || '').replace(/[^\p{L}\p{N}_]/gu, '_').slice(0, 40) || 'Block');
}

// the piece number of brush in the block whose base is base, else -1 (0: its first piece, with no number)
function pieceOf(brush, base) {
  const b = String(brush || '').toLowerCase(), s = base.toLowerCase();
  if (b === s) return 0;
  const m = b.startsWith(s + '_') ? /^_(\d+)$/.exec(b.slice(s.length)) : null;
  return m ? +m[1] : -1;
}

// the rows that paint the block called name, each with only its targets on that block's brushes (copies)
export function paintRowsOf(rows, name) {
  const base = stableBase(name), out = [];
  for (const row of rows || []) {
    const targets = (row?.targets || []).filter((t) => t && pieceOf(t.brush, base) >= 0);
    if (targets.length) out.push(JSON.parse(JSON.stringify({ ...row, targets })));
  }
  return out;
}

// rows taken from the block from (paintRowsOf), now on the block to: its brushes of the same pieces
export function retarget(rows, from, to) {
  const a = stableBase(from), b = stableBase(to);
  return rows.map((row) => ({ ...row, targets: row.targets.map((t) => {
    const n = pieceOf(t.brush, a);
    return { ...t, brush: n > 0 ? `${b}_${n}` : b };
  }) }));
}

// the rows a copy pasted in another map can keep: a texture of the source map's own (MyLevel, or named without its
// package) may not be in that map, and the Rebuild would stop on it
export function portableRows(rows) {
  const kept = rows.filter((row) => row.op !== 'texture' || (/\./.test(row.args?.[0] || '') && !/^MyLevel\./i.test(row.args[0])));
  return { kept, dropped: rows.length - kept.length };
}

// the copy to takes the paint of from, in edits; room: how many rows the edits may still take. Returns the rows added.
// Nothing when both names give one brush name (a name cut at 40 characters): the copy's brushes would not be its own.
export function copyFacePaint(edits, from, to, room = Infinity, rows = null) {
  if (stableBase(from).toLowerCase() === stableBase(to).toLowerCase()) return 0;
  const add = retarget(rows || paintRowsOf(edits.surfaces, from), from, to);
  if (!add.length || add.length > room) return 0;
  (edits.surfaces ||= []).push(...add);
  return add.length;
}
