import { hfieldHeight } from "@/sim/moon";
import { ROCKS, type Xy } from "@/sim/terrain";

export type Block = { x: number; y: number; r: number };

const SLOPE_BLOCK = 16;

export function slopeDeg(x: number, y: number, step = 2.5) {
  const h = hfieldHeight(x, y);
  const gx = (hfieldHeight(x + step, y) - h) / step;
  const gy = (hfieldHeight(x, y + step) - h) / step;
  return (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
}

function blocked(x: number, y: number, blocks: Block[]) {
  if (slopeDeg(x, y) > SLOPE_BLOCK) return true;
  for (const rock of ROCKS) {
    const pad = Math.max(rock.sx, rock.sy, 0.2) + 1.1;
    if ((x - rock.x) ** 2 + (y - rock.y) ** 2 < pad * pad) return true;
  }
  for (const b of blocks) {
    if ((x - b.x) ** 2 + (y - b.y) ** 2 < b.r * b.r) return true;
  }
  return false;
}

function lineClear(a: Xy, b: Xy, blocks: Block[]) {
  const n = 6;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (blocked(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, blocks)) return false;
  }
  return true;
}

function shorten(path: Xy[], blocks: Block[]) {
  if (path.length < 3) return path;
  const out: Xy[] = [path[0]];
  let i = 0;
  while (i < path.length - 1) {
    let j = path.length - 1;
    while (j > i + 1 && !lineClear(path[i], path[j], blocks)) j -= 1;
    out.push(path[j]);
    i = j;
  }
  return out;
}

/** A* on the heightfield. Slope, rocks, and hardware are costs or blocks. This is not goto. */
export function planRoute(start: Xy, goal: Xy, blocks: Block[]): { path: Xy[]; explored: number } | { error: string } {
  if (Math.hypot(goal.x - start.x, goal.y - start.y) < 1.6) return { path: [start, goal], explored: 0 };
  let cell = 2.5;
  const margin = 18;
  const minX = Math.min(start.x, goal.x) - margin;
  const minY = Math.min(start.y, goal.y) - margin;
  const spanX = Math.abs(goal.x - start.x) + margin * 2;
  const spanY = Math.abs(goal.y - start.y) + margin * 2;
  while ((Math.ceil(spanX / cell) + 1) * (Math.ceil(spanY / cell) + 1) > 12000 && cell < 8) cell *= 1.35;
  const nx = Math.ceil(spanX / cell) + 1;
  const ny = Math.ceil(spanY / cell) + 1;
  const toX = (ix: number) => minX + ix * cell;
  const toY = (iy: number) => minY + iy * cell;
  const ixOf = (x: number) => Math.max(0, Math.min(nx - 1, Math.round((x - minX) / cell)));
  const iyOf = (y: number) => Math.max(0, Math.min(ny - 1, Math.round((y - minY) / cell)));
  const key = (ix: number, iy: number) => iy * nx + ix;
  const freeNear = (x: number, y: number) => {
    const ix = ixOf(x);
    const iy = iyOf(y);
    if (!blocked(toX(ix), toY(iy), blocks)) return { ix, iy };
    for (let rad = 1; rad <= 4; rad++) {
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          const ax = ix + dx;
          const ay = iy + dy;
          if (ax < 0 || ay < 0 || ax >= nx || ay >= ny) continue;
          if (!blocked(toX(ax), toY(ay), blocks)) return { ix: ax, iy: ay };
        }
      }
    }
    return null;
  };
  const a = freeNear(start.x, start.y);
  const b = freeNear(goal.x, goal.y);
  if (!a || !b) return { error: "No open cell near the start or the goal." };
  const gScore = new Float64Array(nx * ny);
  const fScore = new Float64Array(nx * ny);
  gScore.fill(Infinity);
  fScore.fill(Infinity);
  const from = new Int32Array(nx * ny);
  from.fill(-1);
  const open: number[] = [];
  const push = (k: number) => {
    open.push(k);
    let i = open.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fScore[open[p]] <= fScore[open[i]]) break;
      const tmp = open[p];
      open[p] = open[i];
      open[i] = tmp;
      i = p;
    }
  };
  const pop = () => {
    const top = open[0];
    const last = open.pop();
    if (open.length && last !== undefined) {
      open[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let s = i;
        if (l < open.length && fScore[open[l]] < fScore[open[s]]) s = l;
        if (r < open.length && fScore[open[r]] < fScore[open[s]]) s = r;
        if (s === i) break;
        const tmp = open[s];
        open[s] = open[i];
        open[i] = tmp;
        i = s;
      }
    }
    return top;
  };
  const startK = key(a.ix, a.iy);
  const goalK = key(b.ix, b.iy);
  gScore[startK] = 0;
  fScore[startK] = Math.hypot(toX(b.ix) - toX(a.ix), toY(b.iy) - toY(a.iy));
  push(startK);
  const seen = new Uint8Array(nx * ny);
  let explored = 0;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  while (open.length) {
    const cur = pop();
    if (seen[cur]) continue;
    seen[cur] = 1;
    explored += 1;
    if (cur === goalK) break;
    if (explored > 8000) return { error: "Search stopped. The box was too large." };
    const ix = cur % nx;
    const iy = (cur / nx) | 0;
    for (const [dx, dy] of dirs) {
      const ax = ix + dx;
      const ay = iy + dy;
      if (ax < 0 || ay < 0 || ax >= nx || ay >= ny) continue;
      const nk = key(ax, ay);
      if (seen[nk]) continue;
      const wx = toX(ax);
      const wy = toY(ay);
      if (blocked(wx, wy, blocks)) continue;
      const step = cell * (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1);
      const slope = slopeDeg(wx, wy, cell);
      const cost = step * (1 + slope / 10);
      const next = gScore[cur] + cost;
      if (next >= gScore[nk]) continue;
      gScore[nk] = next;
      fScore[nk] = next + Math.hypot(toX(b.ix) - wx, toY(b.iy) - wy);
      from[nk] = cur;
      push(nk);
    }
  }
  if (!seen[goalK]) return { error: "No route. Slope, a rock, or hardware closed the way." };
  const rev: Xy[] = [];
  let cur = goalK;
  while (cur >= 0) {
    const ix = cur % nx;
    const iy = (cur / nx) | 0;
    rev.push({ x: toX(ix), y: toY(iy) });
    if (cur === startK) break;
    cur = from[cur];
  }
  rev.reverse();
  if (rev.length) {
    rev[0] = { x: start.x, y: start.y };
    rev[rev.length - 1] = { x: goal.x, y: goal.y };
  }
  return { path: shorten(rev, blocks), explored };
}
