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
  const R = Math.max(r.sx, r.sy, r.sz, 0.08);
  const hx = R * 0.95;
  const hy = R * 0.78;
  const hz = Math.max(0.045, R * 0.26);
  const crown = hz * 2;
  return { hx, hy, hz, crown, yaw: r.yaw };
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
  const course: Rock[] = [];
  let courseX = -78;
  for (let i = 0; i < 12; i++) {
    if (i) courseX += 1.9;
    const side = i % 2 === 0 ? 1 : -1;
    const R = 0.13 + i * 0.012;
    course.push({
      x: courseX,
      y: -100 + side * 1.02,
      sx: R,
      sy: R * 0.85,
      sz: R * 0.7,
      yaw: i * 0.4,
      kind: "sphere",
      tint: 0.25 + i * 0.03,
    });
  }
  rocks.unshift(
    ...course,
    { x: 9.2, y: -0.7, sx: 0.44, sy: 0.36, sz: 0.4, yaw: 0.2, kind: "sphere", tint: 0.4 },
    { x: 9.6, y: 0.85, sx: 0.4, sy: 0.34, sz: 0.38, yaw: 1.1, kind: "sphere", tint: 0.55 },
    { x: 13.4, y: 0.15, sx: 0.62, sy: 0.5, sz: 0.48, yaw: 0.6, kind: "sphere", tint: 0.3 },
    { x: 17.5, y: -0.45, sx: 0.5, sy: 0.4, sz: 0.42, yaw: 0.9, kind: "sphere", tint: 0.7 },
    { x: 21.2, y: 0.6, sx: 0.48, sy: 0.4, sz: 0.4, yaw: 0.3, kind: "sphere", tint: 0.15 },
  );
  const wide = mulberry32(4401);
  let wideN = 0;
  const pads: [number, number, number][] = [
    [-92, -80, 8],
    [-70, -88, 8],
    [-80, -108, 8],
    [-24, -16, 7],
  ];
  while (rocks.length < 980 && wideN < 7000) {
    wideN++;
    const x = (wide() * 2 - 1) * 280;
    const y = (wide() * 2 - 1) * 280;
    if (x * x + y * y < 55 * 55) continue;
    if (Math.abs(y + 100) < 3.2 && x < -40 && x > -96) continue;
    if (pads.some(([px, py, pr]) => (x - px) ** 2 + (y - py) ** 2 < pr * pr)) continue;
    const big = wide() > 0.86;
    const sx = 0.16 + wide() * (big ? 0.95 : 0.32);
    if (blocked(x, y, sx + 0.5)) continue;
    rocks.push({
      x,
      y,
      sx,
      sy: sx * (0.7 + wide() * 0.45),
      sz: sx * (0.28 + wide() * 0.22),
      yaw: wide() * 6,
      kind: "sphere",
      tint: wide(),
    });
  }
  return rocks;
})();
