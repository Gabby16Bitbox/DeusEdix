// The Inspector's foldouts: which are open. A section opens as the editor suggests (open at first or folded) until the user
// folds or opens it: that choice is kept in this browser, for every object that has the section.

export const FOLDS_KEY = 'deusedix.inspector.folds.2';
const OLD_KEY = 'deusedix.inspector.folds';

const readObject = (storage, key) => { try { const v = JSON.parse(storage.getItem(key) || 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };

// The choices of before 31 Dec 2026 had every section that was ever drawn open as if the user had opened it (a <details>
// drawn open says "toggle" too): of those only what was folded was surely chosen.
export function readFolds(storage) {
  return readObject(storage, FOLDS_KEY) || Object.fromEntries(Object.entries(readObject(storage, OLD_KEY) || {}).filter(([, open]) => open === false));
}

export function createFolds(storage) {
  const chosen = readFolds(storage);
  return {
    open: (key, byDefault) => (Object.hasOwn(chosen, key) ? !!chosen[key] : !!byDefault),
    // section: the <details>, on its "toggle"; its data-drawn says how it was drawn ('open' or '')
    toggled(section) {
      const key = section.dataset.inspectorSection;
      if (!Object.hasOwn(chosen, key) && section.open === (section.dataset.drawn === 'open')) return;
      chosen[key] = section.open;
      try { storage.setItem(FOLDS_KEY, JSON.stringify(chosen)); } catch { /* optional preference */ }
    },
  };
}

// A light's settings few lights need, folded under the others: open when this light uses one of them (its cone, its pulse,
// its fog...), so what makes it different is seen.
export const LIGHT_MORE = new Set(['LightCone', 'LightPeriod', 'LightPhase', 'VolumeBrightness', 'VolumeRadius', 'bSpecialLit', 'bCorona']);
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase() || (String(a).trim() !== '' && String(b).trim() !== '' && Number(a) === Number(b));
const changed = (fields, valueOf) => fields.some((f) => !same(valueOf(f), f.default?.[0]));
export function lightMoreOpen(fields, valueOf) {
  const v = (prop) => { const f = fields.find((x) => x.prop === prop); return f ? String(valueOf(f)) : ''; };
  if (!/^(|None|LT_None|LT_Steady)$/.test(v('LightType')) || /spot|searchlight/i.test(v('LightEffect'))) return true;
  return changed(fields.filter((f) => LIGHT_MORE.has(f.prop)), valueOf);
}

// The parts of a section folded on their own (key: the part's; of: its section; tells: what, when it is not the class's own
// value, opens the part). In a section its parts come last, one after the other.
export const PARTS = [
  { key: 'light-more', of: 'Light', title: 'More light settings', props: LIGHT_MORE, open: lightMoreOpen },
  { key: 'zone-damage', of: 'Zone', title: 'Damage', props: new Set(['bPainZone', 'DamagePerSec', 'DamageType', 'DamageString', 'bKillZone']), tells: ['bPainZone', 'bKillZone'] },
  { key: 'zone-gravity', of: 'Zone', title: 'Gravity and water', props: new Set(['bGravityZone', 'ZoneGravity', 'ZoneGroundFriction', 'bWaterZone']), tells: ['bGravityZone', 'ZoneGroundFriction', 'bWaterZone'] },
  { key: 'zone-reverb', of: 'Zone', title: 'Reverb', props: new Set(['bReverbZone', 'MasterGain', 'CutoffHz', 'Delay', 'Gain', 'ReverbPreset']), tells: ['bReverbZone', 'ReverbPreset'] },
];
export const partOf = (section, prop) => PARTS.find((p) => p.of === section && p.props.has(prop)) || null;
export const partOpen = (part, fields, valueOf) => (part.open ? part.open(fields, valueOf) : changed(fields.filter((f) => part.tells.includes(f.prop)), valueOf));
