/** Synthetic lunar surface. Method follows NASA JPL lunasynth: a base relief, then craters with raised rims. Not a LOLA tile. */

export const FIELD_HALF = 340;

export type Crater = { x: number; y: number; r: number; depth: number };

export const CRATERS: Crater[] = [
  { x: 70, y: 16, r: 16, depth: 3.4 },
  { x: 40, y: 16, r: 10, depth: 2.6 },
  { x: -24, y: -16, r: 16, depth: 3.8 },
  { x: 40, y: -18, r: 14, depth: 3.1 },
  { x: -28, y: 18, r: 15, depth: 3.2 },
  { x: 8, y: -26, r: 12, depth: 2.6 },
  { x: -10, y: 28, r: 13, depth: 2.8 },
  { x: 48, y: 22, r: 12, depth: 2.3 },
  { x: -36, y: -6, r: 14, depth: 2.9 },
  { x: 58, y: 8, r: 18, depth: 4.0 },
  { x: -52, y: 30, r: 16, depth: 3.4 },
  { x: 36, y: -48, r: 18, depth: 3.9 },
  { x: -64, y: -36, r: 22, depth: 5.0 },
  { x: 12, y: 56, r: 16, depth: 3.1 },
  { x: -16, y: -60, r: 18, depth: 3.7 },
  { x: 86, y: -28, r: 20, depth: 4.4 },
  { x: -96, y: 24, r: 24, depth: 5.2 },
  { x: 110, y: 40, r: 22, depth: 4.6 },
  { x: 28, y: 84, r: 18, depth: 3.5 },
  { x: 168, y: -96, r: 42, depth: 7.2 },
  { x: -188, y: 120, r: 50, depth: 8.4 },
  { x: 214, y: 130, r: 38, depth: 6.4 },
  { x: -150, y: -170, r: 46, depth: 7.6 },
  { x: 96, y: -150, r: 34, depth: 5.8 },
  { x: -230, y: -70, r: 44, depth: 7.0 },
  { x: 250, y: -20, r: 36, depth: 6.0 },
  { x: -40, y: 200, r: 40, depth: 6.6 },
];

function clamp01(t: number) {
  return Math.max(0, Math.min(1, t));
}

function bowl(x: number, y: number, c: Crater) {
  const d = Math.hypot(x - c.x, y - c.y);
  const R = c.r;
  if (d >= R * 2.15) return 0;
  if (d <= R) {
    const u = d / R;
    const floor = -c.depth * (1 - u * u);
    const lip = c.depth * 0.16 * u ** 4;
    return floor + lip;
  }
  const t = (d - R) / (R * 1.15);
  return c.depth * 0.16 * Math.exp(-t * 2.4);
}

function mound(x: number, y: number, cx: number, cy: number, radius: number, height: number) {
  const d = Math.hypot(x - cx, y - cy);
  if (d >= radius) return 0;
  const u = d / radius;
  return height * (1 - u * u);
}

/** Meters above the landing plain. Negative is a crater floor. */
export function relief(x: number, y: number) {
  let h = Math.sin(x * 0.07) * Math.cos(y * 0.06) * 0.18 + Math.sin(x * 0.16 + y * 0.11) * 0.06;
  for (const c of CRATERS) h += bowl(x, y, c);
  h += mound(x, y, -18, 6, 9, 1.25);
  h += mound(x, y, 28, -4, 8, 1.05);
  h += mound(x, y, 70, -12, 24, 7);
  h += mound(x, y, 78, 10, 18, 5.5);
  h += mound(x, y, 62, 28, 16, 4.5);
  h += mound(x, y, -72, -10, 22, 6.5);
  h += mound(x, y, -64, 22, 16, 4.5);
  h += mound(x, y, 24, -76, 20, 5.5);
  h += mound(x, y, -20, -74, 16, 4.2);
  h += mound(x, y, 12, 78, 18, 5);
  h += mound(x, y, -78, 4, 16, 4.5);
  h += mound(x, y, 108, -24, 28, 8);
  h += mound(x, y, -104, -36, 26, 7);
  h += mound(x, y, 36, 96, 24, 6.5);
  h += mound(x, y, -28, 108, 22, 6);
  h += mound(x, y, 112, 58, 20, 5.5);
  h += mound(x, y, -112, 48, 24, 6.5);
  h += mound(x, y, 80, -80, 22, 6);
  h += mound(x, y, 150, 20, 30, 8);
  h += mound(x, y, -150, -20, 28, 7.5);
  h += mound(x, y, 40, 155, 26, 7);
  h += mound(x, y, 220, -40, 36, 8);
  h += mound(x, y, -200, 60, 32, 7);
  h += mound(x, y, 180, 140, 30, 7);
  h += mound(x, y, -160, -140, 34, 8);
  const r = Math.hypot(x, y);
  const pad = clamp01((r - 5.5) / 3.5);
  const s = pad * pad * (3 - 2 * pad);
  return h * s;
}

let fieldCache: { n: number; half: number; h: Float64Array } | null = null;

function fieldSamples() {
  if (fieldCache) return fieldCache;
  const n = 241;
  const half = FIELD_HALF;
  const h = new Float64Array(n * n);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const x = -half + (row / (n - 1)) * 2 * half;
      const y = half - (col / (n - 1)) * 2 * half;
      h[row * n + col] = relief(-y, -x);
    }
  }
  fieldCache = { n, half, h };
  return fieldCache;
}

/** Height of the physics heightfield at a MuJoCo (x, y). The visible ground uses this so tires sit on the mesh. */
export function hfieldHeight(wx: number, wy: number) {
  const { n, half, h } = fieldSamples();
  const x = -wy;
  const y = -wx;
  const row = ((x + half) / (2 * half)) * (n - 1);
  const col = ((half - y) / (2 * half)) * (n - 1);
  const r0 = Math.max(0, Math.min(n - 2, Math.floor(row)));
  const c0 = Math.max(0, Math.min(n - 2, Math.floor(col)));
  const tr = Math.max(0, Math.min(1, row - r0));
  const tc = Math.max(0, Math.min(1, col - c0));
  const at = (r: number, c: number) => h[r * n + c];
  return (
    at(r0, c0) * (1 - tr) * (1 - tc) +
    at(r0 + 1, c0) * tr * (1 - tc) +
    at(r0, c0 + 1) * (1 - tr) * tc +
    at(r0 + 1, c0 + 1) * tr * tc
  );
}

export function hfieldSpec() {
  const { n, half, h } = fieldSamples();
  let hmin = Infinity;
  let hmax = -Infinity;
  for (let i = 0; i < h.length; i++) {
    if (h[i] < hmin) hmin = h[i];
    if (h[i] > hmax) hmax = h[i];
  }
  const range = Math.max(0.2, hmax - hmin);
  const elevation = Array.from(h, (v) => ((v - hmin) / range).toFixed(4)).join(" ");
  return { n, half, hmin, range, elevation };
}
