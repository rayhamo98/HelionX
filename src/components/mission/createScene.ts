import * as THREE from "three";
import type { MissionSim, Pose } from "@/sim/sim";
import { ROCKS } from "@/sim/terrain";
import { CRATERS, FIELD_HALF, hfieldHeight } from "@/sim/moon";
import { RELICS } from "@/sim/relics";
import { LRV_SCALE } from "@/sim/buildXml";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { attachM2020, gltfLoader } from "@/components/mission/roverModel";

const FIX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const Q = new THREE.Quaternion();
const FWD = new THREE.Vector3();
const DESIRED = new THREE.Vector3();
const LOOK = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const A = new THREE.Vector3();
const B = new THREE.Vector3();

export type SceneHandle = {
  resize: (w: number, h: number) => void;
  render: (sim: MissionSim, dt: number) => void;
  dispose: () => void;
};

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

function applyPose(obj: THREE.Object3D, p: Pose) {
  obj.position.set(p.x, p.z, -p.y);
  Q.set(p.qx, p.qy, p.qz, p.qw);
  obj.quaternion.copy(FIX).multiply(Q);
}

function gravelBump() {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const g = c.getContext("2d");
  if (!g) return new THREE.CanvasTexture(c);
  const rand = mulberry32(404);
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const grain = Math.sin(x * 0.85) * Math.cos(y * 0.7) * 18 + Math.sin((x + y) * 0.35) * 12;
      const n = (rand() - 0.5) * 70 + grain;
      const pit = (x * 13 + y * 7) % 47 === 0 ? -40 : 0;
      const v = Math.max(0, Math.min(255, 128 + n + pit));
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(160, 160);
  return tex;
}

function lunarAlbedo() {
  const S = 2048;
  const span = FIELD_HALF * 2;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const g = c.getContext("2d");
  if (!g) return { texture: new THREE.CanvasTexture(c), stamp: (_a: THREE.Vector3, _b: THREE.Vector3) => undefined };
  const rand = mulberry32(1737400);
  const img = g.createImageData(S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 58;
    img.data[i] = 158 + n;
    img.data[i + 1] = 158 + n;
    img.data[i + 2] = 156 + n;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  for (let i = 0; i < 70000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const v = rand();
    g.fillStyle = v > 0.82 ? "rgba(236,234,228,0.7)" : v < 0.25 ? "rgba(28,28,28,0.55)" : "rgba(110,108,102,0.35)";
    const s = v < 0.12 ? 3 : v < 0.4 ? 2 : 1;
    g.fillRect(x, y, s, s);
  }
  for (let i = 0; i < 420; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rad = 4 + rand() * 18;
    g.fillStyle = rand() > 0.5 ? "rgba(90,88,84,0.35)" : "rgba(210,208,200,0.28)";
    g.beginPath();
    g.ellipse(x, y, rad, rad * (0.45 + rand() * 0.4), rand() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const pix = (x: number, y: number) => ({
    u: (x / span + 0.5) * S,
    v: (0.5 - y / span) * S,
  });
  for (let i = 0; i < 520; i++) {
    const x = (rand() * 2 - 1) * FIELD_HALF;
    const y = (rand() * 2 - 1) * FIELD_HALF;
    const p = pix(x, y);
    const rad = 1.5 + rand() * 16;
    const grd = g.createRadialGradient(p.u, p.v, rad * 0.1, p.u, p.v, rad);
    grd.addColorStop(0, "rgba(92,92,90,0.55)");
    grd.addColorStop(0.68, "rgba(214,214,210,0.35)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.beginPath();
    g.arc(p.u, p.v, rad, 0, Math.PI * 2);
    g.fill();
  }
  for (const crater of CRATERS) {
    const p = pix(crater.x, crater.y);
    const rad = (crater.r / span) * S;
    const floor = g.createRadialGradient(p.u, p.v, rad * 0.04, p.u, p.v, rad * 1.2);
    floor.addColorStop(0, "rgba(78,78,76,0.72)");
    floor.addColorStop(0.62, "rgba(150,150,148,0.28)");
    floor.addColorStop(0.9, "rgba(236,236,232,0.85)");
    floor.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = floor;
    g.beginPath();
    g.arc(p.u, p.v, rad * 1.25, 0, Math.PI * 2);
    g.fill();
    if (crater.r > 5) {
      g.strokeStyle = "rgba(230,230,226,0.35)";
      g.lineWidth = 1.4;
      for (let k = 0; k < 6; k++) {
        const a = rand() * Math.PI * 2;
        g.beginPath();
        g.moveTo(p.u + Math.cos(a) * rad, p.v + Math.sin(a) * rad);
        g.lineTo(p.u + Math.cos(a) * rad * (1.6 + rand() * 0.8), p.v + Math.sin(a) * rad * (1.6 + rand() * 0.8));
        g.stroke();
      }
    }
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const stamp = (from: THREE.Vector3, to: THREE.Vector3) => {
    const p0 = pix(from.x, -from.z);
    const p1 = pix(to.x, -to.z);
    const width = (0.46 / span) * S;
    g.lineCap = "round";
    g.strokeStyle = "rgba(214, 210, 202, 0.22)";
    g.lineWidth = width * 1.7;
    g.beginPath();
    g.moveTo(p0.u, p0.v);
    g.lineTo(p1.u, p1.v);
    g.stroke();
    g.strokeStyle = "rgba(232, 228, 220, 0.55)";
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(p0.u, p0.v);
    g.lineTo(p1.u, p1.v);
    g.stroke();
    texture.needsUpdate = true;
  };
  return { texture, stamp };
}

function galaxyTexture() {
  const W = 1280;
  const H = 640;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  if (!g) return new THREE.CanvasTexture(c);
  const img = g.createImageData(W, H);
  const d = img.data;
  const rand = mulberry32(23);
  const N = 96;
  const grid = new Float32Array(N * N);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const noise = (x: number, y: number) => {
    const u = ((x % N) + N) % N;
    const v = ((y % N) + N) % N;
    const x0 = Math.floor(u);
    const y0 = Math.floor(v);
    const tx = u - x0;
    const ty = v - y0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const at = (ix: number, iy: number) => grid[((iy % N) + N) % N * N + (((ix % N) + N) % N)];
    const a = at(x0, y0);
    const b = at(x0 + 1, y0);
    const c0 = at(x0, y0 + 1);
    const e = at(x0 + 1, y0 + 1);
    return a * (1 - sx) * (1 - sy) + b * sx * (1 - sy) + c0 * (1 - sx) * sy + e * sx * sy;
  };
  const fbm = (x: number, y: number) => noise(x, y) * 0.56 + noise(x * 2.05 + 4, y * 2.05) * 0.28 + noise(x * 4.1 + 9, y * 4.1) * 0.16;
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1);
      const along = u * Math.PI * 2;
      const center = 0.5 + Math.sin(along) * 0.035 + Math.sin(along * 2) * 0.012;
      const dv = v - center;
      const width = 0.07 + fbm(u * 2.2, 1.4) * 0.018;
      const band = Math.exp(-(dv * dv) / (width * width));
      const core = Math.exp(-(dv * dv) / 0.00055);
      const clump = 0.35 + fbm(u * 7 + 2, v * 10) * 0.85;
      const dust = fbm(u * 16 + 8, v * 20 + 3);
      const lane = Math.min(1, Math.max(0, (dust - 0.46) * 3.1));
      let glow = band * clump * (1 - lane * 0.88);
      glow += core * (0.35 + clump * 0.4) * (1 - lane * 0.55);
      glow = Math.max(0, Math.min(1, glow));
      const i = (y * W + x) * 4;
      d[i] = glow * (92 + core * 150);
      d[i + 1] = glow * (78 + core * 108);
      d[i + 2] = glow * (62 + core * 48 + (1 - core) * 36);
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function hazeTexture() {
  const W = 1024;
  const H = 512;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  if (!g) return new THREE.CanvasTexture(c);
  const img = g.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    const fromTop = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1);
      const above = Math.max(0, 0.52 - fromTop);
      const width = 0.03 + above * 0.16;
      const column = Math.exp(-((u - 0.6) * (u - 0.6)) / (width * width));
      const lift = fromTop < 0.52 ? Math.pow(above / 0.52, 0.45) : 0;
      const wisp = Math.exp(-((fromTop - 0.2) * (fromTop - 0.2)) / 0.0014) * Math.exp(-((u - 0.74) * (u - 0.74)) / 0.018);
      const glow = Math.min(1, column * lift * 0.9 + wisp * 0.65);
      const i = (y * W + x) * 4;
      d[i] = glow * 200;
      d[i + 1] = glow * 145;
      d[i + 2] = glow * 62;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function starDot() {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const g = c.getContext("2d");
  if (!g) return new THREE.CanvasTexture(c);
  const rad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  rad.addColorStop(0, "rgba(255,255,255,1)");
  rad.addColorStop(0.22, "rgba(255,255,255,0.95)");
  rad.addColorStop(0.45, "rgba(255,255,255,0.15)");
  rad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = rad;
  g.fillRect(0, 0, 32, 32);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function earthTexture() {
  const W = 1024;
  const H = 512;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  if (!g) return new THREE.CanvasTexture(c);
  const img = g.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    const lat = (v - 0.5) * Math.PI;
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1);
      const lon = (u - 0.5) * Math.PI * 2;
      const ice = Math.abs(lat) > 1.25 ? (Math.abs(lat) - 1.25) / 0.32 : 0;
      let land = 0;
      land += Math.exp(-(((lon + 0.4) ** 2) / 0.55 + ((lat + 0.15) ** 2) / 0.42)) * 1.1;
      land += Math.exp(-(((lon + 0.15) ** 2) / 0.22 + ((lat - 0.35) ** 2) / 0.18));
      land += Math.exp(-(((lon - 1.7) ** 2) / 0.35 + ((lat + 0.2) ** 2) / 0.55));
      land += Math.exp(-(((lon - 2.2) ** 2) / 0.18 + ((lat - 0.45) ** 2) / 0.22));
      land += Math.exp(-(((lon + 2.4) ** 2) / 0.28 + ((lat - 0.55) ** 2) / 0.2));
      land += Math.exp(-(((lon + 1.2) ** 2) / 0.5 + ((lat - 0.7) ** 2) / 0.16)) * 0.85;
      land += Math.exp(-(((lon - 0.2) ** 2) / 0.9 + ((lat - 0.85) ** 2) / 0.12)) * 0.7;
      const coast = Math.sin(lon * 7 + lat * 5) * 0.08 + Math.sin(lon * 17 - lat * 9) * 0.04;
      const isLand = land + coast > 0.42 || ice > 0.35;
      const i = (y * W + x) * 4;
      if (!isLand) {
        const deep = 28 + Math.sin(lon * 3 + lat * 2) * 8;
        d[i] = 18 + deep * 0.25;
        d[i + 1] = 55 + deep * 0.45;
        d[i + 2] = 110 + deep * 0.35;
      } else if (ice > 0.35) {
        d[i] = 230;
        d[i + 1] = 236;
        d[i + 2] = 242;
      } else {
        const green = land > 0.7 ? 92 : 118;
        d[i] = 62 + (1 - Math.min(land, 1)) * 40;
        d[i + 1] = green;
        d[i + 2] = 48;
      }
      const cloud =
        Math.pow(Math.max(0, Math.sin(lon * 4.2 + 1.2) * Math.cos(lat * 6.5)), 4) +
        Math.pow(Math.max(0, Math.sin(lon * 9 - lat * 8) * 0.7), 6) * 0.45;
      if (cloud > 0.08) {
        const a = Math.min(0.85, cloud);
        d[i] = d[i] * (1 - a) + 245 * a;
        d[i + 1] = d[i + 1] * (1 - a) + 248 * a;
        d[i + 2] = d[i + 2] * (1 - a) + 250 * a;
      }
      const term = Math.min(1, Math.max(0, (u - 0.62) / 0.28));
      const shade = 1 - term * 0.92;
      d[i] *= shade;
      d[i + 1] *= shade;
      d[i + 2] *= shade;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function massifGeometry(seed: number, radius: number) {
  const rand = mulberry32(seed);
  const geo = new THREE.SphereGeometry(radius, 28, 16);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < 0) {
      pos.setY(i, y * 0.05);
      continue;
    }
    const ridge = 0.82 + Math.sin(x * 0.55 + seed) * 0.08 + Math.cos(z * 0.7) * 0.06 + (rand() - 0.5) * 0.16;
    pos.setXYZ(i, x * ridge, y * (0.28 + rand() * 0.08), z * ridge);
  }
  geo.computeVertexNormals();
  return geo;
}

function usaFlagTexture() {
  const c = document.createElement("canvas");
  c.width = 456;
  c.height = 240;
  const g = c.getContext("2d");
  if (!g) return new THREE.CanvasTexture(c);
  const stripe = 240 / 13;
  for (let i = 0; i < 13; i++) {
    g.fillStyle = i % 2 === 0 ? "#b22234" : "#f4f4f4";
    g.fillRect(0, i * stripe, 456, stripe + 0.6);
  }
  g.fillStyle = "#3c3b6e";
  g.fillRect(0, 0, 182, stripe * 7);
  g.fillStyle = "#f4f4f4";
  const star = (x: number, y: number, r: number) => {
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + k * Math.PI / 5;
      const rad = k % 2 === 0 ? r : r * 0.4;
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      if (k === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
  };
  for (let row = 0; row < 9; row++) {
    const cols = row % 2 === 0 ? 6 : 5;
    for (let col = 0; col < cols; col++) {
      star(16 + col * 28 + (row % 2 ? 14 : 0), 10 + row * 16.4, 4.2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function plantUsaFlag(x: number, yMj: number) {
  const group = new THREE.Group();
  const h = hfieldHeight(x, yMj);
  group.position.set(x, h, -yMj);
  group.rotation.y = 0.6;
  group.scale.setScalar(2.35);
  const metal = new THREE.MeshStandardMaterial({ color: 0xd8dbe0, metalness: 0.45, roughness: 0.4 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 1.85, 8), metal);
  pole.position.y = 0.92;
  pole.castShadow = true;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.018, 0.018), metal);
  bar.position.set(0.6, 1.78, 0);
  const clothGeo = new THREE.PlaneGeometry(1.18, 0.64, 12, 4);
  const pos = clothGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const u = (px + 0.59) / 1.18;
    pos.setZ(i, Math.sin(u * Math.PI) * 0.045 + Math.sin(u * 8.5) * 0.012 * (0.4 - py));
  }
  clothGeo.computeVertexNormals();
  const cloth = new THREE.Mesh(
    clothGeo,
    new THREE.MeshBasicMaterial({ map: usaFlagTexture(), side: THREE.DoubleSide }),
  );
  cloth.position.set(0.62, 1.44, 0);
  cloth.castShadow = true;
  group.add(pole, bar, cloth);
  return group;
}

function faceTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  if (!g) return new THREE.CanvasTexture(c);
  const rand = mulberry32(44);
  const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const ridge = Math.sin(x * 0.08) * Math.cos(y * 0.05) * 18;
      const n = (rand() - 0.5) * 42 + ridge;
      const pit = rand() > 0.985 ? -55 : 0;
      const i = (y * 256 + x) * 4;
      img.data[i] = 150 + n + pit;
      img.data[i + 1] = 150 + n + pit;
      img.data[i + 2] = 148 + n + pit;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 1.4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function rockGeometry(seed: number) {
  const rand = mulberry32(seed);
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const lump = 0.9 + rand() * 0.14;
    const flat = y < 0 ? 0.12 : 0.4;
    pos.setXYZ(i, x * lump * 1.15, y * lump * flat, z * lump * 0.95);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createScene(canvas: HTMLCanvasElement): SceneHandle {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.setClearColor(0x000106, 1);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.08, 1400);

  const skyGeo = new THREE.BufferGeometry();
  const starN = 34000;
  const starPos = new Float32Array(starN * 3);
  const starCol = new Float32Array(starN * 3);
  const rand = mulberry32(11);
  for (let i = 0; i < starN; i++) {
    const u = rand() * Math.PI * 2;
    const v = Math.acos(2 * rand() - 1);
    const r = 420;
    starPos[i * 3] = r * Math.sin(v) * Math.cos(u);
    starPos[i * 3 + 1] = r * Math.cos(v);
    starPos[i * 3 + 2] = r * Math.sin(v) * Math.sin(u);
    const roll = rand();
    const bright = rand() > 0.9;
    const mag = bright ? 1.7 : 0.45 + rand() * 0.35;
    const cr = roll > 0.9 ? 1 : roll > 0.8 ? 0.65 : 0.92;
    const cg = roll > 0.9 ? 0.84 : roll > 0.8 ? 0.82 : 0.95;
    const cb = roll > 0.9 ? 0.45 : roll > 0.8 ? 1 : 1;
    starCol[i * 3] = mag * cr;
    starCol[i * 3 + 1] = mag * cg;
    starCol[i * 3 + 2] = mag * cb;
  }
  skyGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  skyGeo.setAttribute("color", new THREE.BufferAttribute(starCol, 3));
  const dot = starDot();
  const stars = new THREE.Points(
    skyGeo,
    new THREE.PointsMaterial({ map: dot, vertexColors: true, size: 2.2, transparent: true, depthWrite: false, sizeAttenuation: false, fog: false, toneMapped: false }),
  );
  stars.renderOrder = 2;
  scene.add(stars);
  const brightGeo = new THREE.BufferGeometry();
  const brightN = 480;
  const brightPos = new Float32Array(brightN * 3);
  for (let i = 0; i < brightN; i++) {
    const u = rand() * Math.PI * 2;
    const v = Math.acos(2 * rand() - 1);
    brightPos[i * 3] = 420 * Math.sin(v) * Math.cos(u);
    brightPos[i * 3 + 1] = 420 * Math.cos(v);
    brightPos[i * 3 + 2] = 420 * Math.sin(v) * Math.sin(u);
  }
  brightGeo.setAttribute("position", new THREE.BufferAttribute(brightPos, 3));
  const brightStars = new THREE.Points(
    brightGeo,
    new THREE.PointsMaterial({ map: dot, color: 0xfff4d2, size: 4.8, transparent: true, depthWrite: false, sizeAttenuation: false, fog: false, toneMapped: false }),
  );
  brightStars.renderOrder = 2;
  scene.add(brightStars);
  const twinkles: THREE.Points[] = [];
  for (let g = 0; g < 4; g++) {
    const geo = new THREE.BufferGeometry();
    const n = 28;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = rand() * Math.PI * 2;
      const v = Math.acos(2 * rand() - 1);
      pos[i * 3] = 420 * Math.sin(v) * Math.cos(u);
      pos[i * 3 + 1] = 420 * Math.cos(v);
      pos[i * 3 + 2] = 420 * Math.sin(v) * Math.sin(u);
      const roll = rand();
      col[i * 3] = roll > 0.6 ? 1 : 0.75;
      col[i * 3 + 1] = roll > 0.6 ? 0.9 : 0.86;
      col[i * 3 + 2] = roll > 0.6 ? 0.55 : 1;
    }
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ map: dot, vertexColors: true, size: 3.4, transparent: true, depthWrite: false, sizeAttenuation: false, fog: false, toneMapped: false }),
    );
    pts.renderOrder = 2;
    scene.add(pts);
    twinkles.push(pts);
  }
  const hazeMap = hazeTexture();
  const hazeMat = new THREE.MeshBasicMaterial({
    map: hazeMap,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const haze = new THREE.Mesh(new THREE.SphereGeometry(830, 64, 32), hazeMat);
  haze.frustumCulled = false;
  haze.renderOrder = 1;
  scene.add(haze);
  const skyMap = new THREE.TextureLoader().load("/sky-night8.jpg");
  skyMap.colorSpace = THREE.SRGBColorSpace;
  skyMap.anisotropy = 8;
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyMap,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  });
  const galaxy = new THREE.Mesh(new THREE.SphereGeometry(860, 64, 48), skyMat);
  galaxy.rotation.set(0, 0, 0);
  galaxy.frustumCulled = false;
  galaxy.renderOrder = -1;
  scene.add(galaxy);
  const meteors = Array.from({ length: 3 }, () => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.15, 0.15, 9),
      new THREE.MeshBasicMaterial({ color: 0xfff4dc, transparent: true, opacity: 0, fog: false, depthWrite: false }),
    );
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { mesh, life: -1, head: new THREE.Vector3(), dir: new THREE.Vector3() };
  });

  const earthMap = new THREE.TextureLoader().load("/earth.jpg");
  earthMap.colorSpace = THREE.SRGBColorSpace;
  earthMap.anisotropy = 8;
  const earthMat = new THREE.MeshBasicMaterial({ map: earthMap, fog: false, toneMapped: false });
  earthMat.color.setScalar(1.35);
  const earth = new THREE.Mesh(new THREE.SphereGeometry(62, 64, 48), earthMat);
  earth.position.set(390, 244, -460);
  earth.rotation.order = "YXZ";
  earth.rotation.z = 0.41;
  earth.rotation.y = 2.4;
  const cloudMap = new THREE.TextureLoader().load("/earth-clouds.png");
  cloudMap.colorSpace = THREE.SRGBColorSpace;
  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(63.4, 48, 32),
    new THREE.MeshBasicMaterial({ map: cloudMap, transparent: true, opacity: 0.42, depthWrite: false, fog: false, toneMapped: false }),
  );
  earth.add(clouds);
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(65.2, 32, 24),
    new THREE.MeshBasicMaterial({
      color: 0x9ecbff,
      transparent: true,
      opacity: 0.14,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  earth.add(atmo);
  const celestial = new THREE.Group();
  celestial.add(earth);
  scene.add(celestial);

  const hemi = new THREE.HemisphereLight(0xc8ccd0, 0x8a8c8e, 0.16);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfffdf8, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 90;
  sun.shadow.camera.left = -16;
  sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 16;
  sun.shadow.camera.bottom = -16;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 1.5;
  scene.add(sun, sun.target);
  const amb = new THREE.AmbientLight(0xd5dde8, 0.08);
  scene.add(amb);
  const earthShine = new THREE.DirectionalLight(0xc5d0dc, 0.35);
  earthShine.target = sun.target;
  scene.add(earthShine);

  const paint = lunarAlbedo();
  const gravelMap = new THREE.TextureLoader().load("/gravel.jpg");
  gravelMap.colorSpace = THREE.SRGBColorSpace;
  gravelMap.wrapS = THREE.RepeatWrapping;
  gravelMap.wrapT = THREE.RepeatWrapping;
  gravelMap.repeat.set(110, 110);
  gravelMap.anisotropy = 8;
  const groundGeo = new THREE.PlaneGeometry(FIELD_HALF * 2, FIELD_HALF * 2, 240, 240);
  const gp = groundGeo.attributes.position;
  const shades = new Float32Array(gp.count * 3);
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i);
    const y = gp.getY(i);
    gp.setZ(i, hfieldHeight(x, y));
    let shade = 0.92;
    for (const crater of CRATERS) {
      const d = Math.hypot(x - crater.x, y - crater.y);
      const u = d / crater.r;
      if (u < 1) shade *= 1 - 0.72 * (1 - u * u);
      else if (u < 1.18) shade = Math.min(1.05, shade + 0.16);
    }
    shades[i * 3] = shades[i * 3 + 1] = shades[i * 3 + 2] = shade;
  }
  const stride = 241;
  for (let i = 0; i < gp.count; i++) {
    const col = i % stride;
    const row = Math.floor(i / stride);
    const h = gp.getZ(i);
    let around = 0;
    let n = 0;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const c = col + dc;
      const r = row + dr;
      if (c < 0 || r < 0 || c >= stride || r >= stride) continue;
      around += gp.getZ(r * stride + c);
      n++;
    }
    const occ = n ? Math.max(0, Math.min(1, (around / n - h) / 1.4)) : 0;
    const dark = shades[i * 3] * (1 - 0.62 * occ);
    shades[i * 3] = shades[i * 3 + 1] = shades[i * 3 + 2] = dark;
  }
  groundGeo.setAttribute("color", new THREE.BufferAttribute(shades, 3));
  groundGeo.computeVertexNormals();
  const baseZ = new Float32Array(gp.count);
  for (let i = 0; i < gp.count; i++) baseZ[i] = gp.getZ(i);
  const groundMat = new THREE.MeshStandardMaterial({
    map: gravelMap,
    vertexColors: true,
    bumpMap: gravelBump(),
    bumpScale: 0.42,
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.castShadow = true;
  ground.receiveShadow = true;
  const CRUST = 14;
  const gridN = 241;
  const skirtPos: number[] = [];
  const skirtEdge = (ia: number, ib: number) => {
    const ax = gp.getX(ia);
    const ay = gp.getY(ia);
    const az = baseZ[ia];
    const bx = gp.getX(ib);
    const by = gp.getY(ib);
    const bz = baseZ[ib];
    skirtPos.push(ax, ay, az, bx, by, bz, ax, ay, az - CRUST, bx, by, bz, bx, by, bz - CRUST, ax, ay, az - CRUST);
  };
  for (let i = 0; i < gridN - 1; i++) {
    skirtEdge(i, i + 1);
    skirtEdge((gridN - 1) * gridN + i, (gridN - 1) * gridN + i + 1);
    skirtEdge(i * gridN, (i + 1) * gridN);
    skirtEdge(i * gridN + (gridN - 1), (i + 1) * gridN + (gridN - 1));
  }
  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute("position", new THREE.Float32BufferAttribute(skirtPos, 3));
  skirtGeo.computeVertexNormals();
  const crustMat = new THREE.MeshStandardMaterial({ color: 0x5c5954, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  const skirt = new THREE.Mesh(skirtGeo, crustMat);
  skirt.receiveShadow = true;
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(FIELD_HALF * 2, FIELD_HALF * 2, 1, 1), crustMat);
  bed.position.z = -18;
  const field = new THREE.Group();
  field.rotation.x = -Math.PI / 2;
  field.add(ground, skirt, bed);
  scene.add(field);
  plantGravel(scene);
  plantRelics(scene);

  const variants = [3, 11, 29, 47, 83, 101].map((seed) => rockGeometry(seed));
  const rockMap = faceTexture();
  const rockMats = [0.5, 0.58, 0.66, 0.74, 0.82].map(
    (lightness) =>
      new THREE.MeshStandardMaterial({
        map: rockMap,
        color: new THREE.Color().setHSL(0.02, 0.02, lightness),
        roughness: 0.97,
      }),
  );
  const rockMeshes: THREE.Mesh[] = [];
  for (const r of ROCKS) {
    const radius = Math.max(r.sx, r.sy, r.sz);
    const geo = variants[Math.floor(r.tint * variants.length) % variants.length];
    const mesh = new THREE.Mesh(geo, rockMats[Math.floor(r.tint * rockMats.length) % rockMats.length]);
    mesh.scale.setScalar(radius);
    const h = hfieldHeight(r.x, r.y);
    mesh.position.set(r.x, h + radius * 0.12, -r.y);
    mesh.rotation.set(0, r.yaw, 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.baseY = mesh.position.y;
    mesh.userData.baseSy = radius;
    mesh.userData.drop = radius * 0.42;
    rockMeshes.push(mesh);
    scene.add(mesh);
  }

  const beaconMat = new THREE.MeshStandardMaterial({ color: 0xe7c56a, emissive: 0xe7c56a, emissiveIntensity: 0.35, roughness: 0.45 });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xe7c56a, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  const route = new THREE.Line(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0xe7c56a, transparent: true, opacity: 0.7 }),
  );
  scene.add(route);
  const beacons = Array.from({ length: 9 }, (_, i) => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.25, 28), ringMat.clone());
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.1, 8), beaconMat.clone());
    pole.position.y = 1.1;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), beaconMat.clone());
    cap.position.y = 2.2;
    const tag = document.createElement("canvas");
    tag.width = 128;
    tag.height = 128;
    const tg = tag.getContext("2d");
    if (tg) {
      tg.fillStyle = "#1a160f";
      tg.fillRect(0, 0, 128, 128);
      tg.strokeStyle = "#e7c56a";
      tg.lineWidth = 8;
      tg.strokeRect(8, 8, 112, 112);
      tg.fillStyle = "#f4e2a8";
      tg.font = "700 72px monospace";
      tg.textAlign = "center";
      tg.textBaseline = "middle";
      tg.fillText(String(i + 1), 64, 70);
    }
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(tag), transparent: true }));
    sprite.position.y = 2.85;
    sprite.scale.set(1.7, 1.7, 1);
    g.add(ring, pole, cap, sprite);
    g.visible = false;
    scene.add(g);
    return { g, ring, pole, cap };
  });
  let shownTask = -1;
  scene.add(plantUsaFlag(6.4, -4.2));
  const flagMark = relicLabel("Apollo 17 · United States flag");
  flagMark.position.set(6.4, hfieldHeight(6.4, -4.2) + 5.4, 4.2);
  scene.add(flagMark);

  const bodies: Record<string, THREE.Group> = {};
  for (const name of [
    "rover",
    "rock_l",
    "rock_r",
    "bog_l",
    "bog_r",
    "steer_fl",
    "steer_fr",
    "steer_rl",
    "steer_rr",
    "wheel_fl",
    "wheel_fr",
    "wheel_ml",
    "wheel_mr",
    "wheel_rl",
    "wheel_rr",
    "lrv",
    "lrv_str_fl",
    "lrv_str_fr",
    "lrv_whl_fl",
    "lrv_whl_fr",
    "lrv_whl_rl",
    "lrv_whl_rr",
  ]) {
    const g = new THREE.Group();
    bodies[name] = g;
    scene.add(g);
  }
  const roverLampMounts: Record<"front" | "side" | "rear", [number, number, number, number, number, number][]> = {
    front: [
      [1.06, -0.4, 1.04, 1, 0, 0],
    ],
    side: [
      [0.55, 0.8, 1.06, 0, 1, 0],
      [0.55, -0.8, 1.06, 0, -1, 0],
    ],
    rear: [
      [-1.12, 0.28, 1.55, -1, 0, 0],
      [-1.12, -0.28, 1.55, -1, 0, 0],
    ],
  };
  const lampWire = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.5, metalness: 0.4 });
  const mountPack = (points: [number, number, number, number, number, number][], color: number) => {
    const alongX = points.map(([x, y, z]) => [x, y, z, 1, 0, 0] as [number, number, number, number, number, number]);
    const pack = mountLamps(bodies.rover, alongX, color, true);
    pack.groups.forEach((g, i) => {
      const aim = new THREE.Vector3(points[i][3], points[i][4], points[i][5]).normalize();
      g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), aim);
      const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.14, 5), lampWire);
      lead.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0));
      lead.position.set(-0.13, 0, 0);
      g.add(lead);
    });
    return pack;
  };
  const roverLamps = {
    front: mountPack(roverLampMounts.front, 0xfff1d0),
    side: mountPack(roverLampMounts.side, 0xfff1d0),
    rear: mountPack(roverLampMounts.rear, 0xff5a4a),
  };
  const lampGroups = [...roverLamps.front.groups, ...roverLamps.side.groups, ...roverLamps.rear.groups];
  void attachM2020(bodies).then(() => seatRoverLamps(bodies.rover, lampGroups));
  const lrvWings = buildLrvVisual(bodies);
  const strobeMat = new THREE.MeshStandardMaterial({ color: 0x2a1212, emissive: 0xff1e1e, emissiveIntensity: 0.15, roughness: 0.3 });
  const strobeHouse = new THREE.MeshStandardMaterial({ color: 0xb7b3aa, roughness: 0.4, metalness: 0.6 });
  const strobe = new THREE.Group();
  strobe.position.set(-1.12, 0, 1.42);
  const strobeFoot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.02), strobeHouse);
  strobeFoot.position.set(0, 0, 0.01);
  const strobeMast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.1, 8), strobeHouse);
  strobeMast.rotation.x = Math.PI / 2;
  strobeMast.position.set(0, 0, 0.07);
  const strobeLamp = new THREE.Mesh(new THREE.SphereGeometry(0.04, 14, 10), strobeMat);
  strobeLamp.position.set(0, 0, 0.14);
  const strobeSpot = new THREE.SpotLight(0xff2018, 0, 18, 0.55, 0.6, 1.2);
  strobeSpot.position.set(0, 0, 0.16);
  const strobeTarget = new THREE.Object3D();
  strobeTarget.position.set(-2, 0, 0.1);
  const strobeLead = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.08, 5), strobeHouse);
  strobeLead.position.set(0, 0, -0.02);
  strobe.add(strobeFoot, strobeMast, strobeLamp, strobeSpot, strobeTarget, strobeLead);
  strobeSpot.target = strobeTarget;
  bodies.rover.add(strobe);
  addGroundScan(bodies.rover, 0.15, 0, 0.68);
  let strobeClock = 0;

  const wheelNames = ["wheel_fl", "wheel_fr", "wheel_ml", "wheel_mr", "wheel_rl", "wheel_rr", "lrv_whl_fl", "lrv_whl_fr", "lrv_whl_rl", "lrv_whl_rr"] as const;
  const lastWheel = wheelNames.map(() => new THREE.Vector3(NaN, NaN, NaN));
  let trackMark = -1;
  const tread = document.createElement("canvas");
  tread.width = 64;
  tread.height = 128;
  const tg = tread.getContext("2d");
  const treadMap = new THREE.CanvasTexture(tread);
  if (tg) {
    tg.fillStyle = "#3a3c3e";
    tg.fillRect(0, 0, 64, 128);
    tg.strokeStyle = "#1c1d1f";
    tg.lineWidth = 5;
    for (let y = -20; y < 150; y += 18) {
      tg.beginPath();
      tg.moveTo(6, y + 22);
      tg.lineTo(32, y + 8);
      tg.lineTo(58, y + 22);
      tg.stroke();
    }
    treadMap.colorSpace = THREE.SRGBColorSpace;
    treadMap.wrapS = THREE.RepeatWrapping;
    treadMap.wrapT = THREE.RepeatWrapping;
    treadMap.needsUpdate = true;
  }
  const ribbons = wheelNames.map(() => {
    const geo = new THREE.BufferGeometry();
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        map: treadMap,
        roughness: 1,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { pts: [] as THREE.Vector3[], mesh };
  });

  const contactGeo = new THREE.SphereGeometry(0.06, 6, 6);
  const contactMat = new THREE.MeshBasicMaterial({ color: 0xe7d7b0 });
  const contactMeshes = Array.from({ length: 18 }, () => {
    const m = new THREE.Mesh(contactGeo, contactMat);
    m.visible = false;
    scene.add(m);
    return m;
  });

  const orbit = { az: 0.85, el: 0.42, dist: 14, dragging: false, lx: 0, ly: 0 };
  const mastLook = { yaw: 0, pitch: 0.08 };
  const chaseDist = { v: 12 };
  let viewMode: "rover" | "orbit" | "mast" = "rover";
  const onDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).tagName !== "CANVAS") return;
    if (viewMode === "rover") return;
    orbit.dragging = true;
    orbit.lx = e.clientX;
    orbit.ly = e.clientY;
  };
  const onMove = (e: PointerEvent) => {
    if (!orbit.dragging || viewMode === "rover") return;
    const dx = e.clientX - orbit.lx;
    const dy = e.clientY - orbit.ly;
    if (viewMode === "orbit") {
      orbit.az -= dx * 0.005;
      orbit.el = Math.max(-0.28, Math.min(1.48, orbit.el + dy * 0.004));
    } else {
      mastLook.yaw -= dx * 0.0045;
      mastLook.pitch = Math.max(-0.7, Math.min(1.05, mastLook.pitch + dy * 0.004));
    }
    orbit.lx = e.clientX;
    orbit.ly = e.clientY;
  };
  const onUp = () => {
    orbit.dragging = false;
  };
  const onWheel = (e: WheelEvent) => {
    if ((e.target as HTMLElement).tagName !== "CANVAS") return;
    e.preventDefault();
    const k = e.deltaY > 0 ? 1.1 : 0.9;
    chaseDist.v = Math.max(2.4, Math.min(46, chaseDist.v * k));
    orbit.dist = Math.max(4, Math.min(60, orbit.dist * k));
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);

  let dayMix = 1;
  const camPos = new THREE.Vector3(-10, 5, 8);
  const wheelWorld = new THREE.Vector3();
  const ahead = new THREE.Vector3();

  const planLine = new THREE.Line(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x7ec8ff }),
  );
  planLine.frustumCulled = false;
  scene.add(planLine);

  function resize(w: number, h: number) {
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }

  function render(sim: MissionSim, dt: number) {
    const planned = sim.hud.plan;
    if (planned.length > 1) {
      const arr = new Float32Array(planned.length * 3);
      planned.forEach((p, i) => {
        arr[i * 3] = p.x;
        arr[i * 3 + 1] = hfieldHeight(p.x, p.y) + 0.35;
        arr[i * 3 + 2] = -p.y;
      });
      planLine.geometry.setAttribute("position", new THREE.BufferAttribute(arr, 3));
      planLine.geometry.computeBoundingSphere();
      planLine.visible = true;
    } else {
      planLine.visible = false;
    }
    const dayTarget = sim.input.day ? 1 : 0;
    dayMix += (dayTarget - dayMix) * (1 - Math.exp(-dt * 2.2));
    hemi.intensity = dayMix * 0.14;
    sun.intensity = dayMix * 4.5;
    amb.intensity = dayMix * 0.05;
    earthShine.intensity = (1 - dayMix) * 0.04;
    scene.environmentIntensity = 0.02 + dayMix * 0.5;
    const night = 1 - dayMix;
    const applyLamps = (
      pack: { spots: THREE.SpotLight[]; lenses: THREE.MeshStandardMaterial[]; cones: THREE.MeshBasicMaterial[]; fills: THREE.PointLight[] },
      on: boolean,
    ) => {
      const beam = on ? (night > 0.35 ? 220 : 8) : 0;
      for (const spot of pack.spots) spot.intensity = beam;
      for (const lens of pack.lenses) lens.emissiveIntensity = on ? 3.2 : 0.02;
      for (const cone of pack.cones) cone.opacity = on ? (night > 0.35 ? 0.55 : 0.1) : 0;
      for (const point of pack.fills) point.intensity = on ? (night > 0.35 ? 14 : 1.5) : 0;
    };
    applyLamps(roverLamps.front, sim.input.roverLamps.front);
    applyLamps(roverLamps.side, sim.input.roverLamps.side);
    applyLamps(roverLamps.rear, sim.input.roverLamps.rear);
    applyLamps(lrvWings.lamps.front, sim.input.lrvLamps.front);
    applyLamps(lrvWings.lamps.side, sim.input.lrvLamps.side);
    applyLamps(lrvWings.lamps.rear, sim.input.lrvLamps.rear);
    strobeClock += dt;
    const flash = strobeClock % 2 < 0.32 ? Math.sin(((strobeClock % 2) / 0.32) * Math.PI) : 0;
    strobeMat.emissiveIntensity = 0.12 + flash * 5;
    strobeSpot.intensity = flash * (night > 0.35 ? 90 : 28);
    const sweep = Math.sin(strobeClock * 1.5) * 0.7;
    bodies.rover.traverse((obj) => {
      if (obj.name === "ground-scan") obj.rotation.z = sweep;
    });
    bodies.lrv.traverse((obj) => {
      if (obj.name === "ground-scan") obj.rotation.z = sweep;
    });
    renderer.toneMappingExposure = 0.12 + dayMix * 0.76;
    skyMat.opacity = night;
    (stars.material as THREE.PointsMaterial).opacity = night;
    (brightStars.material as THREE.PointsMaterial).opacity = night;
    twinkles.forEach((pts, i) => {
      const blink = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(strobeClock * (0.7 + i * 0.35) + i * 1.7));
      (pts.material as THREE.PointsMaterial).opacity = night * blink;
    });
    hazeMat.opacity = 0;

    for (const name of Object.keys(bodies)) {
      const pose = sim.poses[name];
      if (pose) applyPose(bodies[name], pose);
    }
    const lrvOpen = sim.hud.lrvCharging ? 1 : 0;
    lrvWings.deploy += (lrvOpen - lrvWings.deploy) * (1 - Math.exp(-dt * 1.6));
    lrvWings.cells.emissiveIntensity = 0.15 + (sim.hud.lrvCharging ? 0.9 : 0.05);
    lrvWings.left.rotation.x = (1 - lrvWings.deploy) * 1.45;
    lrvWings.right.rotation.x = -(1 - lrvWings.deploy) * 1.45;

    if (sim.hud.trial.mark !== trackMark) {
      trackMark = sim.hud.trial.mark;
      for (const rib of ribbons) {
        rib.pts.length = 0;
        rib.mesh.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(0), 3));
      }
      for (const p of lastWheel) p.set(NaN, NaN, NaN);
    }
    if (sim.hud.trial.phase !== "arm") {
      wheelNames.forEach((name, i) => {
        const body = bodies[name];
        if (!body) return;
        body.getWorldPosition(wheelWorld);
        const x = wheelWorld.x;
        const yMj = -wheelWorld.z;
        const groundY = hfieldHeight(x, yMj);
        if (wheelWorld.y - groundY > 0.55) {
          lastWheel[i].set(NaN, NaN, NaN);
          return;
        }
        const prev = lastWheel[i];
        const moved = Number.isFinite(prev.x) ? prev.distanceTo(wheelWorld) : 0;
        if (Number.isFinite(prev.x) && moved > 0.02 && moved < 1.2) {
          paint.stamp(prev, wheelWorld);
          const p = new THREE.Vector3(x, groundY + 0.006, -yMj);
          const rib = ribbons[i];
          rib.pts.push(p);
          if (rib.pts.length > 360) rib.pts.shift();
          if (rib.pts.length >= 2) {
            const n = rib.pts.length;
            const arr = new Float32Array((n - 1) * 18);
            const uv = new Float32Array((n - 1) * 12);
            let cursor = 0;
            let uvCursor = 0;
            let along = 0;
            for (let k = 0; k < n - 1; k++) {
              const p0 = rib.pts[k];
              const p1 = rib.pts[k + 1];
              const seg = Math.hypot(p1.x - p0.x, p1.z - p0.z);
              if (seg > 1.2 || Math.abs(p1.y - p0.y) > 0.35) {
                along += seg;
                continue;
              }
              const dx = p1.x - p0.x;
              const dz = p1.z - p0.z;
              const len = seg || 1;
              const sx = (-dz / len) * 0.07;
              const sz = (dx / len) * 0.07;
              const quad = [
                p0.x - sx, p0.y, p0.z - sz,
                p0.x + sx, p0.y, p0.z + sz,
                p1.x + sx, p1.y, p1.z + sz,
                p0.x - sx, p0.y, p0.z - sz,
                p1.x + sx, p1.y, p1.z + sz,
                p1.x - sx, p1.y, p1.z - sz,
              ];
              const u0 = along / 0.2;
              const u1 = (along + seg) / 0.2;
              const uvs = [u0, 0, u0, 1, u1, 1, u0, 0, u1, 1, u1, 0];
              arr.set(quad, cursor);
              uv.set(uvs, uvCursor);
              cursor += 18;
              uvCursor += 12;
              along += seg;
            }
            rib.mesh.geometry.setAttribute("position", new THREE.BufferAttribute(arr.subarray(0, cursor), 3));
            rib.mesh.geometry.setAttribute("uv", new THREE.BufferAttribute(uv.subarray(0, uvCursor), 2));
          }
          prev.copy(wheelWorld);
        } else if (!Number.isFinite(prev.x) || moved >= 0.8) {
          prev.copy(wheelWorld);
        }
      });
    }

    const task = sim.hud.task;
    const taskKey = task.armed ? task.id : 0;
    if (taskKey !== shownTask) {
      shownTask = taskKey;
      const pts: THREE.Vector3[] = [];
      if (task.armed) {
        for (let i = 0; i < task.stations.length - 1; i++) {
          const a = task.stations[i];
          const b = task.stations[i + 1];
          for (let s = 0; s <= 6; s++) {
            const t = s / 6;
            const x = a.x + (b.x - a.x) * t;
            const y = a.y + (b.y - a.y) * t;
            pts.push(new THREE.Vector3(x, hfieldHeight(x, y) + 0.08, -y));
          }
        }
      }
      route.geometry.dispose();
      route.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    }
    beacons.forEach((b, i) => {
      const st = task.armed ? task.stations[i] : undefined;
      b.g.visible = Boolean(st);
      if (!st) return;
      b.g.position.set(st.x, hfieldHeight(st.x, st.y), -st.y);
      const color = st.hit ? 0x7dcea0 : 0xe7c56a;
      const poleMat = b.pole.material as THREE.MeshStandardMaterial;
      const capMat = b.cap.material as THREE.MeshStandardMaterial;
      poleMat.color.setHex(color);
      poleMat.emissive.setHex(color);
      capMat.color.setHex(color);
      capMat.emissive.setHex(color);
      poleMat.emissiveIntensity = st.hit ? 0.35 : 1.2;
      capMat.emissiveIntensity = st.hit ? 0.4 : 1.6;
      b.ring.scale.setScalar(st.hit ? 0.85 : 1.15);
    });

    for (let i = 0; i < contactMeshes.length; i++) {
      const c = sim.contacts[i];
      const m = contactMeshes[i];
      if (!sim.input.contacts || !c) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      m.position.set(c.x, c.z, -c.y);
    }

    const riding = sim.hud.vehicle === "lrv";
    viewMode = sim.input.cam === "orbit" || sim.input.cam === "mast" ? sim.input.cam : "rover";
    const focusBody = riding ? bodies.lrv : bodies.rover;
    const rp = riding ? sim.poses.lrv : sim.poses.rover;
    const focus = rp;
    const focusPos = DESIRED.set(focus.x, focus.z + 0.9, -focus.y);
    FWD.set(1, 0, 0).applyQuaternion(focusBody.quaternion);
    FWD.y = 0;
    if (FWD.lengthSq() < 1e-6) FWD.set(1, 0, 0);
    else FWD.normalize();

    let want = camPos;
    if (viewMode === "orbit") {
      const az = orbit.az;
      const el = Math.max(-0.28, Math.min(1.48, orbit.el));
      const arm = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el) + 0.2, Math.cos(el) * Math.cos(az));
      want = focusPos.clone().add(arm.multiplyScalar(orbit.dist));
      const ground = hfieldHeight(want.x, -want.z);
      if (want.y < ground + 0.45) want.y = ground + 0.45;
    } else if (viewMode === "mast") {
      const along = riding ? 0.5 : 1.05;
      const eyeUp = riding ? 1.72 : 2.05;
      want = new THREE.Vector3(focus.x, focus.z + eyeUp, -focus.y).addScaledVector(FWD, along);
      focusPos.set(focus.x, focus.z + (riding ? 0.4 : 1.05), -focus.y).addScaledVector(FWD, riding ? 14 : 16);
    } else {
      const d = chaseDist.v;
      const side = new THREE.Vector3(-FWD.z, 0, FWD.x);
      const back = Math.max(3.2, d * 0.82);
      const lift = Math.max(1.55, d * 0.38);
      want = new THREE.Vector3(focus.x, focus.z + lift, -focus.y).addScaledVector(FWD, -back).addScaledVector(side, Math.min(1.1, d * 0.1));
    }
    if (viewMode === "mast") {
      camPos.lerp(want, 1 - Math.exp(-dt * 8));
    } else {
      camPos.lerp(want, 1 - Math.exp(-dt * 3));
    }
    camera.position.copy(camPos);
    if (viewMode === "mast") {
      const side = new THREE.Vector3(-FWD.z, 0, FWD.x);
      const yaw = mastLook.yaw;
      const pit = mastLook.pitch;
      const fx = FWD.x * Math.cos(yaw) + side.x * Math.sin(yaw);
      const fz = FWD.z * Math.cos(yaw) + side.z * Math.sin(yaw);
      const lookDir = new THREE.Vector3(fx * Math.cos(pit), Math.sin(pit), fz * Math.cos(pit));
      LOOK.copy(camPos).addScaledVector(lookDir, 16);
    } else LOOK.set(focus.x, focus.z + 1.05, -focus.y);
    camera.up.copy(UP);
    camera.lookAt(LOOK);

    sun.position.set(focus.x + 18, focus.z + 24, -focus.y - 12);
    sun.target.position.set(focus.x, focus.z, -focus.y);
    sun.target.updateMatrixWorld();
    sun.shadow.camera.updateProjectionMatrix();
    earthShine.position.set(focus.x + 390, 244, -focus.y - 460);
    stars.position.copy(camera.position);
    brightStars.position.copy(camera.position);
    galaxy.position.copy(camera.position);
    haze.position.copy(camera.position);
    celestial.position.copy(camera.position);
    earth.rotation.y += dt * 0.00007;
    clouds.rotation.y += dt * 0.0001;
    for (const m of meteors) {
      const mat = m.mesh.material as THREE.MeshBasicMaterial;
      if (m.life <= 0 || m.head.y < camera.position.y + 28) {
        mat.opacity = 0;
        m.life = -1;
        if (rand() > 0.0012) continue;
        m.life = 1.1 + rand() * 0.6;
        m.head.set((rand() - 0.5) * 220, 90 + rand() * 80, (rand() - 0.5) * 220).add(camera.position);
        m.dir.set((rand() - 0.5) * 1.4, -0.08 - rand() * 0.05, (rand() - 0.5) * 1.4).normalize();
      }
      m.life -= dt;
      m.head.addScaledVector(m.dir, 55 * dt);
      if (m.head.y < camera.position.y + 28) {
        m.life = -1;
        mat.opacity = 0;
        continue;
      }
      m.mesh.position.copy(m.head).addScaledVector(m.dir, -6);
      m.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), m.dir);
      mat.opacity = Math.max(0, Math.min(0.9, m.life)) * night;
    }

    A.copy(wheelWorld);
    B.copy(LOOK);
    renderer.render(scene, camera);
  }

  function dispose() {
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("wheel", onWheel);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    renderer.dispose();
  }

  return { resize, render, dispose };
}

function addGroundScan(parent: THREE.Object3D, x: number, y: number, z: number) {
  const pivot = new THREE.Group();
  pivot.name = "ground-scan";
  pivot.position.set(x, y, z);
  const lamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.06, 0.03),
    new THREE.MeshStandardMaterial({ color: 0x12301c, emissive: 0x39ff8a, emissiveIntensity: 1.6, roughness: 0.35 }),
  );
  const beam = new THREE.Mesh(
    new THREE.PlaneGeometry(0.045, 0.7),
    new THREE.MeshBasicMaterial({ color: 0x39ff8a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
  );
  beam.position.set(0, 0.22, -0.34);
  beam.rotation.x = -1.15;
  const spot = new THREE.SpotLight(0x39ff8a, 6, 5, 0.4, 0.55, 1.5);
  const target = new THREE.Object3D();
  target.position.set(0, 0.1, -1.1);
  spot.target = target;
  pivot.add(lamp, beam, spot, target);
  parent.add(pivot);
}

function seatRoverLamps(rover: THREE.Object3D, groups: THREE.Group[]) {
  const skin = rover.getObjectByName("chassis-skin");
  if (!skin) return;
  rover.updateWorldMatrix(true, true);
  const rays: [THREE.Vector3, THREE.Vector3][] = [
    [new THREE.Vector3(2.6, -0.4, 1.04), new THREE.Vector3(-1, 0, 0)],
    [new THREE.Vector3(0.55, 1.8, 1.06), new THREE.Vector3(0, -1, 0)],
    [new THREE.Vector3(0.55, -1.8, 1.06), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(-1.12, 0.28, 2.4), new THREE.Vector3(0, 0, -1)],
    [new THREE.Vector3(-1.12, -0.28, 2.4), new THREE.Vector3(0, 0, -1)],
  ];
  const raycaster = new THREE.Raycaster();
  groups.forEach((g, i) => {
    const [from, dir] = rays[i];
    const origin = rover.localToWorld(from.clone());
    const end = rover.localToWorld(from.clone().add(dir));
    raycaster.set(origin, end.sub(origin).normalize());
    const hit = raycaster.intersectObject(skin, true)[0];
    if (!hit) return;
    const worldN = hit.normal?.clone() ?? hit.face?.normal.clone().transformDirection(hit.object.matrixWorld);
    if (!worldN) return;
    if (worldN.dot(raycaster.ray.direction) > 0) worldN.negate();
    const local = rover.worldToLocal(hit.point.clone());
    if (i >= 3) {
      g.position.set(local.x - 0.03, local.y, local.z);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0));
      return;
    }
    const nLocal = worldN.transformDirection(rover.matrixWorld.clone().invert()).normalize();
    g.position.copy(local).addScaledVector(nLocal, 0.03);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), nLocal);
  });
}

function mountLamps(
  parent: THREE.Object3D,
  points: [number, number, number, number, number, number][],
  color: number,
  withBeam: boolean,
) {
  const houseMat = new THREE.MeshStandardMaterial({ color: 0x8e8a84, roughness: 0.4, metalness: 0.7 });
  const spots: THREE.SpotLight[] = [];
  const lenses: THREE.MeshStandardMaterial[] = [];
  const cones: THREE.MeshBasicMaterial[] = [];
  const fills: THREE.PointLight[] = [];
  const groups: THREE.Group[] = [];
  const addSpot = (g: THREE.Group, aim: THREE.Vector3, wide: boolean) => {
    const spot = new THREE.SpotLight(color, 0, 42, wide ? 0.62 : 0.42, 0.4, 1.15);
    const target = new THREE.Object3D();
    target.position.copy(aim).multiplyScalar(8);
    g.add(spot, target);
    spot.target = target;
    spots.push(spot);
    const coneMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      visible: false,
    });
    cones.push(coneMat);
    const point = new THREE.PointLight(color, 0, 5, 2);
    point.position.copy(aim).multiplyScalar(0.08);
    g.add(point);
    fills.push(point);
  };
  points.forEach(([x, y, z, ax, ay, az], i) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const aim = new THREE.Vector3(ax, ay, az).normalize();
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.02), houseMat);
    stem.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), aim.clone().multiplyScalar(-1));
    stem.position.copy(aim).multiplyScalar(-0.05);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.012), houseMat);
    plate.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), aim.clone().multiplyScalar(-1));
    plate.position.copy(aim).multiplyScalar(-0.08);
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 6), houseMat);
    peg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), aim.clone().multiplyScalar(-1));
    peg.position.copy(aim).multiplyScalar(-0.12);
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.05, 10), houseMat);
    can.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), aim);
    const lensMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.02, roughness: 0.22 });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.04, 12), lensMat);
    lens.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), aim);
    lens.position.copy(aim).multiplyScalar(0.026);
    g.add(stem, plate, peg, can, lens);
    lenses.push(lensMat);
    if (withBeam) addSpot(g, aim, points.length > 1 && i > 0);
    groups.push(g);
    parent.add(g);
  });
  return { spots, lenses, cones, fills, groups };
}

function meshFloor() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#8d8a82";
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = "#2e2d2a";
    g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 16) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 256);
      g.stroke();
      g.beginPath();
      g.moveTo(0, i);
      g.lineTo(256, i);
      g.stroke();
    }
    g.strokeStyle = "#b7b2a6";
    g.lineWidth = 1;
    for (let i = 8; i < 256; i += 16) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 256);
      g.stroke();
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 1);
  return map;
}

function cellGrid() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#14365c";
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "#d5e4f2";
    g.lineWidth = 1;
    for (let i = 0; i <= 128; i += 8) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 128);
      g.stroke();
      g.beginPath();
      g.moveTo(0, i);
      g.lineTo(128, i);
      g.stroke();
    }
    g.strokeStyle = "#9eb0c0";
    g.lineWidth = 4;
    g.strokeRect(2, 2, 124, 124);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function rivetBump() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#808080";
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = "#3a3a3a";
    g.lineWidth = 3;
    g.strokeRect(8, 8, 240, 240);
    g.beginPath();
    g.moveTo(128, 8);
    g.lineTo(128, 248);
    g.moveTo(8, 128);
    g.lineTo(248, 128);
    g.stroke();
    g.fillStyle = "#e8e8e8";
    for (let x = 24; x < 240; x += 32) {
      for (let y = 24; y < 240; y += 32) {
        g.beginPath();
        g.arc(x, y, 3.2, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  return map;
}

function foilTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#d9dce0";
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1800; i++) {
      const v = 190 + Math.floor(Math.random() * 50);
      g.fillStyle = `rgb(${v},${v},${v - 4})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
    g.strokeStyle = "#8e949c";
    g.lineWidth = 2;
    for (let x = 0; x <= 256; x += 64) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 256);
      g.stroke();
    }
    for (let y = 0; y <= 256; y += 48) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(256, y);
      g.stroke();
    }
    g.fillStyle = "#5c574e";
    for (let x = 16; x < 250; x += 32) {
      for (let y = 14; y < 250; y += 24) {
        g.beginPath();
        g.arc(x, y, 1.6, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = "#a89068";
    g.fillRect(18, 70, 40, 14);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  return map;
}

let tireMaps: { color: THREE.CanvasTexture; bump: THREE.CanvasTexture } | null = null;

function meshTireMaps() {
  if (tireMaps) return tireMaps;
  const w = 512;
  const h = 256;
  const color = document.createElement("canvas");
  color.width = w;
  color.height = h;
  const bump = document.createElement("canvas");
  bump.width = w;
  bump.height = h;
  const g = color.getContext("2d");
  const b = bump.getContext("2d");
  if (g && b) {
    g.fillStyle = "#b7b3ac";
    g.fillRect(0, 0, w, h);
    b.fillStyle = "#808080";
    b.fillRect(0, 0, w, h);
    g.strokeStyle = "#e4e0d8";
    g.lineWidth = 1;
    for (let y = 2; y < h; y += 4) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }
    g.strokeStyle = "#cfcbc2";
    for (let x = 0; x < w; x += 5) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
    g.fillStyle = "#8a8680";
    b.fillStyle = "#d0d0d0";
    for (let x = -20; x < w + 40; x += 64) {
      g.beginPath();
      g.moveTo(x + 8, 128);
      g.lineTo(x + 30, 86);
      g.lineTo(x + 48, 86);
      g.lineTo(x + 26, 128);
      g.lineTo(x + 48, 170);
      g.lineTo(x + 30, 170);
      g.closePath();
      g.fill();
      b.beginPath();
      b.moveTo(x + 8, 128);
      b.lineTo(x + 30, 86);
      b.lineTo(x + 48, 86);
      b.lineTo(x + 26, 128);
      b.lineTo(x + 48, 170);
      b.lineTo(x + 30, 170);
      b.closePath();
      b.fill();
    }
    g.fillStyle = "#9a968f";
    g.fillRect(0, 0, w, 36);
    g.fillRect(0, h - 36, w, 36);
  }
  const colorMap = new THREE.CanvasTexture(color);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.ClampToEdgeWrapping;
  colorMap.repeat.set(4, 1);
  colorMap.anisotropy = 8;
  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.repeat.set(4, 1);
  bumpMap.anisotropy = 8;
  tireMaps = { color: colorMap, bump: bumpMap };
  return tireMaps;
}

function addWireWheel(parent: THREE.Object3D, radius = 0.32) {
  const maps = meshTireMaps();
  const rubber = new THREE.MeshStandardMaterial({
    map: maps.color,
    bumpMap: maps.bump,
    bumpScale: radius * 0.04,
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.38,
    side: THREE.DoubleSide,
  });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0xd5d8dc, metalness: 0.62, roughness: 0.38 });
  const half = radius * 0.46;
  const pts: THREE.Vector2[] = [];
  const n = 20;
  const outerR = (t: number) => {
    const crown = Math.sin(Math.PI * t);
    return radius * (0.78 + 0.18 * Math.pow(crown, 0.55));
  };
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(new THREE.Vector2(outerR(t), -half + half * 2 * t));
  }
  const wall = radius * 0.11;
  for (let i = n; i >= 0; i--) {
    const t = i / n;
    const crown = Math.sin(Math.PI * t);
    pts.push(new THREE.Vector2(Math.max(radius * 0.52, outerR(t) - wall * (0.4 + 0.6 * crown)), -half + half * 2 * t));
  }
  pts.push(pts[0].clone());
  const tire = new THREE.Mesh(new THREE.LatheGeometry(pts, 48), rubber);
  parent.add(tire);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, radius * 0.2, 16), hubMat);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.07, radius * 0.07, radius * 0.24, 12), hubMat);
  parent.add(hub, cap);
  for (const side of [-1, 1]) {
    const bead = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.8, radius * 0.028, 8, 28), hubMat);
    bead.rotation.x = Math.PI / 2;
    bead.position.y = side * half * 0.92;
    parent.add(bead);
  }
  const radial = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.011, radius * 0.011, radius * 0.7, 6), hubMat);
    radial.set(Math.cos(a), 0, Math.sin(a));
    spoke.position.copy(radial).multiplyScalar(radius * 0.46);
    spoke.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), radial);
    parent.add(spoke);
  }
}

function addLrvBody(root: THREE.Object3D, lamps: boolean) {
  const skin = foilTexture();
  const meshTex = meshFloor();
  const bumps = rivetBump();
  const metal = new THREE.MeshStandardMaterial({ map: skin, bumpMap: bumps, bumpScale: 0.04, color: 0xffffff, roughness: 0.4, metalness: 0.72 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.55, metalness: 0.35 });
  const strap = new THREE.MeshStandardMaterial({ color: 0xc4b49a, roughness: 0.88, metalness: 0.02 });
  const shieldMat = new THREE.MeshStandardMaterial({ color: 0x7a5c3a, roughness: 0.72, metalness: 0.08, side: THREE.DoubleSide });
  const gold = new THREE.MeshStandardMaterial({ map: skin, color: 0xc6a15a, roughness: 0.4, metalness: 0.66 });
  const cells = new THREE.MeshStandardMaterial({
    map: cellGrid(),
    color: 0xffffff,
    roughness: 0.36,
    metalness: 0.2,
    emissive: 0x0a2c55,
    emissiveIntensity: 0.12,
  });
  const rail = (y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 2.7, 10), metal);
    m.rotation.z = Math.PI / 2;
    m.position.set(0, y, z);
    return m;
  };
  const cross = (x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.02, 8), metal);
    m.position.set(x, 0, z);
    return m;
  };
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.82, 0.015), new THREE.MeshStandardMaterial({ map: meshTex, color: 0xffffff, roughness: 0.55, metalness: 0.45, side: THREE.DoubleSide }));
  floor.position.set(-0.05, 0, 0.67);
  const seat = (y: number) => {
    const pan = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.03), strap);
    pan.position.set(-0.2, y, 0.78);
    const postL = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.5), metal);
    postL.position.set(-0.38, y - 0.16, 0.93);
    const postR = postL.clone();
    postR.position.y = y + 0.16;
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.34, 0.02), metal);
    top.position.set(-0.38, y, 1.16);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.02), metal);
    foot.position.set(-0.38, y, 0.68);
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.12), metal);
    legL.position.set(-0.32, y - 0.14, 0.72);
    const legR = legL.clone();
    legR.position.y = y + 0.14;
    const parts = [pan, postL, postR, top, foot, legL, legR];
    for (let i = 0; i < 4; i++) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.3, 0.035), strap);
      band.position.set(-0.36, y, 0.86 + i * 0.08);
      parts.push(band);
    }
    return parts;
  };
  const console = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.46, 0.1), metal);
  console.position.set(0.55, 0, 0.73);
  const screen = new THREE.Mesh(
    new THREE.BoxGeometry(0.015, 0.18, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x14301c, emissive: 0x1f6b38, emissiveIntensity: 0.45, roughness: 0.4 }),
  );
  screen.position.set(0.71, 0.08, 0.78);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 8), dark);
  stick.rotation.x = Math.PI / 2;
  stick.position.set(0.4, 0.16, 0.82);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.03), dark);
  grip.position.set(0.4, 0.16, 0.95);
  const dishMat = new THREE.MeshStandardMaterial({ color: 0xb87333, roughness: 0.38, metalness: 0.74, side: THREE.DoubleSide });
  const dishMast = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.62, 8), metal);
  dishMast.rotation.x = Math.PI / 2;
  dishMast.position.set(0.78, 0.36, 0.98);
  const dish = new THREE.Group();
  dish.position.set(0.78, 0.36, 1.26);
  dish.rotation.y = -0.35;
  dish.rotation.x = -0.12;
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.32, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.46), dishMat);
  bowl.rotation.x = -Math.PI / 2;
  bowl.position.set(0, 0, 0.32);
  const dishRim = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.012, 8, 36), dishMat);
  dishRim.position.set(0, 0, 0.32);
  dish.add(bowl, dishRim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.05, 10), dishMat);
  hub.rotation.x = Math.PI / 2;
  hub.position.set(0, 0, 0.02);
  dish.add(hub);
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2 + 0.4;
    const a = new THREE.Vector3(Math.cos(ang) * 0.28, Math.sin(ang) * 0.28, 0.32);
    const b = new THREE.Vector3(0, 0, 0.4);
    const delta = b.clone().sub(a);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, delta.length(), 5), metal);
    strut.position.copy(a).add(b).multiplyScalar(0.5);
    strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    dish.add(strut);
  }
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.04, 0.11, 10), dark);
  feed.rotation.x = Math.PI / 2;
  feed.position.set(0, 0, 0.46);
  const feedCap = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.3, metalness: 0.6 }));
  feedCap.position.set(0, 0, 0.53);
  dish.add(feed, feedCap);
  const low = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.7, 6), metal);
  low.rotation.x = Math.PI / 2;
  low.position.set(0.2, -0.05, 1.05);
  const cam = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.08), gold);
  cam.position.set(0.82, -0.28, 0.74);
  const camPost = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.08), metal);
  camPost.position.set(0.82, -0.28, 0.68);
  const batt = (y: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.12), gold);
    b.position.set(-0.55, y, 0.58);
    return b;
  };
  const pallet = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.62, 0.12), metal);
  pallet.position.set(-1.12, 0, 0.7);
  const tool = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.08), gold);
  tool.position.set(-0.92, 0.28, 0.78);
  const bag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.1), strap);
  bag.position.set(-0.88, -0.28, 0.76);
  const radio = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.08), dark);
  radio.position.set(0.32, -0.22, 0.74);
  const dipole = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.01, 0.01), metal);
  dipole.position.set(0.2, -0.05, 1.4);
  const dipole2 = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.18, 0.01), metal);
  dipole2.position.set(0.2, -0.05, 1.4);
  const solarMount = new THREE.Group();
  solarMount.position.set(-1.12, 0, 1.02);
  const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.05), metal);
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.52, 8), metal);
  axle.rotation.z = Math.PI / 2;
  solarMount.add(knuckle, axle);
  const leftWing = new THREE.Group();
  const rightWing = new THREE.Group();
  leftWing.position.set(0, 0.06, 0);
  rightWing.position.set(0, -0.06, 0);
  const wingPanel = (sign: number) => {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.014), cells);
    panel.position.set(0, sign * 0.2, 0.008);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.4, 0.01), metal);
    rim.position.set(0, sign * 0.2, -0.004);
    const spar = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.024, 0.03), metal);
    spar.position.set(0, sign * 0.012, 0);
    return [panel, rim, spar];
  };
  leftWing.add(...wingPanel(1));
  rightWing.add(...wingPanel(-1));
  const wingLead = (sign: number) => {
    const a = new THREE.Vector3(0, sign * 0.2, 0.012);
    const b = new THREE.Vector3(0, sign * 0.02, -0.01);
    const delta = b.clone().sub(a);
    const cable = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, Math.max(0.04, delta.length()), 5),
      new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.55, metalness: 0.35 }),
    );
    cable.position.copy(a).add(b).multiplyScalar(0.5);
    cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    return cable;
  };
  leftWing.add(wingLead(1));
  rightWing.add(wingLead(-1));
  solarMount.add(leftWing, rightWing);
  const postA = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.4, 6), metal);
  postA.rotation.x = Math.PI / 2;
  postA.position.set(-1.12, 0.22, 0.84);
  const postB = postA.clone();
  postB.position.y = -0.22;
  const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.05, 0.06), metal);
  rearDeck.position.set(-1.18, 0, 0.64);
  const rearBar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.96, 8), metal);
  rearBar.position.set(-1.38, 0, 0.58);
  const radiator = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.7, 0.32), metal);
  radiator.position.set(-1.34, 0, 0.86);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.1), strap);
  crate.position.set(-0.86, 0.36, 0.76);
  const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 14), dark);
  reel.rotation.z = Math.PI / 2;
  reel.position.set(-0.98, -0.34, 0.78);
  const spare = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.08), gold);
  spare.position.set(-0.7, -0.34, 0.74);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.16, 6), metal);
  neck.rotation.x = Math.PI / 2;
  neck.position.set(0.78, 0.36, 1.18);
  const keel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 2.35, 8), metal);
  keel.rotation.z = Math.PI / 2;
  keel.position.set(-0.05, 0, 0.58);
  root.add(
    rail(0.48, 0.72),
    rail(-0.48, 0.72),
    rail(0.48, 0.48),
    rail(-0.48, 0.48),
    cross(0.9, 0.72),
    cross(0.15, 0.72),
    cross(-0.7, 0.72),
    cross(0.9, 0.48),
    cross(-0.7, 0.48),
    floor,
    ...seat(0.22),
    ...seat(-0.22),
    console,
    screen,
    stick,
    grip,
    dishMast,
    dish,
    low,
    dipole,
    dipole2,
    cam,
    camPost,
    batt(0.22),
    batt(-0.22),
    pallet,
    tool,
    bag,
    radio,
    solarMount,
    postA,
    postB,
    rearDeck,
    rearBar,
    radiator,
    crate,
    reel,
    spare,
    neck,
    keel,
  );
  for (let i = 0; i < 8; i++) {
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 6), dark);
    bolt.rotation.x = Math.PI / 2;
    bolt.position.set(-0.95 + i * 0.26, 0.46, 0.675);
    const bolt2 = bolt.clone();
    bolt2.position.y = -0.46;
    root.add(bolt, bolt2);
  }
  for (const [x, y] of [
    [0.95, 0.62],
    [0.95, -0.62],
    [-0.95, 0.62],
    [-0.95, -0.62],
  ] as const) {
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.26, 28, 1, true, -1.45, 2.9), shieldMat);
    arch.position.set(x, y, 0.34);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.22, 6), metal);
    strut.rotation.x = Math.PI / 2;
    strut.position.set(x, y, 0.62);
    root.add(arch, strut);
    const ribMat = new THREE.MeshStandardMaterial({ color: 0x4a3824, roughness: 0.62, metalness: 0.18, side: THREE.DoubleSide });
    for (const offset of [-0.08, 0, 0.08]) {
      const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.51, 0.51, 0.007, 28, 1, true, -1.45, 2.9), ribMat);
      rib.position.set(x, y + offset, 0.34);
      root.add(rib);
    }
  }
  const empty = { spots: [] as THREE.SpotLight[], lenses: [] as THREE.MeshStandardMaterial[], cones: [] as THREE.MeshBasicMaterial[], fills: [] as THREE.PointLight[] };
  const lampPack = lamps
    ? {
        front: mountLamps(root, [
          [1.22, 0.28, 0.78, 1, 0.1, -0.05],
          [1.22, -0.28, 0.78, 1, -0.1, -0.05],
        ], 0xfff1d0, true),
        side: mountLamps(root, [
          [0.05, 0.48, 0.7, 0, 1, -0.12],
          [0.05, -0.48, 0.7, 0, -1, -0.12],
        ], 0xfff1d0, true),
        rear: mountLamps(root, [
          [-1.22, 0.22, 0.76, -1, 0, -0.05],
          [-1.22, -0.22, 0.76, -1, 0, -0.05],
        ], 0xff5a4a, true),
      }
    : { front: empty, side: empty, rear: empty };
  const leadMat = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.55, metalness: 0.35 });
  const lead = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    const a = new THREE.Vector3(x1, y1, z1);
    const b = new THREE.Vector3(x2, y2, z2);
    const delta = b.clone().sub(a);
    const len = delta.length();
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, Math.max(0.02, len), 5), leadMat);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    return mesh;
  };
  const droop = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const mz = Math.min(z1, z2) - 0.045;
    return [lead(x1, y1, z1, mx, my, mz), lead(mx, my, mz, x2, y2, z2)];
  };
  const marker = (y: number, color: number) => {
    const x = 1.02;
    const baseZ = 0.72;
    const topZ = 1.02;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.014, topZ - baseZ, 8), metal);
    pole.rotation.x = Math.PI / 2;
    pole.position.set(x, y, (baseZ + topZ) / 2);
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.04), metal);
    collar.position.set(x, y, baseZ);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.04, 8), dark);
    socket.rotation.x = Math.PI / 2;
    socket.position.set(x, y, topZ - 0.01);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.034, 10, 8),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6, roughness: 0.28 }),
    );
    bulb.position.set(x, y, topZ + 0.02);
    return [pole, collar, socket, bulb, lead(x, y, topZ - 0.03, x, y, baseZ), ...droop(x, y, baseZ, 0.55, y * 0.35, 0.7)];
  };
  const dishFoot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.03), metal);
  dishFoot.position.set(0.78, 0.36, 0.665);
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.62, 8), metal);
  hinge.position.set(-1.12, 0, 1.02);
  root.add(
    dishFoot,
    hinge,
    lead(1.22, 0.28, 0.78, 0.9, 0.28, 0.68),
    lead(1.22, -0.28, 0.78, 0.9, -0.28, 0.68),
    lead(0.05, 0.48, 0.7, 0.05, 0.42, 0.64),
    lead(0.05, -0.48, 0.7, 0.05, -0.42, 0.64),
    lead(-1.22, 0.22, 0.76, -0.9, 0.22, 0.64),
    lead(-1.22, -0.22, 0.76, -0.9, -0.22, 0.64),
    lead(0.78, 0.36, 0.72, 0.78, 0.48, 0.72),
    ...droop(0.78, 0.36, 0.74, 0.55, 0.1, 0.7),
    ...droop(0.32, -0.22, 0.74, -0.55, -0.22, 0.64),
    ...droop(-0.2, 0.22, 0.74, -0.55, 0.22, 0.64),
    lead(0.4, 0.16, 0.7, 0.55, 0, 0.7),
    lead(-0.2, 0.22, 0.7, -0.55, 0.22, 0.64),
    lead(-0.2, -0.22, 0.7, -0.55, -0.22, 0.64),
    lead(-1.12, 0.22, 0.96, -0.55, 0.22, 0.64),
    lead(-1.12, -0.22, 0.96, -0.55, -0.22, 0.64),
    lead(-1.12, 0, 0.96, -1.12, 0, 0.7),
    lead(-1.12, 0.22, 0.76, -0.55, 0.22, 0.64),
    lead(-1.12, 0, 0.76, -0.2, 0, 0.68),
    ...marker(0.5, 0xff2a2a),
    ...marker(-0.5, 0x3dff6a),
  );
  return { left: leftWing, right: rightWing, deploy: 0, cells, lamps: lampPack };
}
function buildLrvVisual(bodies: Record<string, THREE.Group>) {
  const wings = addLrvBody(bodies.lrv, true);
  bodies.lrv.scale.setScalar(LRV_SCALE);
  const radius = 0.37 * LRV_SCALE;
  for (const name of ["lrv_whl_fl", "lrv_whl_fr", "lrv_whl_rl", "lrv_whl_rr"]) addWireWheel(bodies[name], radius);
  return wings;
}

function plantGravel(scene: THREE.Scene) {
  const rand = mulberry32(77);
  const count = 9000;
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xc4c0b6, roughness: 0.96, metalness: 0 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const close = i < 5000;
    const reach = close ? 90 : 280;
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * reach;
    const x = Math.cos(ang) * rad;
    const y = Math.sin(ang) * rad;
    const size = close ? 0.01 + rand() * 0.016 : 0.012 + rand() * 0.018;
    p.set(x, hfieldHeight(x, y) + size * 0.12, -y);
    q.setFromEuler(new THREE.Euler(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5));
    s.set(size * (0.75 + rand() * 0.7), size * (0.22 + rand() * 0.2), size * (0.65 + rand() * 0.55));
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    tint.setHSL(0.02, 0.03, 0.32 + rand() * 0.38);
    mesh.setColorAt(i, tint);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);
}

function relicLabel(text: string) {
  const tag = document.createElement("canvas");
  tag.width = 1024;
  tag.height = 160;
  const g = tag.getContext("2d");
  if (g) {
    g.clearRect(0, 0, 1024, 160);
    g.font = "600 54px sans-serif";
    const width = Math.min(980, Math.ceil(g.measureText(text).width) + 64);
    const x0 = (1024 - width) / 2;
    g.fillStyle = "rgba(10,12,14,0.82)";
    g.fillRect(x0, 28, width, 104);
    g.fillStyle = "#f6edd2";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 512, 82);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(tag), transparent: true, depthTest: true }));
  sprite.scale.set(3.4, 0.52, 1);
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 3;
  return sprite;
}

function sit(obj: THREE.Object3D) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (Number.isFinite(box.min.y)) obj.position.y -= box.min.y;
  return obj;
}

function plantRelics(scene: THREE.Scene) {
  const skin = foilTexture();
  const bumps = rivetBump();
  const foil = new THREE.MeshStandardMaterial({ map: skin, bumpMap: bumps, bumpScale: 0.045, color: 0xffffff, roughness: 0.48, metalness: 0.48 });
  const metal = new THREE.MeshStandardMaterial({ map: skin, bumpMap: bumps, bumpScale: 0.03, color: 0xd5d0c4, roughness: 0.4, metalness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.72, metalness: 0.32, bumpMap: bumps, bumpScale: 0.02 });
  const gold = new THREE.MeshStandardMaterial({ map: skin, bumpMap: bumps, bumpScale: 0.05, color: 0xd4b15a, roughness: 0.36, metalness: 0.64 });
  const lmSlots: THREE.Group[] = [];
  for (const relic of RELICS) {
    if (relic.kind === "lrv" && Math.hypot(relic.x - 20, relic.y + 1) < 4) continue;
    const group = new THREE.Group();
    const h = hfieldHeight(relic.x, relic.y);
    group.position.set(relic.x, h, -relic.y);
    const lift = relic.kind === "lm" ? 6.8 : relic.kind === "lrv" ? 3.1 : 2.6;
    if (relic.kind === "lm") {
      const standIn = descentStage(foil, metal, dark);
      standIn.name = "stand-in";
      group.add(sit(standIn));
      lmSlots.push(group);
    } else if (relic.kind === "lrv") group.add(sit(lunarRover(metal, dark)));
    else if (relic.kind === "lrr") group.add(sit(retroreflector(gold, metal)));
    else if (relic.kind === "surveyor") group.add(sit(surveyor(metal, gold, dark)));
    else group.add(sit(alsep(metal, gold)));
    const mark = relicLabel(`${relic.mission} · ${relic.name}`);
    mark.position.y = lift;
    group.add(mark);
    scene.add(group);
  }
  const loader = gltfLoader();
  loader.load("/models/apollo-lm.glb", (gltf) => {
    for (const slot of lmSlots) {
      const model = gltf.scene.clone(true);
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      model.updateMatrixWorld(true);
      const raw = new THREE.Box3().setFromObject(model);
      const size = raw.getSize(new THREE.Vector3());
      const span = Math.max(size.x, size.y, size.z, 0.01);
      model.scale.setScalar(5.6 / span);
      model.updateMatrixWorld(true);
      const fitted = new THREE.Box3().setFromObject(model);
      model.position.y -= fitted.min.y;
      dressLander(model);
      const standIn = slot.getObjectByName("stand-in");
      if (standIn) standIn.visible = false;
      slot.add(model);
    }
  });
}

function dressLander(model: THREE.Object3D) {
  const yellow = new THREE.Box3();
  const cabin = new THREE.Box3();
  let hasYellow = false;
  let hasCabin = false;
  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (!std || !std.color || std.userData.lmSkin) continue;
      if (std.map) {
        std.userData.lmSkin = 1;
        continue;
      }
      const c = std.color;
      const gold = c.r > 0.55 && c.g > 0.28 && c.g < 0.72 && c.b < 0.25;
      const light = c.r > 0.55 && c.g > 0.55 && c.b > 0.45 && Math.abs(c.r - c.b) < 0.2;
      const dark = c.r < 0.4 && c.g < 0.4 && c.b < 0.4;
      if (gold) {
        std.metalness = 0.62;
        std.roughness = 0.42;
        panelize(std);
      } else if (light) {
        std.metalness = 0.74;
        std.roughness = 0.3;
        panelize(std);
      } else if (dark) {
        std.metalness = 0.48;
        std.roughness = 0.46;
      }
      std.userData.lmSkin = 1;
    }
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    const size = box.getSize(new THREE.Vector3());
    if (Math.max(size.x, size.y, size.z) < 0.35) return;
    const mats2 = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const color = (mats2[0] as THREE.MeshStandardMaterial | undefined)?.color;
    if (!color || (mats2[0] as THREE.MeshStandardMaterial).map) return;
    const gold = color.r > 0.55 && color.g > 0.28 && color.g < 0.72 && color.b < 0.25;
    const light = color.r > 0.55 && color.g > 0.55 && color.b > 0.45 && Math.abs(color.r - color.b) < 0.2;
    if (gold) {
      yellow.union(box);
      hasYellow = true;
    } else if (light) {
      cabin.union(box);
      hasCabin = true;
    }
  });
  if (!hasYellow) return;
  model.updateMatrixWorld(true);
  const origin = new THREE.Vector3();
  model.getWorldPosition(origin);
  yellow.min.sub(origin);
  yellow.max.sub(origin);
  if (hasCabin) {
    cabin.min.sub(origin);
    cabin.max.sub(origin);
  }
  const pipes = new THREE.Group();
  const alum = new THREE.MeshStandardMaterial({ color: 0xd7dadf, metalness: 0.84, roughness: 0.26 });
  const cable = new THREE.MeshStandardMaterial({ color: 0x16181c, metalness: 0.28, roughness: 0.62 });
  const goldPipe = new THREE.MeshStandardMaterial({ color: 0xc6a25a, metalness: 0.7, roughness: 0.36 });
  const link = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, mat: THREE.Material) => {
    const a = new THREE.Vector3(ax, ay, az);
    const b = new THREE.Vector3(bx, by, bz);
    const delta = b.clone().sub(a);
    const len = Math.max(0.02, delta.length());
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 7), mat);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.multiplyScalar(1 / len));
    mesh.castShadow = true;
    pipes.add(mesh);
  };
  const yTop = yellow.max.y - 0.04;
  const yMid = yellow.min.y + (yellow.max.y - yellow.min.y) * 0.58;
  const pad = 0.025;
  const x0 = yellow.min.x - pad;
  const x1 = yellow.max.x + pad;
  const z0 = yellow.min.z - pad;
  const z1 = yellow.max.z + pad;
  for (const y of [yTop, yMid]) {
    link(x0, y, z0, x1, y, z0, 0.018, alum);
    link(x0, y, z1, x1, y, z1, 0.018, alum);
    link(x0, y, z0, x0, y, z1, 0.018, alum);
    link(x1, y, z0, x1, y, z1, 0.018, alum);
  }
  const y0 = yellow.min.y + 0.12;
  for (let i = 0; i < 4; i++) {
    const t = (i + 0.5) / 4;
    const z = z0 + (z1 - z0) * t;
    const x = x0 + (x1 - x0) * t;
    link(x0, y0, z, x0, yTop, z, 0.008, i % 2 ? cable : goldPipe);
    link(x1, y0, z, x1, yTop, z, 0.008, i % 2 ? goldPipe : cable);
    link(x, y0, z0, x, yTop, z0, 0.008, cable);
    link(x, y0, z1, x, yTop, z1, 0.008, cable);
  }
  if (hasCabin) {
    const foot = Math.max(cabin.min.y, yellow.max.y - 0.05);
    const cx0 = Math.max(cabin.min.x, yellow.min.x + 0.15);
    const cx1 = Math.min(cabin.max.x, yellow.max.x - 0.15);
    const cz0 = Math.max(cabin.min.z, yellow.min.z + 0.15);
    const cz1 = Math.min(cabin.max.z, yellow.max.z - 0.15);
    link(cx0, foot, cz0, cx1, foot, cz0, 0.016, alum);
    link(cx0, foot, cz1, cx1, foot, cz1, 0.016, alum);
    link(cx0, foot, cz0, cx0, foot, cz1, 0.016, alum);
    link(cx1, foot, cz0, cx1, foot, cz1, 0.016, alum);
    link((cx0 + cx1) / 2, foot, cz0, (cx0 + cx1) / 2, foot + 0.55, cz0 - 0.02, 0.012, cable);
    link(cx0, foot, (cz0 + cz1) / 2, cx0 - 0.02, foot + 0.7, (cz0 + cz1) / 2, 0.012, alum);
  }
  const undo = model.scale.x || 1;
  pipes.scale.setScalar(1 / undo);
  model.add(pipes);
}

function panelize(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLm;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvLm = worldPosition.xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLm;")
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
         vec3 p = vLm * 3.1;
         float line = min(min(abs(fract(p.x) - 0.5), abs(fract(p.y) - 0.5)), abs(fract(p.z) - 0.5));
         float seam = smoothstep(0.045, 0.0, line);
         float grain = fract(sin(dot(floor(p.xy + p.yz), vec2(127.1, 311.7))) * 43758.5);
         roughnessFactor = clamp(roughnessFactor + seam * 0.38 + (grain - 0.5) * 0.08, 0.08, 1.0);`,
      );
  };
  mat.customProgramCacheKey = () => "lm-panel";
  mat.needsUpdate = true;
}

function descentStage(foil: THREE.Material, metal: THREE.Material, dark: THREE.Material) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.15, 2.4), foil);
  body.position.y = 1.35;
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.55, 0.7, 12), dark);
  bell.position.y = 0.45;
  g.add(body, bell);
  for (const [x, z] of [[1.15, 1.15], [1.15, -1.15], [-1.15, 1.15], [-1.15, -1.15]] as const) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.5, 6), metal);
    leg.position.set(x, 0.7, z);
    leg.rotation.z = x > 0 ? 0.35 : -0.35;
    leg.rotation.x = z > 0 ? -0.25 : 0.25;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 8), metal);
    pad.position.set(x * 1.25, 0.04, z * 1.25);
    g.add(leg, pad);
  }
  return g;
}

function lunarRover(_metal: THREE.Material, _dark: THREE.Material) {
  const g = new THREE.Group();
  g.rotation.x = -Math.PI / 2;
  const rig = new THREE.Group();
  rig.scale.setScalar(LRV_SCALE);
  addLrvBody(rig, false);
  for (const [x, y] of [
    [0.95, 0.62],
    [0.95, -0.62],
    [-0.95, 0.62],
    [-0.95, -0.62],
  ] as const) {
    const hub = new THREE.Group();
    hub.position.set(x, y, 0.34);
    addWireWheel(hub, 0.37);
    rig.add(hub);
  }
  g.add(rig);
  return g;
}

function retroreflector(gold: THREE.Material, metal: THREE.Material) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, 0.58), metal);
  base.position.y = 0.16;
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.04, 0.5), gold);
  plate.position.set(0, 0.38, 0);
  plate.rotation.x = -0.55;
  g.add(base, plate);
  const cubeMat = new THREE.MeshStandardMaterial({ color: 0xe7c56a, metalness: 0.85, roughness: 0.18, emissive: 0x6a5420, emissiveIntensity: 0.25 });
  for (let ix = 0; ix < 4; ix++) {
    for (let iy = 0; iy < 3; iy++) {
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), cubeMat);
      cube.position.set(-0.18 + ix * 0.12, 0.46 + iy * 0.02, -0.12 + iy * 0.1);
      cube.rotation.x = -0.55;
      g.add(cube);
    }
  }
  return g;
}

function surveyor(metal: THREE.Material, gold: THREE.Material, dark: THREE.Material) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.42, 0.7), metal);
  body.position.y = 1.05;
  const cells = new THREE.MeshStandardMaterial({
    map: cellGrid(),
    color: 0xffffff,
    roughness: 0.4,
    metalness: 0.25,
    emissive: 0x0c2740,
    emissiveIntensity: 0.35,
  });
  const panel = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.025, 0.62), cells);
  panel.position.set(0, 1.48, 0);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.02, 0.04), gold);
  frame.position.set(0, 1.46, 0.3);
  const strutGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.28, 6);
  const leftStrut = new THREE.Mesh(strutGeo, metal);
  leftStrut.position.set(-0.28, 1.28, 0);
  const rightStrut = leftStrut.clone();
  rightStrut.position.x = 0.28;
  const dishMast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.32, 6), metal);
  dishMast.position.set(0.18, 1.38, 0.22);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2.2), gold);
  dish.position.set(0.18, 1.56, 0.22);
  const camMast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.36, 6), metal);
  camMast.position.set(-0.2, 1.4, -0.16);
  const cam = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.12), dark);
  cam.position.set(-0.2, 1.6, -0.08);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.16, 6), dark);
  neck.rotation.x = Math.PI / 2;
  neck.position.set(-0.2, 1.58, -0.12);
  g.add(body, panel, frame, leftStrut, rightStrut, dishMast, dish, camMast, cam, neck);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const hip = new THREE.Vector3(Math.cos(a) * 0.32, 0.86, Math.sin(a) * 0.32);
    const footPos = new THREE.Vector3(Math.cos(a) * 0.95, 0.04, Math.sin(a) * 0.95);
    const delta = footPos.clone().sub(hip);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, delta.length(), 6), dark);
    leg.position.copy(hip).add(footPos).multiplyScalar(0.5);
    leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize());
    const braceEnd = new THREE.Vector3(0, 0.78, 0);
    const mid = hip.clone().lerp(footPos, 0.45);
    const braceDelta = braceEnd.clone().sub(mid);
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, braceDelta.length(), 5), metal);
    brace.position.copy(mid).add(braceEnd).multiplyScalar(0.5);
    brace.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), braceDelta.clone().normalize());
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.045, 8), metal);
    foot.position.copy(footPos);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 8), metal);
    collar.position.copy(hip);
    g.add(leg, brace, foot, collar);
  }
  return g;
}

function alsep(metal: THREE.Material, gold: THREE.Material) {
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.32, 0.55), metal);
  box.position.y = 0.22;
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.42), gold);
  lid.position.set(0, 0.4, 0);
  const rtg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.36, 8), gold);
  rtg.position.set(0.72, 0.22, 0.15);
  const warm = new THREE.MeshStandardMaterial({ color: 0xff9a3c, emissive: 0xff6a1a, emissiveIntensity: 0.7 });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 8), warm);
  core.position.set(0.72, 0.42, 0.15);
  g.add(box, lid, rtg, core);
  for (let i = 0; i < 8; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.28, 0.08), gold);
    const a = (i / 8) * Math.PI * 2;
    fin.position.set(0.72 + Math.cos(a) * 0.18, 0.22, 0.15 + Math.sin(a) * 0.18);
    fin.lookAt(0.72, 0.22, 0.15);
    g.add(fin);
  }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.85, 6), metal);
  mast.position.set(-0.22, 0.82, 0);
  const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 8), metal);
  flange.position.set(-0.22, 0.41, 0);
  const antenna = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, 0.08), metal);
  antenna.position.set(-0.22, 1.26, 0);
  const link = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 6), gold);
  link.rotation.z = Math.PI / 2;
  link.position.set(0.56, 0.22, 0.08);
  const led = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xff4040, emissive: 0xff2020, emissiveIntensity: 1.2 }),
  );
  led.position.set(0.2, 0.42, 0.26);
  g.add(mast, flange, antenna, led, link);
  return g;
}

