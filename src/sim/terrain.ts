export type Rock = {
  x: number;
  y: number;
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  kind: "box" | "sphere";
  tint: number;
};

export function rockSolid(r: Rock) {
  const R = Math.max(r.sx, r.sy, r.sz, 0.06);
  const crown = R * 0.4;
  const hz = Math.max(0.025, R * 0.13);
  return { hx: R * 0.85, hy: R * 0.68, hz, crown, yaw: r.yaw };
}

export type Xy = { x: number; y: number };

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ROVER_WAYPOINTS: Xy[] = [
  { x: 14, y: 4 },
  { x: 28, y: 12 },
  { x: 40, y: 16 },
  { x: 50, y: 28 },
  { x: 30, y: 28 },
  { x: 16, y: 12 },
];

export const HELI_SURVEY: Xy[] = [
  { x: 14, y: 10 },
  { x: 16, y: -12 },
  { x: -10, y: -14 },
  { x: -14, y: 12 },
];

export const LANDING_PAD: Xy = { x: 7.5, y: -3.5 };

const CLEAR: { x: number; y: number; r: number }[] = [
  { x: 0, y: 0, r: 4.2 },
  { x: 5, y: 2, r: 3.2 },
  { x: 20, y: -1, r: 3.4 },
  { x: 16, y: -10, r: 3.2 },
  { x: 11, y: 3, r: 2.4 },
  { x: 2, y: 6, r: 1.8 },
  { x: 1, y: -12, r: 1.5 },
  { x: 6.4, y: -4.2, r: 1.8 },
  { x: LANDING_PAD.x, y: LANDING_PAD.y, r: 2.4 },
  ...ROVER_WAYPOINTS.map((p) => ({ x: p.x, y: p.y, r: 2.3 })),
  ...HELI_SURVEY.map((p) => ({ x: p.x, y: p.y, r: 2.2 })),
];

function blocked(x: number, y: number, extra: number) {
  return CLEAR.some((c) => (x - c.x) ** 2 + (y - c.y) ** 2 < (c.r + extra) ** 2);
}

export const ROCKS: Rock[] = (() => {
  const rand = mulberry32(2020);
  const rocks: Rock[] = [];
  let guard = 0;
  while (rocks.length < 16 && guard < 800) {
    guard++;
    const x = (rand() * 2 - 1) * 32;
    const y = (rand() * 2 - 1) * 32;
    const kind = rand() > 0.55 ? "box" : "sphere";
    const sx = 0.12 + rand() * 0.22;
    const sy = sx * (0.7 + rand() * 0.4);
    const sz = sx * 0.4;
    if (blocked(x, y, Math.max(sx, sy))) continue;
    rocks.push({
      x,
      y,
      sx,
      sy,
      sz,
      yaw: rand() * Math.PI,
      kind,
      tint: rand(),
    });
  }
  const lane: [number, number, number][] = [
    [7.2, 1.05, 0.28],
    [9.2, -1.05, 0.32],
    [11.2, 1.0, 0.26],
    [13.4, -1.08, 0.3],
    [15.6, 1.02, 0.24],
  ];
  for (const [x, y, sx] of lane) {
    rocks.push({ x, y, sx, sy: sx, sz: sx, yaw: 0, kind: "sphere", tint: 0.35 });
  }
  const cobble = mulberry32(99);
  let extra = 0;
  while (rocks.length < 120 && extra < 1600) {
    extra++;
    const x = (cobble() * 2 - 1) * 26;
    const y = (cobble() * 2 - 1) * 26;
    if (x * x + y * y < 30) continue;
    const sx = 0.14 + cobble() * 0.22;
    if (blocked(x, y, sx + 0.35)) continue;
    rocks.push({ x, y, sx, sy: sx * (0.75 + cobble() * 0.4), sz: sx * (0.35 + cobble() * 0.2), yaw: cobble() * 6, kind: "sphere", tint: cobble() });
  }
  let far = 0;
  while (rocks.length < 210 && far < 2000) {
    far++;
    const x = (cobble() * 2 - 1) * 100;
    const y = (cobble() * 2 - 1) * 100;
    if (x * x + y * y < 80) continue;
    const sx = 0.2 + cobble() * 0.45;
    if (blocked(x, y, sx + 0.8)) continue;
    rocks.push({ x, y, sx, sy: sx * (0.7 + cobble() * 0.45), sz: sx * (0.32 + cobble() * 0.22), yaw: cobble() * 6, kind: "sphere", tint: cobble() });
  }
  let near = 0;
  while (rocks.length < 520 && near < 4000) {
    near++;
    const ang = cobble() * Math.PI * 2;
    const rad = 3.5 + cobble() * 70;
    const x = Math.cos(ang) * rad;
    const y = Math.sin(ang) * rad;
    const sx = 0.08 + cobble() * 0.18;
    if (blocked(x, y, sx + 0.55)) continue;
    if (Math.hypot(x - 20, y + 1) < 3.4) continue;
    if (Math.hypot(x, y) < 2.2) continue;
    rocks.push({
      x,
      y,
      sx,
      sy: sx * (0.75 + cobble() * 0.45),
      sz: sx * (0.32 + cobble() * 0.25),
      yaw: cobble() * 6,
      kind: "sphere",
      tint: cobble(),
    });
  }
  return rocks;
})();
