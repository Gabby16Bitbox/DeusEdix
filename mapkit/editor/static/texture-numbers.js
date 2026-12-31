// The numbers of the Surface panel (surface-ui.js): a texture's Size and Position on a face, as they are, not as steps
// added to them. Size 1 (shown 100%) is one texture pixel a unit; Position is the pan, in texture pixels.
export const SIZE = { min: 0.01, max: 100, slider: [-3.32, 3.32] };       // the slider: 10% to 1000%, a doubling a step of 1
const STEPS = [0.1, 0.125, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

// a size as the panel shows it: whole percents, a decimal for the small ones and those that need it
export function shownSize(size) {
  const p = size * 100, whole = Math.round(p);
  return Math.abs(p - whole) < 0.05 && whole > 0 ? whole : +p.toFixed(p < 10 ? 2 : 1);
}
// the size - and + go to: the next round one on that side, a doubling past the ends
export function nextSize(size, way) {
  const near = (s) => Math.abs(s / size - 1) < 0.005;
  const next = way > 0 ? STEPS.find((s) => s > size && !near(s)) : [...STEPS].reverse().find((s) => s < size && !near(s));
  return Math.min(SIZE.max, Math.max(SIZE.min, next ?? (way > 0 ? size * 2 : size / 2)));
}
// the slider's place and its size: round percents (each 1 under 100, each 5 above), 100 held a little
export const sliderOfSize = (size) => Math.min(SIZE.slider[1], Math.max(SIZE.slider[0], Math.log2(size)));
export function sizeOfSlider(value) {
  if (Math.abs(value) < 0.06) return 1;
  const p = 2 ** value * 100;
  return (p < 100 ? Math.round(p) : Math.round(p / 5) * 5) / 100;
}
// the factor that takes a size to another: a round one (2, 1.5, 0.333) without the noise of the engine's 6 digits, 1 when
// it is that size already
export function factorTo(from, to) {
  const k = to / from, round = Number(k.toPrecision(4));
  if (Math.abs(k - 1) < 1e-4) return 1;
  return Math.abs(k / round - 1) < 1e-5 ? round : k;
}
// the value the faces share (within `within`, a part of it when not given), null when they differ
export function common(values, within) {
  const [first, ...rest] = values;
  return values.length && rest.every((v) => Math.abs(v - first) <= (within ?? Math.abs(first) * 0.002)) ? first : null;
}
// the whole texels from a position to the one typed
export const panBy = (from, to) => Math.round(to - from) || 0;
