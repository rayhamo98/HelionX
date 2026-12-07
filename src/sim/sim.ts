import { buildMissionXml } from "@/sim/buildXml";
import { parseProgram, type LabLang, type RoverCmd, type Who } from "@/sim/script";
import { hfieldHeight, FIELD_HALF } from "@/sim/moon";
import { CHALLENGES, challengeById } from "@/sim/challenges";
import { planRoute } from "@/sim/plan";
import { RELICS } from "@/sim/relics";
import { HELI_SURVEY, LANDING_PAD, ROCKS, ROVER_WAYPOINTS, type Xy } from "@/sim/terrain";

type Hazard = { name: string; x: number; y: number; r: number; warn: number; stop: number };

const HAZARDS: Hazard[] = (() => {
  const out: Hazard[] = [];
  for (const relic of RELICS) {
    if (relic.kind === "lrv" && Math.hypot(relic.x - 20, relic.y + 1) < 4) continue;
    const name = `${relic.mission} ${relic.name}`;
    const r =
      relic.kind === "surveyor" ? 0.85 : relic.kind === "lm" ? 1.55 : relic.kind === "alsep" ? 0.7 : relic.kind === "lrv" ? 1.25 : 0.35;
    out.push({ name, x: relic.x, y: relic.y, r, warn: 5, stop: 2 });
  }
  out.push({ name: "flag", x: 6.4, y: -4.2, r: 0.18, warn: 5, stop: 2 });
  return out;
})();

export type Pose = {
  x: number;
  y: number;
  z: number;
  qw: number;
  qx: number;
  qy: number;
  qz: number;
};

export type CraftTel = {
  mode: "AUTO" | "MANUAL" | "CODE";
  battery: number;
  solarW: number;
  drawW: number;
  speed: number;
  heading: number;
  altitude: number;
  distance: number;
  status: string;
};

export type Dynamics = {
  steerDeg: number;
  throttle: number;
  wpDist: number;
  herrDeg: number;
  thrustN: number;
  weightN: number;
  rpm: number;
  tiltDeg: number;
  mmrtgW: number;
  rockRange: number;
  rockBearing: number;
  rockSize: number;
  slip: number;
  slips: number[];
  wheelRpm: number;
  posX: number;
  posY: number;
  gradeDeg: number;
  pitchDeg: number;
  sensePitch: number;
  rollDeg: number;
  rockerDeg: number[];
  bogieDeg: number[];
  sinkCm: number[];
  loadN: number[];
  latG: number;
  shocks: number[];
  relicName: string;
  relicRange: number;
  relicBearing: number;
};

export type TrialKind = "rock" | "straight" | "grade" | "pivot" | "coast" | "manual";

export type TrialSample = {
  t: number;
  x: number;
  y: number;
  speed: number;
  pitch: number;
  roll: number;
  grade: number;
  slip: number;
  slips: number[];
  rocker: number[];
  bogie: number[];
  drawW: number;
  wheelW: number;
  batt: number;
  yaw: number;
  cmd: number;
};

export type TrialSummary = {
  duration: number;
  distance: number;
  peakPitch: number;
  peakRoll: number;
  meanSpeed: number;
  peakSlip: number;
  peakRocker: number;
  peakBogie: number;
  meanDraw: number;
  peakDraw: number;
  meanWheelW: number;
  peakWheelW: number;
  energyWh: number;
  whPerKm: number;
  battStart: number;
  battEnd: number;
};

export type TrialRecord = {
  id: string;
  kind: TrialKind;
  label: string;
  vehicle: "rover" | "lrv";
  at: string;
  setup: string;
  mu?: number;
  dir?: 1 | -1;
  samples: TrialSample[];
  summary: TrialSummary;
};

export type TaskStation = { n: number; x: number; y: number; hit: boolean };

export type TaskState = {
  id: number;
  name: string;
  score: number;
  total: number;
  won: boolean;
  armed: boolean;
  stations: TaskStation[];
};

export type HudSnapshot = {
  day: boolean;
  gravity: number;
  vehicle: "rover" | "lrv" | "heli";
  cam: CamMode;
  contactsOn: boolean;
  sound: boolean;
  sol: string;
  clock: string;
  message: string;
  log: string[];
  cmdLog: string[];
  plan: Xy[];
  trial: { on: boolean; kind: string; label: string; phase: string; t: number; n: number; seq: number; mark: number; limit: number };
  rover: CraftTel;
  heli: CraftTel;
  lrv: CraftTel;
  trailR: Xy[];
  trailH: Xy[];
  wp: number;
  phase: string;
  running: boolean;
  charging: boolean;
  roverCharging: boolean;
  lrvCharging: boolean;
  pace: "slow" | "cruise" | "climb";
  lamps: { front: boolean; side: boolean; rear: boolean };
  alert: string;
  code: { on: boolean; line: number; total: number; note: string };
  task: TaskState;
  dyn: Dynamics;
};

export type CamMode = "rover" | "heli" | "orbit" | "mast";
export type VehicleId = "rover" | "lrv" | "heli";

const POSE_NAMES = [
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
] as const;

const G = 1.62;
const HELI_MASS = 1.8;
const MMRTG_W = 110;
const ENERGY_SCALE = 3;
const SOL_SECONDS = 88775;
const CAMS: CamMode[] = ["rover", "orbit", "mast"];

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

function wrapPi(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function rot(w: number, x: number, y: number, z: number, vx: number, vy: number, vz: number) {
  const ix = y * vz - z * vy;
  const iy = z * vx - x * vz;
  const iz = x * vy - y * vx;
  const jx = y * iz - z * iy;
  const jy = z * ix - x * iz;
  const jz = x * iy - y * ix;
  return [vx + 2 * (w * ix + jx), vy + 2 * (w * iy + jy), vz + 2 * (w * iz + jz)] as const;
}

export class Input {
  keys = new Set<string>();
  private pressed = new Set<string>();
  qa: string[] | null = null;
  joyX = 0;
  joyY = 0;
  climb = 0;
  vehicle: VehicleId = "rover";
  roverMode: "AUTO" | "MANUAL" | "CODE" = "MANUAL";
  heliMode: "AUTO" | "MANUAL" = "AUTO";
  day = true;
  roverLamps = { front: false, side: false, rear: false };
  lrvLamps = { front: false, side: false, rear: false };
  cam: CamMode = "rover";
  contacts = false;
  running = false;
  sound = false;
  pace: "slow" | "cruise" | "climb" = "cruise";

  held(code: string) {
    if (this.qa) return this.qa.includes(code);
    return this.keys.has(code);
  }

  down(code: string, repeat: boolean) {
    if (repeat || this.keys.has(code)) return;
    this.keys.add(code);
    this.pressed.add(code);
  }

  up(code: string) {
    this.keys.delete(code);
  }

  clearHeld() {
    this.keys.clear();
  }

  consumePressed() {
    const p = this.pressed;
    this.pressed = new Set();
    return p;
  }
}

type MjModel = {
  nbody: number;
  geom_size?: Float64Array;
  geom_pos?: Float64Array;
  geom_friction?: Float64Array;
  jnt_dofadr?: Float64Array | number[];
  opt?: { gravity?: Float64Array };
  delete: () => void;
};
type MjData = {
  ctrl: Float64Array;
  qvel: Float64Array;
  xpos: Float64Array;
  xquat: Float64Array;
  xmat?: Float64Array;
  xfrc_applied: Float64Array;
  sensordata: Float64Array;
  qpos: Float64Array;
  ncon: number;
  time: number;
  contact: {
    size: () => number;
    get: (i: number) => { pos: ArrayLike<number>; geom1?: number; geom2?: number; delete?: () => void };
    delete?: () => void;
  };
  jnt: (name: string) => { qpos: Float64Array; qvel: Float64Array; delete?: () => void };
  delete: () => void;
};
type MujocoApi = {
  mj_step: (m: MjModel, d: MjData) => void;
  mj_contactForce?: (m: MjModel, d: MjData, i: number, out: Float64Array) => void;
  mj_name2id: (m: MjModel, type: number, name: string) => number;
  mjtObj: {
    mjOBJ_BODY: { value?: number } | number;
    mjOBJ_GEOM?: { value?: number } | number;
    mjOBJ_JOINT?: { value?: number } | number;
  };
  MjModel: { from_xml_string: (xml: string) => MjModel };
  MjData: new (m: MjModel) => MjData;
};

export type ContactPoint = { x: number; y: number; z: number };

export class MissionSim {
  readonly poses: Record<string, Pose> = {};
  readonly contacts: ContactPoint[] = [];
  yaw = 0;
  speed = 0;
  readonly rockCrush = new Float32Array(ROCKS.length);
  dbg = { steer: 0, throttle: 0, left: 0, right: 0, q: 0, qCmd: 0, mode: "" };
  private readonly bodyId: Record<string, number> = {};
  private readonly steerJ = [] as { qpos: Float64Array; qvel: Float64Array }[];
  private driveJ = [] as { qpos: Float64Array; qvel: Float64Array }[];
  private lrvSteerJ = [] as { qpos: Float64Array; qvel: Float64Array }[];
  private lrvDriveJ = [] as { qpos: Float64Array; qvel: Float64Array }[];
  private bogieJ = [] as { qpos: Float64Array; qvel: Float64Array }[];
  private rockerJ = [] as { qpos: Float64Array; qvel: Float64Array }[];
  private lrvDof = 20;
  private roverFree: { qpos: Float64Array; qvel: Float64Array } | null = null;
  private lrvFree: { qpos: Float64Array; qvel: Float64Array } | null = null;
  private edgeNote = { rover: false, lrv: false };
  private roverCoasting = false;
  private lrvCoasting = false;
  private lrvSteer = [0, 0];
  private lrvOrder: "hold" | "follow" = "hold";
  private lrvStatus = "Holding by the flag.";
  private lrvWh = 250;
  private lrvCap = 420;
  private solarL = 0;
  private drawL = 8;
  private lrvSpeed = 0;
  private lrvYaw = 0;
  private lrvDist = 0;
  private lrvGrade = 0;
  private readonly rockGeom: { id: number; x: number; y: number; z0: number; rz: number; r: number }[] = [];
  private steer = [0, 0, 0, 0];
  private roverWh = 208;
  private heliWh = 48;
  private readonly roverCap = 400;
  private readonly heliCap = 70;
  private roverDist = 0;
  private heliDist = 0;
  private wp = 0;
  private phase: "pad" | "takeoff" | "survey" | "return" | "land" = "pad";
  private phaseT = 0;
  private surveyI = 0;
  private heliHoldZ = 0.45;
  private heliManualLatch = false;
  private solSeconds = 11 * 3600 + 42 * 60;
  private trailR: Xy[] = [];
  private trailH: Xy[] = [];
  private trailAcc = 0;
  private message = "Nominal. Lunar release not armed.";
  private log: string[] = ["MuJoCo 3.16 · g = 1.62 m/s² · M2020 URDF mobility."];
  private cmdLog: string[] = [];
  private restClear = 0.02;
  private planned: Xy[] = [];
  private planI = 0;
  private planFor = -1;
  private wheelSlips = [0, 0, 0, 0, 0, 0];
  private trial = {
    on: false,
    kind: "manual" as TrialKind,
    phase: "run" as "arm" | "settle" | "run",
    t: 0,
    acc: 0,
    vehicle: "rover" as "rover" | "lrv",
    label: "",
    setup: "",
    samples: [] as TrialSample[],
    x0: 0,
    y0: 0,
    yaw0: 0,
    dir: 1,
    mu: 0.95,
    v: 0.4,
    limit: 15,
    quiet: 0,
    goalX: 0,
    goalY: 0,
  };
  private pendingTrial: TrialRecord | null = null;
  private trialSeq = 0;
  private trialMark = 0;
  private sensePitch = 0;
  private wpDist = 0;
  private herr = 0;
  private heliThrust = 0;
  private heliRpm = 0;
  private heliTilt = 0;
  private steps = 0;
  private hudAcc = 0;
  private contactAcc = 0;
  private gpSteer = 0;
  private gpThrottle = 0;
  private gpClimb = 0;
  hud: HudSnapshot;

  constructor(
    private readonly mujoco: MujocoApi,
    private readonly model: MjModel,
    private readonly data: MjData,
    readonly input: Input,
  ) {
    const obj = this.mujoco.mjtObj.mjOBJ_BODY;
    const bodyType = typeof obj === "number" ? obj : Number(obj.value ?? 1);
    for (const name of POSE_NAMES) {
      this.bodyId[name] = this.mujoco.mj_name2id(this.model, bodyType, name);
      this.poses[name] = { x: 0, y: 0, z: 0, qw: 1, qx: 0, qy: 0, qz: 0 };
    }
    for (const n of ["str_fl", "str_fr", "str_rl", "str_rr"]) this.steerJ.push(this.data.jnt(n));
    this.driveJ = ["drv_fl", "drv_fr", "drv_ml", "drv_mr", "drv_rl", "drv_rr"].map((n) => this.data.jnt(n));
    this.lrvSteerJ = ["lrv_str_fl", "lrv_str_fr"].map((n) => this.data.jnt(n));
    this.lrvDriveJ = ["lrv_drv_fl", "lrv_drv_fr", "lrv_drv_rl", "lrv_drv_rr"].map((n) => this.data.jnt(n));
    this.bogieJ = ["bog_l", "bog_r"].map((n) => this.data.jnt(n));
    this.rockerJ = ["rock_l", "rock_r"].map((n) => this.data.jnt(n));
    const jType = this.mujoco.mjtObj.mjOBJ_JOINT;
    const jointType = typeof jType === "number" ? jType : Number(jType?.value ?? 3);
    const freeId = this.mujoco.mj_name2id(this.model, jointType, "lrv_free");
    const adr = this.model.jnt_dofadr as { [i: number]: number; get?: (i: number) => number } | undefined;
    const raw = adr ? Number(adr[freeId] ?? adr.get?.(freeId)) : 20;
    this.lrvDof = Number.isFinite(raw) && raw >= 6 ? raw : 20;
    this.roverFree = this.data.jnt("rover_free");
    this.lrvFree = this.data.jnt("lrv_free");
    const gobj = this.mujoco.mjtObj.mjOBJ_GEOM;
    const geomType = typeof gobj === "number" ? gobj : Number(gobj?.value ?? 5);
    const size = this.model.geom_size;
    const pos = this.model.geom_pos;
    if (size && pos) {
      for (let i = 0; i < ROCKS.length; i++) {
        const id = this.mujoco.mj_name2id(this.model, geomType, `rock_${i}`);
        if (id < 0) continue;
        const rock = ROCKS[i];
        this.rockGeom.push({
          id,
          x: rock.x,
          y: rock.y,
          z0: pos[id * 3 + 2],
          rz: size[id * 3 + 2],
          r: Math.max(rock.sx, rock.sy, rock.sz),
        });
      }
    }
    for (const name of ["whl_fl", "whl_fr", "whl_ml", "whl_mr", "whl_rl", "whl_rr", "lrv_g_fl", "lrv_g_fr", "lrv_g_rl", "lrv_g_rr"]) {
      const id = this.mujoco.mj_name2id(this.model, geomType, name);
      if (id >= 0) this.wheelGeom.push(id);
    }
    this.hud = this.snapshot();
  }

  qaSteps() {
    return this.steps;
  }

  settle() {
    this.data.ctrl.fill(0);
    for (let i = 0; i < 240; i++) this.mujoco.mj_step(this.model, this.data);
    this.capturePoses();
    const q = this.roverFree?.qpos;
    if (q && q.length >= 3) this.restClear = q[2] - hfieldHeight(q[0], q[1]);
    const z = this.data.sensordata[21];
    this.heliHoldZ = Math.max(0.4, z);
    this.note("Vehicles on the deck. Autonomy armed.");
  }

  /** Fixed-step the world. `frameDt` is seconds since the last animation frame. */
  frame(frameDt: number) {
    this.pollGamepad();
    this.applyEdges();
    const h = 0.008;
    let acc = Math.min(frameDt, 0.05);
    let n = 0;
    while (acc >= h && n < 12) {
      this.substep(h);
      acc -= h;
      n++;
    }
    this.capturePoses();
    this.contactAcc += frameDt;
    if (this.input.contacts && this.contactAcc > 0.12) {
      this.contactAcc = 0;
      this.readContacts();
    } else if (!this.input.contacts && this.contacts.length) {
      this.contacts.length = 0;
    }
    this.hudAcc += frameDt;
    if (this.hudAcc > 0.1) {
      this.hudAcc = 0;
      this.hud = this.snapshot();
    }
  }

  private applyEdges() {
    const p = this.input.consumePressed();
    const tap = (code: string) => p.has(code) && !this.input.qa;
    if (tap("Space")) {
      if (this.input.vehicle === "lrv") {
        this.lrvOrder = this.lrvOrder === "follow" ? "hold" : "follow";
        this.note(this.lrvOrder === "follow" ? "Lunar rover following." : "Lunar rover holding.");
      } else if (this.input.roverMode === "CODE") {
        this.clearScript();
        this.input.roverMode = "MANUAL";
        this.note("Sequence stopped. Manual drive.");
      }
    }
    if (tap("KeyN")) {
      this.input.day = !this.input.day;
      const pack = this.input.vehicle === "lrv" ? this.input.lrvLamps : this.input.roverLamps;
      const night = !this.input.day;
      pack.front = night;
      pack.side = night;
      pack.rear = night;
      this.note(
        this.input.day
          ? "Daylight. This vehicle's lights are off."
          : this.input.vehicle === "lrv"
            ? "Night. Lunar rover lights on. Perseverance keeps its own."
            : "Night. Perseverance lights on. The lunar rover keeps its own.",
      );
    }
    if (tap("KeyC")) {
      const i = CAMS.indexOf(this.input.cam);
      this.input.cam = CAMS[(i + 1) % CAMS.length];
    }
    if (tap("Digit1")) this.input.vehicle = "rover";
    if (tap("KeyL")) {
      this.input.vehicle = this.input.vehicle === "lrv" ? "rover" : "lrv";
      this.note(this.input.vehicle === "lrv" ? "Driving the lunar rover." : "Driving Perseverance.");
    }
    if (tap("KeyK")) this.input.contacts = !this.input.contacts;
    if (tap("KeyM")) this.input.sound = !this.input.sound;
  }

  private pollGamepad() {
    const pads = typeof navigator === "undefined" ? [] : navigator.getGamepads?.() ?? [];
    const gp = pads[0];
    if (!gp) {
      this.gpSteer = 0;
      this.gpThrottle = 0;
      this.gpClimb = 0;
      return;
    }
    const ax = gp.axes[0] ?? 0;
    const ay = gp.axes[1] ?? 0;
    this.gpSteer = Math.abs(ax) > 0.18 ? -ax : 0;
    this.gpThrottle = Math.abs(ay) > 0.18 ? -ay : 0;
    this.gpClimb = (gp.buttons[7]?.value ?? 0) - (gp.buttons[6]?.value ?? 0);
  }

  private axis() {
    let steer = this.gpSteer;
    let throttle = this.gpThrottle;
    if (this.input.held("KeyA") || this.input.held("ArrowLeft")) steer += 1;
    if (this.input.held("KeyD") || this.input.held("ArrowRight")) steer -= 1;
    if (this.input.held("KeyW") || this.input.held("ArrowUp")) throttle += 1;
    if (this.input.held("KeyS") || this.input.held("ArrowDown")) throttle -= 1;
    if (Math.abs(this.input.joyX) > 0.06) steer += -this.input.joyX;
    if (Math.abs(this.input.joyY) > 0.06) throttle += this.input.joyY;
    return { steer: clamp(steer, -1, 1), throttle: clamp(throttle, -1, 1) };
  }

  private substep(dt: number) {
    const s = this.data.sensordata;
    const axis = this.axis();
    const live = this.input.running || this.input.qa !== null;
    this.tickTrial(dt);
    if (live && (Math.abs(axis.steer) > 0.08 || Math.abs(axis.throttle) > 0.08)) {
      const busy = this.motion.who;
      if (this.input.vehicle === "rover" && busy === "rover") {
        this.clearScript();
        this.input.roverMode = "MANUAL";
        this.note("Stick moved. Perseverance sequence cancelled.");
      } else if (this.input.vehicle === "lrv" && busy === "lrv") {
        this.clearScript();
        if (this.input.roverMode === "CODE") this.input.roverMode = "MANUAL";
        this.note("Stick moved. Lunar rover sequence cancelled.");
      } else if (this.input.vehicle === "rover" && this.input.roverMode === "AUTO") {
        this.input.roverMode = "MANUAL";
        this.note("Rover manual override.");
      }
    }
    this.advanceScript(dt);
    this.driveRover(dt, s, this.input.vehicle === "lrv" ? { steer: 0, throttle: 0 } : axis, live);
    this.driveLrv(dt, this.input.vehicle === "lrv" ? axis : { steer: 0, throttle: 0 }, live);
    this.power(dt, s, axis);
    this.solSeconds += dt * 24;
    this.trailAcc += dt;
    if (this.trailAcc > 0.28) {
      this.trailAcc = 0;
      this.pushTrail(this.trailR, s[0], s[1]);
    }
    this.keepUpright();
    const qv = this.data.qvel;
    const rvx = qv[0] ?? 0;
    const rvy = qv[1] ?? 0;
    const ld = this.lrvDof;
    const lvx = qv[ld] ?? 0;
    const lvy = qv[ld + 1] ?? 0;
    this.mujoco.mj_step(this.model, this.data);
    this.keepApart();
    this.fence(this.roverFree, 0, "rover");
    this.fence(this.lrvFree, this.lrvDof, "lrv");
    const rx = this.data.xpos[this.bodyId.rover * 3];
    const ry = this.data.xpos[this.bodyId.rover * 3 + 1];
    const lrvId = this.bodyId.lrv;
    if (this.roverCoasting && !(this.trial.on && this.trial.kind === "coast" && this.trial.phase === "run")) this.easeCoast(0, rx, ry, rvx, rvy, dt, 0.252, this.driveJ, this.yaw);
    if (this.lrvCoasting) this.easeCoast(ld, this.data.xpos[lrvId * 3], this.data.xpos[lrvId * 3 + 1], lvx, lvy, dt, 0.32, this.lrvDriveJ, this.lrvYaw);
    this.composeAlert();
    this.steps += 1;
    const att = this.attitude();
    this.sensePitch += (att.pitch + Math.sin(this.steps * 0.17) * 0.7 - this.sensePitch) * 0.2;
  }

  private keepApart() {
    const rid = this.bodyId.rover;
    const lid = this.bodyId.lrv;
    if (!rid || !lid) return;
    const rx = this.data.xpos[rid * 3];
    const ry = this.data.xpos[rid * 3 + 1];
    const lx = this.data.xpos[lid * 3];
    const ly = this.data.xpos[lid * 3 + 1];
    const dx = rx - lx;
    const dy = ry - ly;
    const dist = Math.hypot(dx, dy) || 0.001;
    const min = this.lrvOrder === "follow" ? 4.8 : 3.5;
    if (dist >= min) return;
    const nx = dx / dist;
    const ny = dy / dist;
    const push = (min - dist) * 0.55;
    const qv = this.data.qvel;
    const ld = this.lrvDof;
    qv[0] += nx * push;
    qv[1] += ny * push;
    qv[ld] -= nx * push;
    qv[ld + 1] -= ny * push;
    if (this.coding) this.motion.throttle = 0;
  }

  private fence(jnt: { qpos: Float64Array; qvel: Float64Array } | null, dof: number, who: "rover" | "lrv") {
    if (!jnt) return;
    const limit = FIELD_HALF - 2.5;
    const q = jnt.qpos;
    const x = q[0] ?? 0;
    const y = q[1] ?? 0;
    let nx = x;
    let ny = y;
    if (x > limit) nx = limit;
    else if (x < -limit) nx = -limit;
    if (y > limit) ny = limit;
    else if (y < -limit) ny = -limit;
    const hit = nx !== x || ny !== y;
    if (!hit) {
      this.edgeNote[who] = false;
      return;
    }
    q[0] = nx;
    q[1] = ny;
    const qv = this.data.qvel;
    if (nx !== x) qv[dof] = x > 0 ? Math.min(0, qv[dof] ?? 0) : Math.max(0, qv[dof] ?? 0);
    if (ny !== y) qv[dof + 1] = y > 0 ? Math.min(0, qv[dof + 1] ?? 0) : Math.max(0, qv[dof + 1] ?? 0);
    if (!this.edgeNote[who]) {
      this.edgeNote[who] = true;
      this.note("Turn around. You can't go further.");
    }
  }

  private keepUpright() {
    const qv = this.data.qvel;
    const soften = (i: number) => {
      const w = qv[i] ?? 0;
      if (Math.abs(w) > 1.15) qv[i] = w * 0.9;
    };
    soften(3);
    soften(4);
    const ld = this.lrvDof;
    if (ld > 4) {
      soften(ld + 3);
      soften(ld + 4);
    }
    for (const j of this.bogieJ) {
      const q = j.qpos[0] ?? 0;
      let v = (j.qvel[0] ?? 0) * 0.78;
      v -= q * 1.2;
      j.qvel[0] = v;
    }
  }

  private pressRocks(dt: number) {
    const size = this.model.geom_size;
    const pos = this.model.geom_pos;
    if (!size || !pos || this.rockGeom.length === 0) return;
    const wheels = ["wheel_fl", "wheel_fr", "wheel_ml", "wheel_mr", "wheel_rl", "wheel_rr"];
    const wx: number[] = [];
    const wy: number[] = [];
    for (const name of wheels) {
      const id = this.bodyId[name];
      wx.push(this.data.xpos[id * 3]);
      wy.push(this.data.xpos[id * 3 + 1]);
    }
    const rx = this.data.xpos[this.bodyId.rover * 3];
    const ry = this.data.xpos[this.bodyId.rover * 3 + 1];
    for (let i = 0; i < this.rockGeom.length; i++) {
      const g = this.rockGeom[i];
      if ((g.x - rx) ** 2 + (g.y - ry) ** 2 > 64) continue;
      let near = 99;
      for (let w = 0; w < wx.length; w++) {
        const d = Math.hypot(wx[w] - g.x, wy[w] - g.y);
        if (d < near) near = d;
      }
      if (near < g.r * 0.75 && g.r < 0.22) {
        this.rockCrush[i] = Math.min(1, this.rockCrush[i] + dt * 0.35);
      }
      const c = this.rockCrush[i];
      if (c <= 0) continue;
      size[g.id * 3 + 2] = Math.max(0.02, g.rz * (1 - 0.84 * c));
      pos[g.id * 3 + 2] = g.z0 - g.rz * c;
    }
  }

  private driveRover(dt: number, s: Float64Array, axis: { steer: number; throttle: number }, live: boolean) {
    this.dbg.q = this.steerJ[0] ? this.steerJ[0].qpos[0] : -1;
    const px = s[0];
    const py = s[1];
    const vx = s[3];
    const vy = s[4];
    const fx = s[13];
    const fy = s[14];
    const heading = Math.atan2(fy, fx);
    this.yaw = heading;
    this.speed = Math.hypot(vx, vy);
    this.roverDist += this.speed * dt;

    let steerCmd = 0;
    let throttle = 0;
    let pivot = false;
    let status = "Holding.";
    const scripted = this.trial.on && this.trial.kind !== "manual";
    const scriptBusy = this.script !== null && this.scriptI < this.script.length;
    if (scripted) {
      this.roverCharging = false;
      const cmd = this.trialDrive();
      steerCmd = cmd.steer;
      throttle = cmd.throttle;
      pivot = cmd.pivot;
      status = this.trial.phase === "arm"
        ? `${this.trial.label}. Starts in ${Math.max(0, 3 - this.trial.t).toFixed(0)} s.`
        : this.trial.kind === "straight"
          ? `Heading hold. ${this.speed.toFixed(3)} m/s. ${this.trial.t.toFixed(1)} s.`
          : this.trial.kind === "grade"
            ? `Rim climb. ${this.speed.toFixed(3)} m/s. ${this.trial.t.toFixed(1)} s.`
            : this.trial.kind === "pivot"
              ? `Turn in place. ${this.trial.t.toFixed(1)} s.`
              : this.trial.kind === "coast"
                ? this.trial.t < this.trial.limit * 0.5
                  ? `Powered roll. ${this.speed.toFixed(3)} m/s. ${this.trial.t.toFixed(1)} s.`
                  : `Throttle cut. Coasting. ${this.speed.toFixed(3)} m/s. ${this.trial.t.toFixed(1)} s.`
                : `${this.trial.label}. ${this.speed.toFixed(3)} m/s. ${this.trial.t.toFixed(1)} s`;
    } else if (!live) {
      status = "Pre-release hold.";
    } else if (this.motion.who === "rover") {
      steerCmd = this.motion.steer;
      throttle = this.motion.throttle;
      pivot = this.motion.pivot;
      status = this.motion.status;
    } else if (scriptBusy) {
      status = "Holding. The sequence is on the lunar rover.";
    } else if (this.input.roverMode === "CODE") {
      status = this.scriptNote || "Sequence complete. Holding.";
    } else if (this.input.vehicle === "lrv") {
      status = "Holding while the lunar rover is driven.";
    } else {
      const handsOff = Math.abs(axis.throttle) < 0.08 && Math.abs(axis.steer) < 0.08;
      if (handsOff) {
        status = this.speed > 0.08 ? "Coasting." : "Stopped.";
      } else {
        steerCmd = axis.steer;
        throttle = axis.throttle;
        status = "Manual drive.";
      }
    }

    const trialPhys = this.trial.on && this.trial.phase === "run" && this.trial.kind !== "manual";
    const pace = this.input.pace;
    const paceCmd = pace === "slow" ? 0.55 : pace === "climb" ? 1 : 0.9;
    if (!trialPhys) throttle *= paceCmd;

    const juice = this.roverWh <= 0 ? 0 : this.roverWh < this.roverCap * 0.05 ? 0.4 : 1;
    if (!trialPhys) throttle *= juice;
    const prox = this.guard(px, py, heading, vx, vy, throttle, 1.15, 0);
    if (!trialPhys) throttle = prox.throttle;
    if (prox.text) status = prox.text;
    this.roverProx = prox.text;
    const targets = [steerCmd * 0.48, steerCmd * 0.48, -steerCmd * 0.32, -steerCmd * 0.32];
    const maxStep = 4.2 * dt;
    for (let i = 0; i < 4; i++) {
      const d = clamp(targets[i] - this.steer[i], -maxStep, maxStep);
      this.steer[i] += d;
      this.steerJ[i].qpos[0] = this.steer[i];
      this.steerJ[i].qvel[0] = dt > 1e-4 ? d / dt : 0;
    }
    const mix = pivot ? 0.55 : 0.08;
    const left = pivot ? -steerCmd : clamp(throttle - steerCmd * mix, -1, 1);
    const right = pivot ? steerCmd : clamp(throttle + steerCmd * mix, -1, 1);
    const ctrl = this.data.ctrl;
    if (trialPhys) {
      const fxh = Math.cos(heading);
      const fyh = Math.sin(heading);
      const along = vx * fxh + vy * fyh;
      if (pivot) {
        const spin = clamp(steerCmd, -1, 1) * clamp((Math.abs(this.trial.v) || 0.4) / 0.4, 0.4, 1);
        ctrl[0] = ctrl[2] = ctrl[4] = -spin;
        ctrl[1] = ctrl[3] = ctrl[5] = spin;
      } else if (Math.abs(throttle) < 0.02) {
        for (let i = 0; i < 6; i++) ctrl[i] = 0;
      } else {
        const target = Math.max(0.04, Math.abs(this.trial.v) || 0.4);
        const err = throttle * target - along;
        let push = clamp(err / Math.max(0.04, target * 0.45), -1, 1);
        if (Math.abs(along) < target * 0.55) {
          const floor = clamp(0.28 + target * 0.45, 0.28, 0.85);
          if (Math.abs(push) < floor) push = Math.sign(throttle) * floor;
        }
        const l = clamp(push - steerCmd * 0.2, -1, 1);
        const r = clamp(push + steerCmd * 0.2, -1, 1);
        ctrl[0] = ctrl[2] = ctrl[4] = l;
        ctrl[1] = ctrl[3] = ctrl[5] = r;
      }
    } else {
      const pace = this.input.pace;
      const paceCap = pace === "slow" ? 0.2 : pace === "climb" ? 1 : 0.6;
      const paceTorque = pace === "slow" ? 0.75 : 1;
      ctrl[0] = left;
      ctrl[2] = left;
      ctrl[4] = left;
      ctrl[1] = right;
      ctrl[3] = right;
      ctrl[5] = right;
      const fade = this.speed > paceCap * 0.92 && Math.abs(throttle) > 0.02 ? clamp((paceCap - this.speed) / (paceCap * 0.08), 0, 1) : 1;
      const torque = paceTorque * juice * fade;
      ctrl[0] *= torque;
      ctrl[1] *= torque;
      ctrl[2] *= torque;
      ctrl[3] *= torque;
      ctrl[4] *= torque;
      ctrl[5] *= torque;
    }

    const id = this.bodyId.rover;
    const base = id * 6;
    const xfrc = this.data.xfrc_applied;
    xfrc[base] = 0;
    xfrc[base + 1] = 0;
    xfrc[base + 2] = 0;
    xfrc[base + 3] = 0;
    xfrc[base + 4] = 0;
    xfrc[base + 5] = 0;
    if (live && pivot && !trialPhys) {
      const yawRate = this.data.qvel[5] ?? 0;
      const yawTarget = steerCmd * 0.35;
      xfrc[base + 5] = clamp((yawTarget - yawRate) * 260, -320, 320) * juice;
    } else if (live && !this.trial.on && Math.abs(throttle) < 0.04 && this.speed < 0.4) {
      xfrc[base] = -(this.data.qvel[0] ?? 0) * 1600;
      xfrc[base + 1] = -(this.data.qvel[1] ?? 0) * 1600;
      xfrc[base + 3] = -(this.data.qvel[3] ?? 0) * 320;
      xfrc[base + 4] = -(this.data.qvel[4] ?? 0) * 320;
      xfrc[base + 5] = -(this.data.qvel[5] ?? 0) * 160;
    }
    let omega = 0;
    const slips = this.driveJ.map((j) => {
      const w = Math.abs(j.qvel[0] ?? 0);
      omega += w;
      const vWheel = w * 0.252;
      return vWheel > 0.05 ? clamp(1 - this.speed / vWheel, -0.5, 1) : 0;
    });
    this.wheelSlips = slips.length === 6 ? slips : [0, 0, 0, 0, 0, 0];
    this.wheelRpm = this.driveJ.length ? ((omega / this.driveJ.length) * 60) / (2 * Math.PI) : 0;
    const vWheel = (omega / Math.max(1, this.driveJ.length)) * 0.252;
    this.slip = vWheel > 0.05 ? clamp(1 - this.speed / vWheel, -0.5, 1) : 0;
    this.wpDist = Math.hypot(ROVER_WAYPOINTS[this.wp].x - px, ROVER_WAYPOINTS[this.wp].y - py);
    const desired = Math.atan2(ROVER_WAYPOINTS[this.wp].y - py, ROVER_WAYPOINTS[this.wp].x - px);
    this.herr = wrapPi(desired - heading);
    this.trackX = px;
    this.trackY = py;
    const rise = hfieldHeight(px + Math.cos(heading) * 2.4, py + Math.sin(heading) * 2.4) - hfieldHeight(px, py);
    this.gradeDeg = (Math.atan2(rise, 2.4) * 180) / Math.PI;
    this.scoreStations(px, py);
    if (this.script && this.scriptI >= this.script.length) this.coding = false;
    this.roverStatus = status;
    this.roverThrottle = Math.abs(throttle);
    this.roverSteer = Math.abs(steerCmd);
    this.holdLine(0, heading, steerCmd, throttle, pivot);
    this.roverCoasting =
      live &&
      Math.abs(throttle) < 0.02 &&
      Math.abs(steerCmd) < 0.02 &&
      !pivot;
    this.dbg.steer = steerCmd;
    this.dbg.throttle = throttle;
    this.dbg.left = left;
    this.dbg.right = right;
    this.dbg.qCmd = this.steer[0];
    this.dbg.mode = `zR=${s[2].toFixed(2)}`;
  }

  private holdLine(dof: number, heading: number, steerCmd: number, throttle: number, pivot: boolean) {
    if (pivot || Math.abs(steerCmd) > 0.05 || Math.abs(throttle) < 0.04) return;
    const qv = this.data.qvel;
    const yaw = qv[dof + 5] ?? 0;
    qv[dof + 5] = yaw * 0.72;
    const vx = qv[dof] ?? 0;
    const vy = qv[dof + 1] ?? 0;
    const fx = Math.cos(heading);
    const fy = Math.sin(heading);
    const along = vx * fx + vy * fy;
    qv[dof] = fx * along + (vx - fx * along) * 0.4;
    qv[dof + 1] = fy * along + (vy - fy * along) * 0.4;
  }

  private roverStatus = "Holding.";
  private script: RoverCmd[] | null = null;
  private scriptI = 0;
  private scriptThrottle = 0.55;
  private scriptNote = "";
  private cmdMark: { x: number; y: number; yaw: number; wait: number; stuck: number } | null = null;
  private replanAt = 0;
  private lrvSeen = { x: 0, y: 0 };
  private yielding = false;
  private recover: { phase: "" | "back" | "turn"; until: number; side: number; yaw0: number; tries: number } = {
    phase: "",
    until: 0,
    side: 1,
    yaw0: 0,
    tries: 0,
  };
  private motion: { who: Who | null; steer: number; throttle: number; pivot: boolean; status: string } = {
    who: null,
    steer: 0,
    throttle: 0,
    pivot: false,
    status: "",
  };
  private alert = "";
  private roverProx = "";
  private lrvProx = "";
  private proxNoted = "";
  private roverThrottle = 0;
  private roverSteer = 0;
  private heliStatus = "Cold.";
  private heliDraw = 40;

  armChallenge(id: number, fresh = false) {
    const task = challengeById(id);
    if (!task) return `No challenge ${id}. Use 1 to 9.`;
    if (fresh || this.taskId !== task.id) this.taskHit = new Set();
    this.taskId = task.id;
    this.challengeOn = true;
    this.note(`Challenge ${task.id} running from code. ${task.stations.length} points.`);
    return null;
  }

  private safePoint(x: number, y: number) {
    let px = x;
    let py = y;
    for (let n = 0; n < 4; n++) {
      let moved = false;
      for (const h of HAZARDS) {
        const dx = px - h.x;
        const dy = py - h.y;
        const dist = Math.hypot(dx, dy);
        const need = h.r + 3.15;
        if (dist >= need) continue;
        const scale = need / (dist || 1);
        px = h.x + (dist < 0.05 ? need : dx * scale);
        py = h.y + (dist < 0.05 ? 0 : dy * scale);
        moved = true;
      }
      if (!moved) break;
    }
    return { x: px, y: py };
  }

  private otherRover() {
    const lid = this.bodyId.lrv;
    if (!lid) return null;
    return { x: this.data.xpos[lid * 3], y: this.data.xpos[lid * 3 + 1] };
  }

  private avoidBlocks() {
    const blocks = HAZARDS.map((h) => ({ x: h.x, y: h.y, r: h.r + 5 }));
    const other = this.otherRover();
    if (other) blocks.push({ x: other.x, y: other.y, r: 7.2 });
    return blocks;
  }

  /** Try the goal, then eight approaches, and keep the shortest path that still ends on the pole. */
  private planClear(from: Xy, goal: Xy) {
    const blocks = this.avoidBlocks();
    const direct = planRoute(from, goal, blocks);
    if (!("error" in direct)) return direct;
    let best: { path: Xy[]; explored: number } | null = null;
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const via = { x: goal.x + Math.cos(ang) * 9, y: goal.y + Math.sin(ang) * 9 };
      const leg = planRoute(from, via, blocks);
      if ("error" in leg) continue;
      const last = planRoute(via, goal, blocks);
      if ("error" in last) continue;
      const path = [...leg.path, ...last.path.slice(1)];
      if (!best || path.length < best.path.length) best = { path, explored: leg.explored + last.explored };
    }
    return best ?? direct;
  }

  private pathUnsafe(px: number, py: number) {
    if (this.planned.length < 2) return true;
    const blocks = this.avoidBlocks();
    const next = this.planned[Math.min(this.planI, this.planned.length - 1)];
    const after = this.planned[Math.min(this.planI + 1, this.planned.length - 1)];
    return this.lineBlocked(px, py, next.x, next.y, blocks) !== null || this.lineBlocked(next.x, next.y, after.x, after.y, blocks) !== null;
  }

  private openSide(px: number, py: number, heading: number) {
    let best = 1;
    let bestClear = -1e9;
    for (const sign of [1, -1]) {
      const ang = heading + sign * 1.15;
      const x = px + Math.cos(ang) * 4;
      const y = py + Math.sin(ang) * 4;
      let clear = 80;
      for (const h of this.avoidBlocks()) clear = Math.min(clear, Math.hypot(h.x - x, h.y - y) - h.r);
      if (clear > bestClear) {
        bestClear = clear;
        best = sign;
      }
    }
    return best;
  }

  private nearestRoom(px: number, py: number) {
    let room = 80;
    for (const b of this.avoidBlocks()) room = Math.min(room, Math.hypot(b.x - px, b.y - py) - b.r);
    return room;
  }

  private blockers(px: number, py: number) {
    const out: { x: number; y: number; r: number }[] = [];
    for (const h of HAZARDS) out.push({ x: h.x, y: h.y, r: h.r + 3.15 });
    const rid = this.bodyId.rover;
    const lid = this.bodyId.lrv;
    if (rid) out.push({ x: this.data.xpos[rid * 3], y: this.data.xpos[rid * 3 + 1], r: 2.4 });
    if (lid) out.push({ x: this.data.xpos[lid * 3], y: this.data.xpos[lid * 3 + 1], r: 2.6 });
    return out.filter((c) => Math.hypot(c.x - px, c.y - py) > 1.4);
  }

  private lineBlocked(ax: number, ay: number, bx: number, by: number, circles: { x: number; y: number; r: number }[]) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-6) return null;
    let best: { x: number; y: number; r: number; t: number } | null = null;
    for (const c of circles) {
      const fx = ax - c.x;
      const fy = ay - c.y;
      const b = 2 * (fx * dx + fy * dy);
      const disc = b * b - 4 * len2 * (fx * fx + fy * fy - c.r * c.r);
      if (disc < 0) continue;
      const root = Math.sqrt(disc);
      const t1 = (-b - root) / (2 * len2);
      const t2 = (-b + root) / (2 * len2);
      const t = t1 >= 0 && t1 <= 1 ? t1 : t2 >= 0 && t2 <= 1 ? t2 : -1;
      if (t < 0) continue;
      if (!best || t < best.t) best = { ...c, t };
    }
    return best;
  }

  private steerAround(px: number, py: number, gx: number, gy: number) {
    const circles = this.blockers(px, py);
    const hit = this.lineBlocked(px, py, gx, gy, circles);
    if (!hit) return Math.atan2(gy - py, gx - px);
    const dx = px - hit.x;
    const dy = py - hit.y;
    const dist = Math.hypot(dx, dy);
    if (dist < hit.r + 0.3) {
      return Math.atan2(dy, dx);
    }
    const base = Math.atan2(dy, dx);
    const off = Math.acos(Math.min(0.98, hit.r / dist));
    let best = Math.atan2(gy - py, gx - px);
    let bestLen = 1e9;
    for (const sign of [1, -1]) {
      const ang = base + sign * off;
      const tx = hit.x + Math.cos(ang) * (hit.r + 0.8);
      const ty = hit.y + Math.sin(ang) * (hit.r + 0.8);
      if (this.lineBlocked(px, py, tx, ty, circles)) continue;
      const len = Math.hypot(tx - px, ty - py) + Math.hypot(gx - tx, gy - ty);
      if (len < bestLen) {
        bestLen = len;
        best = Math.atan2(ty - py, tx - px);
      }
    }
    return best;
  }

  private scoreStations(px: number, py: number) {
    if (!this.challengeOn || !this.coding) return;
    const task = challengeById(this.taskId);
    if (!task) return;
    const spots: Array<[number, number]> = [[px, py]];
    const lid = this.bodyId.lrv;
    if (lid) spots.push([this.data.xpos[lid * 3], this.data.xpos[lid * 3 + 1]]);
    for (const [x, y] of spots) {
      for (const st of task.stations) {
        const spot = this.safePoint(st.x, st.y);
        if (st.n !== this.taskHit.size + 1) continue;
        if (Math.hypot(x - spot.x, y - spot.y) > 2.6) continue;
        this.taskHit.add(st.n);
        const score = this.taskHit.size;
        const done = score >= task.stations.length;
        const msg = done
          ? `Challenge ${task.id} complete. ${score}/${task.stations.length}.`
          : `Point ${st.n}. ${score}/${task.stations.length}. Order is 1, then 2, then 3.`;
        this.note(msg);
        this.scriptNote = msg;
      }
    }
  }

  private taskState(): TaskState {
    const task = challengeById(this.taskId) ?? CHALLENGES[0];
    if (!this.challengeOn) {
      return { id: task.id, name: task.name, score: 0, total: task.stations.length, won: false, armed: false, stations: [] };
    }
    const stations = task.stations.map((st) => {
      const spot = this.safePoint(st.x, st.y);
      return { ...st, x: spot.x, y: spot.y, hit: this.taskHit.has(st.n) };
    });
    const score = stations.filter((st) => st.hit).length;
    return {
      id: task.id,
      name: task.name,
      score,
      total: stations.length,
      won: score >= stations.length && stations.length > 0,
      armed: this.challengeOn,
      stations,
    };
  }

  runScript(src: string, lang: LabLang = "python") {
    const riding: Who = this.input.vehicle === "lrv" ? "lrv" : "rover";
    const parsed = parseProgram(src, lang, riding);
    if (parsed.error) {
      this.script = null;
      this.motion.who = null;
      this.scriptNote = parsed.error;
      this.note(parsed.error);
      return parsed.error;
    }
    this.script = parsed.cmds;
    this.scriptI = 0;
    this.scriptThrottle = 0.55;
    this.cmdMark = null;
    this.replanAt = 0;
    this.yielding = false;
    this.recover = { phase: "", until: 0, side: 1, yaw0: 0, tries: 0 };
    this.motion.who = null;
    const drivesRover = parsed.cmds.some((c) => "who" in c && c.who === "rover");
    const drivesLrv = parsed.cmds.some((c) => "who" in c && c.who === "lrv");
    if (drivesRover) {
      this.input.roverMode = "CODE";
      this.roverCharging = false;
    }
    if (drivesLrv) {
      this.lrvCharging = false;
      this.lrvOrder = "hold";
    }
    const first = parsed.cmds.find((c) => "who" in c) as { who?: Who } | undefined;
    if (first?.who) this.input.vehicle = first.who;
    this.input.running = true;
    this.coding = true;
    const name = drivesRover && drivesLrv ? "both rovers, one line at a time" : drivesLrv ? "the lunar rover" : "Perseverance";
    this.scriptNote = `Running on ${name}.`;
    this.note(`Sequence running on ${name}. The camera follows that rover. L only changes the view.`);
    return null;
  }

  stopScript() {
    this.clearScript();
    if (this.input.roverMode === "CODE") this.input.roverMode = "MANUAL";
    this.scriptNote = "Stopped.";
    this.note("Sequence stopped.");
  }

  private clearScript() {
    this.script = null;
    this.scriptI = 0;
    this.cmdMark = null;
    this.motion.who = null;
    this.coding = false;
    this.planFor = -1;
    this.planned = [];
    this.planI = 0;
  }

  private advanceScript(dt: number) {
    this.motion.who = null;
    this.motion.steer = 0;
    this.motion.throttle = 0;
    this.motion.pivot = false;
    this.motion.status = "";
    const list = this.script;
    if (!list) return;
    while (this.scriptI < list.length) {
      const step = list[this.scriptI];
      if (step.op !== "speed" && step.op !== "challenge" && step.op !== "lrv") break;
      if (step.op === "speed") this.scriptThrottle = step.value;
      if (step.op === "challenge") this.armChallenge(step.id);
      if (step.op === "lrv") this.orderLrv(step);
      this.pushCmd(`L${step.line} ${step.op} done`);
      this.scriptI += 1;
      this.cmdMark = null;
    }
    const cmd = list[this.scriptI];
    if (!cmd || cmd.op === "speed" || cmd.op === "challenge" || cmd.op === "lrv") {
      if (!cmd) this.scriptNote = "Sequence complete.";
      return;
    }
    const who = cmd.who;
    let px: number;
    let py: number;
    let heading: number;
    let speed: number;
    if (who === "lrv") {
      const id = this.bodyId.lrv;
      px = this.data.xpos[id * 3];
      py = this.data.xpos[id * 3 + 1];
      heading = this.bodyHeading(id);
      speed = Math.hypot(this.data.qvel[this.lrvDof] ?? 0, this.data.qvel[this.lrvDof + 1] ?? 0);
    } else {
      const s = this.data.sensordata;
      px = s[0];
      py = s[1];
      heading = Math.atan2(s[14], s[13]);
      speed = Math.hypot(s[3], s[4]);
    }
    const label = who === "lrv" ? "lunar rover" : "Perseverance";
    if (!this.cmdMark) {
      this.cmdMark = { x: px, y: py, yaw: heading, wait: cmd.op === "wait" ? cmd.seconds : 0, stuck: 0 };
      this.pushCmd(`L${cmd.line} ${label} ${this.cmdText(cmd)} start`);
    }
    const mark = this.cmdMark;
    const done = () => {
      this.pushCmd(`L${cmd.line} ${label} ${status || cmd.op} finished`);
      this.scriptI += 1;
      this.cmdMark = null;
    };
    let steer = 0;
    let throttle = 0;
    let pivot = false;
    let status = "";
    if (cmd.op === "wait") {
      mark.wait -= dt;
      status = `L${cmd.line} ${label} wait ${Math.max(0, mark.wait).toFixed(1)} s`;
      if (mark.wait <= 0) done();
    } else if (cmd.op === "turn") {
      const target = mark.yaw + (cmd.deg * Math.PI) / 180;
      const err = wrapPi(target - heading);
      steer = clamp(err / 0.35, -1, 1);
      pivot = true;
      status = `L${cmd.line} ${label} turn ${cmd.deg}°  left ${Math.abs((err * 180) / Math.PI).toFixed(0)}°`;
      if (Math.abs(err) < 0.07 && speed < 0.2) done();
    } else if (cmd.op === "drive") {
      const dist = Math.hypot(px - mark.x, py - mark.y);
      const yawErr = wrapPi(mark.yaw - heading);
      steer = clamp(yawErr / 0.45, -1, 1);
      const sign = cmd.meters >= 0 ? 1 : -1;
      const left = Math.max(0, Math.abs(cmd.meters) - dist);
      throttle = sign * this.scriptThrottle * (left < 1.2 ? 0.45 : 1);
      status = `L${cmd.line} ${label} drive ${dist.toFixed(1)} / ${Math.abs(cmd.meters).toFixed(1)} m`;
      if (speed < 0.03) mark.stuck += dt;
      else mark.stuck = 0;
      if (dist >= Math.abs(cmd.meters)) done();
      else if (mark.stuck > 5) {
        this.scriptNote = `L${cmd.line} halted. The wheels are not moving.`;
        this.note(this.scriptNote);
        this.scriptI = list.length;
        this.cmdMark = null;
        return;
      }
    } else if (cmd.op === "goto" || cmd.op === "route") {
      const smart = cmd.op === "goto" && this.challengeOn && who === "rover";
      if (cmd.op === "goto" && !smart && this.planFor !== this.scriptI) {
        this.planned = [];
        this.planFor = this.scriptI;
      }
      let goal = this.safePoint(cmd.x, cmd.y);
      const nowPlan = this.data.time;
      const other = who === "rover" ? this.otherRover() : null;
      const otherMoved = other !== null && Math.hypot(other.x - this.lrvSeen.x, other.y - this.lrvSeen.y) > 0.45;
      const due =
        smart &&
        this.recover.phase === "" &&
        nowPlan >= this.replanAt &&
        (otherMoved || this.planned.length < 2 || this.pathUnsafe(px, py));
      if ((cmd.op === "route" || smart) && (this.planFor !== this.scriptI || due)) {
        const found = smart ? this.planClear({ x: px, y: py }, goal) : planRoute({ x: px, y: py }, goal, HAZARDS.map((h) => ({ x: h.x, y: h.y, r: h.r + 2.2 })));
        this.planFor = this.scriptI;
        this.replanAt = nowPlan + (otherMoved ? 0.4 : 1.2);
        if (other) this.lrvSeen = { x: other.x, y: other.y };
        if (otherMoved) this.recover.tries = 0;
        if ("error" in found) {
          this.planned = [];
          if (!smart) {
            this.scriptNote = `L${cmd.line} ${found.error}`;
            this.note(this.scriptNote);
            this.pushCmd(`L${cmd.line} route failed`);
            this.scriptI = list.length;
            this.cmdMark = null;
            return;
          }
          this.note(`L${cmd.line} no open route. Steering around.`);
        } else {
          this.planned = found.path;
          this.planI = 0;
          this.pushCmd(`L${cmd.line} ${smart ? "avoid" : "route"} ${found.path.length} points`);
        }
      }
      const following = (cmd.op === "route" || smart) && this.planned.length > 0;
      if (following) goal = this.planned[Math.min(this.planI, this.planned.length - 1)];
      const end = following ? this.planned[this.planned.length - 1] : goal;
      const dx = goal.x - px;
      const dy = goal.y - py;
      const dist = Math.hypot(end.x - px, end.y - py);
      let aim = following ? Math.atan2(dy, dx) : this.steerAround(px, py, goal.x, goal.y);
      if (cmd.op === "goto" && !following && mark.stuck > 2) {
        const flip = Math.floor(mark.stuck / 3) % 2 === 0 ? 1 : -1;
        aim = wrapPi(aim + flip * 1.05);
      }
      const err = wrapPi(aim - heading);
      steer = clamp(err / 0.4, -1, 1);
      pivot = Math.abs(err) > 0.85;
      throttle = Math.abs(err) > 1.05 ? 0.22 : this.scriptThrottle;
      if (smart) {
        const now = this.data.time;
        const crowded = this.roverProx.startsWith("Collision") || mark.stuck > 0.7;
        if (this.recover.phase === "" && crowded && this.recover.tries < 5) {
          this.recover.phase = "back";
          this.recover.until = now + 1.8;
          this.recover.side = this.openSide(px, py, heading);
          this.recover.yaw0 = heading;
          this.recover.tries += 1;
          mark.stuck = 0;
          this.note("Too close. Backing up slowly, then turning.");
        }
        if (this.recover.phase === "back") {
          throttle = -0.26;
          steer = this.recover.side * 0.18;
          pivot = false;
          status = `${label} backing away slowly`;
          mark.stuck = 0;
          if (now >= this.recover.until) {
            this.recover.phase = "turn";
            this.recover.until = now + 2.4;
            this.recover.yaw0 = heading;
          }
        } else if (this.recover.phase === "turn") {
          const turned = Math.abs(wrapPi(heading - this.recover.yaw0));
          steer = this.recover.side * 0.55;
          throttle = 0.06;
          pivot = true;
          status = `${label} turning slowly`;
          mark.stuck = 0;
          if (turned > 0.65 || now >= this.recover.until) {
            this.recover.phase = "";
            this.planFor = -1;
            this.planned = [];
            status = `${label} looking for a clear path`;
          }
        } else {
          const room = this.nearestRoom(px, py);
          const dodge = this.steerAround(px, py, goal.x, goal.y);
          const use = Math.abs(wrapPi(dodge - Math.atan2(dy, dx))) > 0.2 ? dodge : Math.atan2(dy, dx);
          const hold = wrapPi(use - heading);
          steer = clamp(hold / 0.85, -0.6, 0.6);
          const crawl = room < 2 ? 0.12 : room < 5 ? 0.2 : Math.abs(hold) > 0.45 ? 0.14 : 0.3;
          throttle = Math.min(Math.abs(throttle), crawl);
          pivot = Math.abs(hold) > 1.15;
        }
      }
      this.yielding = smart && this.recover.phase !== "";
      if (following && this.recover.phase === "" && Math.hypot(goal.x - px, goal.y - py) < 1.8 && this.planI < this.planned.length - 1) {
        this.planI += 1;
      }
      status = following
        ? `L${cmd.line} ${label} around obstacles ${Math.min(this.planI + 1, this.planned.length)}/${this.planned.length}  ${dist.toFixed(1)} m`
        : cmd.op === "route"
          ? `L${cmd.line} ${label} route ${dist.toFixed(1)} m`
          : `L${cmd.line} ${label} goto ${cmd.x}, ${cmd.y}  ${dist.toFixed(1)} m`;
      if (smart && this.recover.phase === "back") status = `${label} backing away slowly`;
      if (smart && this.recover.phase === "turn") status = `${label} turning slowly`;
      if (speed < 0.04 && dist > 2.2 && this.recover.phase === "") mark.stuck += dt;
      else if (this.recover.phase === "") mark.stuck = 0;
      if (dist < 1.7 && this.recover.phase === "") {
        this.recover.tries = 0;
        done();
      } else if (mark.stuck > 16 && this.recover.tries >= 5) {
        this.scriptNote = `L${cmd.line} halted. Could not reach ${cmd.x}, ${cmd.y}.`;
        this.note(this.scriptNote);
        this.scriptI = list.length;
        this.cmdMark = null;
        return;
      }
    } else if (cmd.op === "cardinal") {
      const want = cmd.dir === "e" ? 0 : cmd.dir === "n" ? Math.PI / 2 : cmd.dir === "w" ? Math.PI : -Math.PI / 2;
      const dist = Math.hypot(px - mark.x, py - mark.y);
      const aim = this.steerAround(px, py, px + Math.cos(want) * 6, py + Math.sin(want) * 6);
      const err = wrapPi(aim - heading);
      steer = clamp(err / 0.4, -1, 1);
      throttle = Math.abs(err) > 0.9 ? 0.3 : this.scriptThrottle * (cmd.meters - dist < 1.2 ? 0.45 : 1);
      const word = cmd.dir === "e" ? "east" : cmd.dir === "n" ? "north" : cmd.dir === "w" ? "west" : "south";
      status = `L${cmd.line} ${label} ${word} ${dist.toFixed(1)} / ${cmd.meters.toFixed(1)} m`;
      if (speed < 0.04 && dist < cmd.meters) mark.stuck += dt;
      else mark.stuck = 0;
      if (dist >= cmd.meters) done();
      else if (mark.stuck > 10) {
        this.scriptNote = `L${cmd.line} halted. Could not finish ${word}.`;
        this.note(this.scriptNote);
        this.scriptI = list.length;
        this.cmdMark = null;
        return;
      }
    }
    this.motion.who = who;
    this.motion.steer = steer;
    this.motion.throttle = throttle;
    this.motion.pivot = pivot;
    this.motion.status = status;
    this.scriptNote = status;
  }

  private guard(
    x: number,
    y: number,
    heading: number,
    vx: number,
    vy: number,
    throttle: number,
    body: number,
    dof: number,
  ) {
    let bestGap = 1e9;
    let best: Hazard | null = null;
    let tx = 0;
    let ty = 0;
    const hx = Math.cos(heading);
    const hy = Math.sin(heading);
    const halfL = body > 1.3 ? 1.6 : 1.35;
    const halfW = body > 1.3 ? 0.95 : 0.78;
    const rover = dof === 0;
    const hazards = [...HAZARDS];
    const rid = this.bodyId.rover;
    const lid = this.bodyId.lrv;
    if (rid) hazards.push({ name: "Perseverance", x: this.data.xpos[rid * 3], y: this.data.xpos[rid * 3 + 1], r: 1.05, warn: 5, stop: 2 });
    if (lid) hazards.push({ name: "lunar rover", x: this.data.xpos[lid * 3], y: this.data.xpos[lid * 3 + 1], r: 1.15, warn: 5, stop: 2 });
    for (const h of hazards) {
      if (rover && h.name === "Perseverance") continue;
      if (!rover && h.name === "lunar rover") continue;
      const dx = h.x - x;
      const dy = h.y - y;
      const dist = Math.hypot(dx, dy);
      const dirx = dx / (dist || 1);
      const diry = dy / (dist || 1);
      const along = dirx * hx + diry * hy;
      const side = dirx * -hy + diry * hx;
      const extent = Math.hypot(halfL * along, halfW * side);
      const gap = dist - h.r - extent;
      if (gap >= bestGap) continue;
      bestGap = gap;
      best = h;
      tx = dirx;
      ty = diry;
    }
    const warnAt = rover ? 5 : best?.warn ?? 3;
    if (!best || bestGap > warnAt) return { throttle, text: "" };
    if (!rover && this.coding && bestGap > 0.4) return { throttle, text: bestGap < 4 ? `${best.name} ahead. Going around.` : "" };
    const closing = vx * tx + vy * ty;
    const fwd = Math.cos(heading) * tx + Math.sin(heading) * ty;
    const toward = (throttle > 0.02 && fwd > 0.2) || (throttle < -0.02 && fwd < -0.2);
    const stopAt = rover ? 1.5 : this.coding ? 0.35 : best.stop;
    const hard = rover || !this.coding || fwd > 0.72;
    if (rover && this.yielding && throttle < -0.02 && fwd > -0.2) {
      return { throttle, text: `${best.name} is close. Backing away.` };
    }
    let next = throttle;
    let text = `${best.name} is close, ${Math.max(0, bestGap).toFixed(1)} m.`;
    if (bestGap < stopAt && hard && (toward || closing > 0.05)) {
      if (toward) next = 0;
      text = `Collision alert. ${best.name} is close. Stop and change direction.`;
      if (closing > 0) {
        const qv = this.data.qvel;
        qv[dof] -= tx * closing * 0.85;
        qv[dof + 1] -= ty * closing * 0.85;
      }
      if (text !== this.proxNoted) {
        this.proxNoted = text;
        this.note(text);
      }
    }
    return { throttle: next, text };
  }

  private composeAlert() {
    const ridingLrv = this.input.vehicle === "lrv";
    this.alert = (ridingLrv ? this.lrvProx : this.roverProx) || (ridingLrv ? this.roverProx : this.lrvProx);
  }

  private bodyHeading(id: number) {
    const q = this.data.xquat;
    const w = q[id * 4] ?? 1;
    const x = q[id * 4 + 1] ?? 0;
    const y = q[id * 4 + 2] ?? 0;
    const z = q[id * 4 + 3] ?? 0;
    const fx = 1 - 2 * (y * y + z * z);
    const fy = 2 * (x * y + w * z);
    return Math.atan2(fy, fx);
  }

  private easeCoast(dof: number, x: number, y: number, _pvx: number, _pvy: number, dt: number, _radius: number, wheels: { qvel: Float64Array }[], heading: number) {
    const qv = this.data.qvel;
    let vx = qv[dof] ?? 0;
    let vy = qv[dof + 1] ?? 0;
    const yaw = qv[dof + 5] ?? 0;
    qv[dof + 5] = Math.abs(yaw) < 0.05 ? 0 : yaw * 0.4;
    const fx = Math.cos(heading);
    const fy = Math.sin(heading);
    const along = vx * fx + vy * fy;
    const sideX = vx - fx * along;
    const sideY = vy - fy * along;
    vx = fx * along + sideX * 0.35;
    vy = fy * along + sideY * 0.35;
    const speed = Math.hypot(vx, vy);
    const rise = hfieldHeight(x + fx * 1.5, y + fy * 1.5) - hfieldHeight(x, y);
    const steep = rise < -0.7;
    const next = Math.max(0, speed - (steep ? 0.12 : 0.85) * dt);
    if (next < 0.03) {
      qv[dof] = 0;
      qv[dof + 1] = 0;
      qv[dof + 5] = 0;
    } else {
      const scale = next / Math.max(speed, 1e-4);
      qv[dof] = vx * scale;
      qv[dof + 1] = vy * scale;
    }
    for (const wheel of wheels) {
      const w = wheel.qvel[0] ?? 0;
      wheel.qvel[0] = Math.abs(w) < 0.8 ? 0 : w * 0.5;
    }
  }

  private orderLrv(step: Extract<RoverCmd, { op: "lrv" }>) {
    if (step.method === "stop") {
      this.lrvOrder = "hold";
      this.lrvStatus = "Lunar rover stopped.";
    } else {
      this.lrvOrder = "follow";
      this.lrvStatus = "Lunar rover following.";
    }
    this.note(this.lrvStatus);
  }

  private driveLrv(dt: number, axis: { steer: number; throttle: number }, live: boolean) {
    const id = this.bodyId.lrv;
    const x = this.data.xpos[id * 3];
    const y = this.data.xpos[id * 3 + 1];
    const heading = this.bodyHeading(id);
    const dof = this.lrvDof;
    const qv = this.data.qvel;
    this.lrvSpeed = Math.hypot(qv[dof] ?? 0, qv[dof + 1] ?? 0);
    this.lrvYaw = heading;
    this.lrvDist += this.lrvSpeed * dt;
    const rise = hfieldHeight(x + Math.cos(heading) * 1.6, y + Math.sin(heading) * 1.6) - hfieldHeight(x, y);
    this.lrvGrade = (Math.atan2(rise, 1.6) * 180) / Math.PI;
    const riding = this.input.vehicle === "lrv";
    let steerCmd = 0;
    let throttle = 0;
    let pivot = false;
    const handsOff = Math.abs(axis.steer) < 0.08 && Math.abs(axis.throttle) < 0.08;
    const stick = riding && live && !handsOff && !this.lrvCharging;
    if (this.motion.who === "lrv" && !stick) {
      steerCmd = this.motion.steer;
      throttle = this.motion.throttle;
      pivot = this.motion.pivot;
      this.lrvStatus = this.motion.status;
    } else if (stick) {
      this.lrvOrder = "hold";
      steerCmd = axis.steer;
      throttle = axis.throttle;
      this.lrvStatus = "Driving the lunar rover.";
    } else if (riding && this.lrvCharging) {
      this.lrvStatus = this.input.day ? "Lunar rover parked, charging on its own." : "Lunar rover parked, waiting for sun.";
    } else if (this.lrvOrder === "follow") {
      const rx = this.data.xpos[this.bodyId.rover * 3];
      const ry = this.data.xpos[this.bodyId.rover * 3 + 1];
      const tx = rx - Math.cos(this.yaw) * 6;
      const ty = ry - Math.sin(this.yaw) * 6;
      const gap = Math.hypot(rx - x, ry - y);
      const dx = tx - x;
      const dy = ty - y;
      const dist = Math.hypot(dx, dy);
      const err = wrapPi(Math.atan2(dy, dx) - heading);
      if (gap < 5) {
        throttle = 0;
        steerCmd = 0;
        const closing = (qv[dof] ?? 0) * (rx - x) + (qv[dof + 1] ?? 0) * (ry - y);
        if (closing > 0) {
          qv[dof] -= ((rx - x) / (gap || 1)) * closing * 0.8;
          qv[dof + 1] -= ((ry - y) / (gap || 1)) * closing * 0.8;
        }
        this.lrvStatus = "Stopped. Two meters clear of Perseverance.";
      } else if (dist < 1.2) {
        this.lrvStatus = "Lunar rover alongside.";
      } else if (Math.abs(err) > 0.5) {
        pivot = true;
        steerCmd = clamp(err / 0.6, -0.8, 0.8);
        this.lrvStatus = "Lunar rover turning to follow.";
      } else {
        steerCmd = clamp(err / 0.8, -0.6, 0.6);
        throttle = dist > 12 ? 0.55 : 0.32;
        this.lrvStatus = `Lunar rover following, ${dist.toFixed(0)} m back.`;
      }
    } else if (riding) {
      this.lrvStatus = this.lrvSpeed > 0.08 ? "Coasting." : "Stopped.";
    }
    if (this.lrvCharging) {
      steerCmd = 0;
      throttle = 0;
      pivot = false;
    }
    if (this.lrvWh <= 0) throttle = 0;
    const lrvPace = this.input.pace;
    const lrvCmd = lrvPace === "slow" ? 0.6 : lrvPace === "climb" ? 1 : 0.95;
    const lrvCapS = lrvPace === "slow" ? 0.25 : lrvPace === "climb" ? 0.55 : 0.4;
    const lrvTorque = lrvPace === "slow" ? 0.8 : 1;
    throttle *= lrvCmd;
    const prox = this.guard(x, y, heading, qv[dof] ?? 0, qv[dof + 1] ?? 0, throttle, 1.45, dof);
    throttle = prox.throttle;
    if (prox.text) this.lrvStatus = prox.text;
    this.lrvProx = prox.text;
    const targets = [steerCmd * 0.55, steerCmd * 0.55];
    for (let i = 0; i < 2; i++) {
      const d = clamp(targets[i] - this.lrvSteer[i], -3 * dt, 3 * dt);
      this.lrvSteer[i] += d;
      this.lrvSteerJ[i].qpos[0] = this.lrvSteer[i];
      this.lrvSteerJ[i].qvel[0] = 0;
    }
    const mix = pivot ? 0.7 : 0.06;
    const left = pivot ? -steerCmd : clamp(throttle - steerCmd * mix, -1, 1);
    const right = pivot ? steerCmd : clamp(throttle + steerCmd * mix, -1, 1);
    const ctrl = this.data.ctrl;
    ctrl[6] = left;
    ctrl[8] = left;
    ctrl[7] = right;
    ctrl[9] = right;
    const fade = this.lrvSpeed > lrvCapS * 0.8 && Math.abs(throttle) > 0.02 ? clamp((lrvCapS - this.lrvSpeed) / (lrvCapS * 0.2), 0, 1) : 1;
    const torque = lrvTorque * fade;
    ctrl[6] *= torque;
    ctrl[7] *= torque;
    ctrl[8] *= torque;
    ctrl[9] *= torque;
    const scripted = this.motion.who === "lrv";
    const ordered = this.lrvOrder !== "hold" || scripted;
    const driving = riding && (Math.abs(throttle) > 0.02 || Math.abs(steerCmd) > 0.02);
    this.lrvCoasting = live && !this.lrvCharging && !ordered && !driving && !pivot;
    if (live && !pivot && Math.abs(throttle) < 0.04 && this.lrvSpeed < 0.4 && !this.lrvCharging) {
      const lid = this.bodyId.lrv;
      const lb = lid * 6;
      const xf = this.data.xfrc_applied;
      xf[lb] = -(qv[dof] ?? 0) * 700;
      xf[lb + 1] = -(qv[dof + 1] ?? 0) * 700;
      xf[lb + 3] = -(qv[dof + 3] ?? 0) * 140;
      xf[lb + 4] = -(qv[dof + 4] ?? 0) * 140;
      xf[lb + 5] = -(qv[dof + 5] ?? 0) * 80;
    }
    if (this.lrvCharging && riding) {
      qv[dof] *= 0.7;
      qv[dof + 1] *= 0.7;
      for (const j of this.lrvDriveJ) j.qvel[0] *= 0.4;
    }
    this.holdLine(dof, heading, steerCmd, throttle, pivot);
  }

  private flyHeli(dt: number, s: Float64Array, axis: { steer: number; throttle: number }, live: boolean) {
    const px = s[19];
    const py = s[20];
    const pz = s[21];
    const vx = s[22];
    const vy = s[23];
    const vz = s[24];
    const qw = s[25];
    const qx = s[26];
    const qy = s[27];
    const qz = s[28];
    const up = rot(qw, qx, qy, qz, 0, 0, 1);
    const fwd = rot(qw, qx, qy, qz, 1, 0, 0);
    const gyroB = [s[35], s[36], s[37]] as const;
    const gyro = rot(qw, qx, qy, qz, gyroB[0], gyroB[1], gyroB[2]);
    this.heliDist += Math.hypot(vx, vy) * dt;

    let ax = 0;
    let ay = 0;
    let yawRateCmd = 0;
    let useWorld = true;
    let status = "Standby.";

    if (!live) {
      this.heliHoldZ = Math.min(this.heliHoldZ, 0.5);
      status = "Deck standby.";
    } else if (this.input.heliMode === "MANUAL") {
      if (!this.heliManualLatch) {
        this.heliHoldZ = Math.max(pz, 0.45);
        this.heliManualLatch = true;
      }
      let climb = this.input.climb + this.gpClimb;
      if (this.input.held("KeyR")) climb += 1;
      if (this.input.held("KeyF")) climb -= 1;
      climb = clamp(climb, -1, 1);
      this.heliHoldZ = clamp(this.heliHoldZ + climb * 2.6 * dt, 0.4, 16);
      const pitch = axis.throttle;
      let roll = 0;
      if (this.input.held("KeyQ")) roll -= 1;
      if (this.input.held("KeyE")) roll += 1;
      yawRateCmd = axis.steer * 1.15;
      let fx = fwd[0];
      let fy = fwd[1];
      const fl = Math.hypot(fx, fy);
      if (fl < 0.2) {
        fx = 1;
        fy = 0;
      } else {
        fx /= fl;
        fy /= fl;
      }
      const rx = fy;
      const ry = -fx;
      const tilt = 0.34;
      ax = fx * Math.sin(pitch * tilt) + rx * Math.sin(roll * tilt);
      ay = fy * Math.sin(pitch * tilt) + ry * Math.sin(roll * tilt);
      useWorld = false;
      status = climb > 0.2 ? "Climbing." : climb < -0.2 ? "Descending." : "Manual flight.";
    } else {
      this.heliManualLatch = false;
      this.phaseT += dt;
      let tx = px;
      let ty = py;
      let alt = this.heliHoldZ;
      if (this.phase === "pad") {
        alt = 0.42;
        status = "On the pad.";
        if (this.phaseT > 0.15) {
          this.phase = "takeoff";
          this.phaseT = 0;
          this.note("Ingenuity takeoff.");
        }
      } else if (this.phase === "takeoff") {
        alt = 8;
        tx = 5;
        ty = 2;
        status = "Takeoff.";
        if (pz > 6.2) {
          this.phase = "survey";
          this.phaseT = 0;
          this.note("Survey pattern.");
        }
      } else if (this.phase === "survey") {
        const g = HELI_SURVEY[this.surveyI];
        tx = g.x;
        ty = g.y;
        alt = 8;
        status = `Recon leg ${this.surveyI + 1}.`;
        if (Math.hypot(tx - px, ty - py) < 2.1) {
          this.surveyI = (this.surveyI + 1) % HELI_SURVEY.length;
          if (this.surveyI === 0) {
            this.phase = "return";
            this.note("Survey complete. Returning.");
          }
        }
      } else if (this.phase === "return") {
        tx = LANDING_PAD.x;
        ty = LANDING_PAD.y;
        alt = 6;
        status = "Return to pad.";
        if (Math.hypot(tx - px, ty - py) < 1.6 && pz > 4) {
          this.phase = "land";
          this.phaseT = 0;
          this.note("Final descent.");
        }
      } else {
        tx = LANDING_PAD.x;
        ty = LANDING_PAD.y;
        alt = 0.42;
        status = "Landing.";
        if (pz < 0.7 && Math.abs(vz) < 0.35 && this.phaseT > 1.2) {
          this.phase = "pad";
          this.phaseT = 0;
          this.note("Touchdown. Charging.");
        }
      }
      this.heliHoldZ = alt;
      const desVx = clamp((tx - px) * 0.5, -3, 3);
      const desVy = clamp((ty - py) * 0.5, -3, 3);
      ax = clamp((desVx - vx) * 0.9, -2.2, 2.2);
      ay = clamp((desVy - vy) * 0.9, -2.2, 2.2);
      const hdg = Math.atan2(ty - py, tx - px);
      const cur = Math.atan2(fwd[1], fwd[0]);
      if (Math.hypot(tx - px, ty - py) > 2) yawRateCmd = clamp(wrapPi(hdg - cur) * 0.8, -0.8, 0.8);
    }

    let dx: number;
    let dy: number;
    let dz: number;
    if (useWorld) {
      dx = clamp(ax / G, -0.32, 0.32);
      dy = clamp(ay / G, -0.32, 0.32);
      dz = 1;
    } else {
      dx = ax;
      dy = ay;
      dz = Math.cos(0.34);
    }
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx /= dl;
    dy /= dl;
    dz /= dl;
    const ex = up[1] * dz - up[2] * dy;
    const ey = up[2] * dx - up[0] * dz;
    const ez = up[0] * dy - up[1] * dx;
    const kp = 6;
    const kd = 1.5;
    const yawErr = (yawRateCmd - (gyro[0] * up[0] + gyro[1] * up[1] + gyro[2] * up[2])) * 1.3;
    let tqx = kp * ex - kd * gyro[0] + yawErr * up[0];
    let tqy = kp * ey - kd * gyro[1] + yawErr * up[1];
    let tqz = kp * ez - kd * gyro[2] + yawErr * up[2];
    if (!live || (this.phase === "pad" && this.input.heliMode === "AUTO" && pz < 0.7)) {
      tqx *= 0.15;
      tqy *= 0.15;
      tqz *= 0.15;
    }

    const vcmd = clamp((this.heliHoldZ - pz) * 0.8, -2.2, 3);
    let thrust = (HELI_MASS * G + HELI_MASS * 2.3 * (vcmd - vz)) / Math.max(0.45, up[2]);
    if (pz < 0.62 && this.heliHoldZ < 0.7) thrust = Math.min(thrust, HELI_MASS * G * 0.25);
    const juice = this.heliWh <= 0 ? 0.04 : this.heliWh < this.heliCap * 0.06 ? 0.45 : 1;
    thrust = clamp(thrust * juice, 0, 24);
    this.heliThrust = thrust;
    this.heliTilt = Math.acos(clamp(up[2], -1, 1));

    const id = this.bodyId.heli;
    const base = id * 6;
    const xfrc = this.data.xfrc_applied;
    xfrc[base] = up[0] * thrust;
    xfrc[base + 1] = up[1] * thrust;
    xfrc[base + 2] = up[2] * thrust;
    xfrc[base + 3] = tqx;
    xfrc[base + 4] = tqy;
    xfrc[base + 5] = tqz;
    const spin = clamp(90 + thrust * 9, 0, 260);
    this.data.ctrl[6] = spin;
    this.data.ctrl[7] = -spin;
    this.heliRpm = (spin * 60) / (2 * Math.PI);
    this.heliDraw = 28 + (thrust / (HELI_MASS * G)) * 220;
    this.heliStatus = this.heliWh <= 0 ? "Battery depleted." : status;
    this.heliAlt = Math.max(0, pz - 0.32);
    this.heliSpeed = Math.hypot(vx, vy);
    this.heliHeading = (Math.atan2(fwd[1], fwd[0]) * 180) / Math.PI;
  }

  private heliAlt = 0;
  private heliSpeed = 0;
  private heliHeading = 0;
  private wheelRpm = 0;
  private trackX = 0;
  private trackY = 0;
  private gradeDeg = 0;
  private taskId = 1;
  private taskHit = new Set<number>();
  private challengeOn = false;
  private coding = false;
  private slip = 0;
  private solarR = 0;
  private solarH = 0;
  private drawR = 40;
  private roverCharging = false;
  private lrvCharging = false;

  private power(dt: number, _s: Float64Array, _axis: { steer: number; throttle: number }) {
    const sun = this.input.day ? 1 : 0;
    this.solarR = 0;
    this.drawR = this.roverCharging ? 30 : this.input.vehicle === "rover" ? 42 + this.roverThrottle * 220 + this.roverSteer * 16 : 18;
    this.roverWh = clamp(this.roverWh + ((MMRTG_W - this.drawR) * dt) / 3600, 0, this.roverCap);
    this.solarL = this.lrvCharging ? sun * 260 : 0;
    this.drawL = this.lrvCharging ? 16 : this.input.vehicle === "lrv" ? 14 + this.lrvSpeed * 55 : 7;
    this.lrvWh = clamp(this.lrvWh + ((this.solarL - this.drawL) * dt) / 3600, 0, this.lrvCap);
    if (this.roverWh <= 0 && this.input.vehicle !== "lrv" && this.roverStatus.indexOf("power") < 0) {
      this.roverStatus = "Battery empty.";
    }
    if (this.lrvWh <= 0 && this.input.vehicle === "lrv") this.lrvStatus = "Lunar rover battery empty.";
  }

  private capturePoses() {
    const x = this.data.xpos;
    const q = this.data.xquat;
    for (const name of POSE_NAMES) {
      const id = this.bodyId[name];
      const p = this.poses[name];
      p.x = x[id * 3];
      p.y = x[id * 3 + 1];
      p.z = x[id * 3 + 2];
      p.qw = q[id * 4];
      p.qx = q[id * 4 + 1];
      p.qy = q[id * 4 + 2];
      p.qz = q[id * 4 + 3];
    }
  }

  private readContacts() {
    try {
      const vec = this.data.contact;
      const n = Math.min(this.data.ncon, vec.size(), 18);
      this.contacts.length = 0;
      for (let i = 0; i < n; i++) {
        const c = vec.get(i);
        const p = c.pos;
        if (p && p.length >= 3) this.contacts.push({ x: p[0], y: p[1], z: p[2] });
        c.delete?.();
      }
      vec.delete?.();
    } catch {
      this.input.contacts = false;
      this.contacts.length = 0;
    }
  }

  private pushTrail(trail: Xy[], x: number, y: number) {
    const last = trail[trail.length - 1];
    if (last && (last.x - x) ** 2 + (last.y - y) ** 2 < 0.04) return;
    trail.push({ x, y });
    if (trail.length > 140) trail.shift();
  }

  private note(text: string) {
    if (this.log[0] === text) return;
    this.message = text;
    this.log.unshift(text);
    if (this.log.length > 4) this.log.pop();
  }

  private pushCmd(text: string) {
    if (this.cmdLog[0] === text) return;
    this.cmdLog.unshift(text);
    if (this.cmdLog.length > 16) this.cmdLog.pop();
  }

  private cmdText(cmd: { op: string; meters?: number; deg?: number; x?: number; y?: number; seconds?: number; value?: number; id?: number; dir?: string; method?: string }) {
    if (cmd.op === "drive" || cmd.op === "cardinal") return `${cmd.op === "cardinal" ? cmd.dir : "drive"} ${cmd.meters} m`;
    if (cmd.op === "turn") return `turn ${cmd.deg}°`;
    if (cmd.op === "goto") return `goto ${cmd.x}, ${cmd.y}`;
    if (cmd.op === "route") return `route ${cmd.x}, ${cmd.y}`;
    if (cmd.op === "wait") return `wait ${cmd.seconds} s`;
    if (cmd.op === "speed") return `speed ${cmd.value}`;
    if (cmd.op === "challenge") return `challenge ${cmd.id}`;
    if (cmd.op === "lrv") return `lrv ${cmd.method}`;
    return cmd.op;
  }

  private hingeDeg(j: { qpos: Float64Array } | undefined) {
    return ((j?.qpos[0] ?? 0) * 180) / Math.PI;
  }

  private attitude() {
    const q = this.roverFree?.qpos;
    if (!q || q.length < 7) return { pitch: 0, roll: 0 };
    const w = q[3];
    const x = q[4];
    const y = q[5];
    const z = q[6];
    const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
    const pitch = Math.asin(clamp(2 * (w * y - z * x), -1, 1));
    return { pitch: (pitch * 180) / Math.PI, roll: (roll * 180) / Math.PI };
  }

  beginTrial(kind: TrialKind, dir: 1 | -1 = 1, mu = 0.95, speed = 0.4, seconds = 15) {
    if (this.trial.on) this.finishTrial("replaced");
    const v = clamp(speed, 0.04, 1);
    const limit = clamp(Math.round(seconds), 5, 60);
    const setups: Record<TrialKind, { label: string; setup: string }> = {
      rock: {
        label: "Rock climb",
        setup: "Flat ground at y = -100 m, slope under 1°. Twelve stones in the tire tracks, small ones first. The rover starts clear of the line so it is rolling before the stones.",
      },
      straight: {
        label: "Heading hold",
        setup: "Flat ground at -92 m, -80 m, slope under 1°. The body is held near the speed you picked for the time you picked. Steer holds the line.",
      },
      grade: {
        label: "Rim climb",
        setup: "Starts on the floor of the crater at -24 m, -16 m and drives east up the inner wall, then a short way past the rim. It does not start on the outside slope.",
      },
      pivot: {
        label: "Turn in place",
        setup: "Flat ground at -70 m, -88 m, slope under 1° in a 4 m circle. After a 3 s hold the wheels are opposed and it yaws 180° with no drive command.",
      },
      coast: {
        label: "Throttle cut",
        setup: "Flat ground at -80 m, -108 m. Wheels are powered at the speed you picked for the first half of the timer, then the motor command is zero. No brake is added.",
      },
      manual: {
        label: "Manual",
        setup: "No reset. Samples whichever rover you are driving until the timer ends.",
      },
    };
    this.trialMark += 1;
    const spec = setups[kind];
    const mars = kind !== "manual" || this.input.vehicle !== "lrv";
    this.applyGravity(mars ? 3.71 : 1.62);
    this.trial = {
      on: true,
      kind,
      phase: kind === "manual" ? "run" : "arm",
      t: 0,
      acc: 0,
      vehicle: kind === "manual" && this.input.vehicle === "lrv" ? "lrv" : "rover",
      label: kind === "manual" ? `${spec.label} · ${limit} s` : `${spec.label} · ${dir < 0 ? "rev" : "fwd"} · ${v.toFixed(2)} m/s · ${limit} s · μ ${mu.toFixed(2)}`,
      setup: `${spec.setup} ${dir < 0 ? "Reverse." : "Forward."} Target ${v.toFixed(2)} m/s for ${limit} s. Wheel and ground slide friction ${mu.toFixed(2)}. Gravity for this run is ${this.grav.toFixed(2)} m/s²${mars && kind !== "manual" ? ", Mars g on this lunar terrain, not a Mars prediction" : ""}.`,
      samples: [],
      x0: 0,
      y0: 0,
      yaw0: 0,
      dir,
      mu,
      v,
      limit,
      quiet: 0,
      goalX: 0,
      goalY: 0,
    };
    if (kind !== "manual") {
      this.clearScript();
      this.applySlide(mu);
      this.roverCharging = false;
      this.input.vehicle = "rover";
      this.input.roverMode = "MANUAL";
      this.input.running = true;
      if (kind === "rock") {
        const line = ROCKS.filter((r) => Math.abs(r.y + 100) < 1.3 && r.x < -50 && r.x > -85);
        const east = line.reduce((best, r) => (r.x > best.x ? r : best), line[0]);
        const west = line.reduce((best, r) => (r.x < best.x ? r : best), line[0]);
        if (dir > 0) {
          this.trial.goalX = east?.x ?? -57;
          this.placeRover((west?.x ?? -78) - 8, -100, 0);
        } else {
          this.trial.goalX = west?.x ?? -78;
          this.placeRover((east?.x ?? -57) + 5, -100, 0);
        }
      } else if (kind === "grade") {
        this.placeRover(dir > 0 ? -24 : -6, -16, 0);
      } else if (kind === "pivot") {
        this.placeRover(-70, -88, 0);
      } else if (kind === "coast") {
        this.placeRover(-80, -108, 0);
      } else {
        this.placeRover(-92, -80, 0);
      }
      this.trial.x0 = this.roverFree?.qpos[0] ?? 0;
      this.trial.y0 = this.roverFree?.qpos[1] ?? 0;
      this.trial.yaw0 = this.yaw;
      this.spin = 0;
      this.spinLast = this.yaw;
    } else {
      this.input.running = true;
    }
    this.note(kind === "manual" ? `${spec.label} recording.` : `${spec.label}. Motion in 3 s.`);
  }

  stopTrial() {
    if (!this.trial.on) return;
    this.finishTrial("stopped");
  }

  takeTrial() {
    return this.pendingTrial;
  }

  private grav = 1.62;

  private applyGravity(g: number) {
    this.grav = g;
    const vec = this.model.opt?.gravity;
    if (vec && vec.length >= 3) vec[2] = -Math.abs(g);
  }

  private wheelGeom: number[] = [];
  private soilForce = new Float64Array(6);
  private slideIds: number[] = [];
  private slideBase: number[] = [];

  private applySlide(mu: number) {
    const fr = this.model.geom_friction;
    if (!fr) return;
    if (this.slideIds.length === 0) {
      const gobj = this.mujoco.mjtObj.mjOBJ_GEOM;
      const geomType = typeof gobj === "number" ? gobj : Number(gobj?.value ?? 5);
      for (const name of ["ground", "whl_fl", "whl_fr", "whl_ml", "whl_mr", "whl_rl", "whl_rr"]) {
        const id = this.mujoco.mj_name2id(this.model, geomType, name);
        if (id < 0) continue;
        this.slideIds.push(id);
        this.slideBase.push(fr[id * 3] ?? 0.95);
      }
    }
    for (const id of this.slideIds) fr[id * 3] = mu;
  }

  private restoreSlide() {
    const fr = this.model.geom_friction;
    if (!fr || this.slideIds.length === 0) return;
    this.slideIds.forEach((id, i) => {
      fr[id * 3] = this.slideBase[i] ?? 0.95;
    });
  }

  private placeRover(x: number, y: number, yaw: number) {
    const q = this.roverFree?.qpos;
    if (!q || q.length < 7) return;
    const fx = Math.cos(yaw);
    const fy = Math.sin(yaw);
    const lx = -fy;
    const ly = fx;
    const hF = hfieldHeight(x + fx * 1.15, y + fy * 1.15);
    const hB = hfieldHeight(x - fx * 1.05, y - fy * 1.05);
    const hL = hfieldHeight(x + lx * 1.05, y + ly * 1.05);
    const hR = hfieldHeight(x - lx * 1.05, y - ly * 1.05);
    const pitch = Math.atan2(hB - hF, 2.2);
    const roll = Math.atan2(hL - hR, 2.1);
    const cy = Math.cos(yaw / 2);
    const sy = Math.sin(yaw / 2);
    const cp = Math.cos(pitch / 2);
    const sp = Math.sin(pitch / 2);
    const cr = Math.cos(roll / 2);
    const sr = Math.sin(roll / 2);
    q[0] = x;
    q[1] = y;
    q[2] = Math.max(hF, hB, hL, hR) + this.restClear + 0.04;
    q[3] = cr * cp * cy + sr * sp * sy;
    q[4] = sr * cp * cy - cr * sp * sy;
    q[5] = cr * sp * cy + sr * cp * sy;
    q[6] = cr * cp * sy - sr * sp * cy;
    const v = this.roverFree?.qvel;
    if (v) for (let i = 0; i < v.length; i++) v[i] = 0;
    for (let i = 0; i < 6; i++) this.data.qvel[i] = 0;
    for (const j of [...this.driveJ, ...this.steerJ, ...this.rockerJ, ...this.bogieJ]) {
      if (j.qpos.length) j.qpos[0] = 0;
      if (j.qvel.length) j.qvel[0] = 0;
    }
    this.data.ctrl.fill(0);
    for (let k = 0; k < 48; k++) {
      this.mujoco.mj_step(this.model, this.data);
      const qv = this.data.qvel;
      for (let i = 0; i < 6; i++) qv[i] = (qv[i] ?? 0) * 0.45;
    }
    this.yaw = yaw;
  }

  private spin = 0;
  private spinLast = 0;

  private trialDrive() {
    if (this.trial.phase !== "run") return { steer: 0, throttle: 0, pivot: false };
    const kind = this.trial.kind;
    const sign = this.trial.dir < 0 ? -1 : 1;
    if (kind === "pivot") return { steer: sign, throttle: 0, pivot: true };
    if (kind === "coast") return { steer: 0, throttle: this.trial.t < this.trial.limit * 0.5 ? sign : 0, pivot: false };
    if (kind === "grade") {
      const yawErr = wrapPi(this.trial.yaw0 - this.yaw);
      return { steer: clamp(yawErr * 1.2, -0.45, 0.45) * sign, throttle: sign, pivot: false };
    }
    if (kind === "straight") {
      const y = this.data.xpos[this.bodyId.rover * 3 + 1] ?? this.trial.y0;
      const cross = y - this.trial.y0;
      const yawErr = wrapPi(this.trial.yaw0 - this.yaw);
      return { steer: clamp(yawErr * 1.2 - cross * 0.45, -0.5, 0.5) * sign, throttle: sign, pivot: false };
    }
    return { steer: 0, throttle: sign, pivot: false };
  }

  private tickTrial(dt: number) {
    if (!this.trial.on) return;
    this.trial.t += dt;
    if (this.trial.phase === "arm") {
      const qv = this.data.qvel;
      for (let i = 0; i < 6; i++) qv[i] = (qv[i] ?? 0) * 0.2;
      if (this.trial.t >= 3) {
        this.trial.phase = "run";
        this.trial.t = 0;
        this.trial.acc = 0;
        this.trial.samples = [];
        this.spin = 0;
        this.spinLast = this.yaw;
        const id = this.bodyId.rover;
        this.trial.x0 = this.data.xpos[id * 3] ?? this.trial.x0;
        this.trial.y0 = this.data.xpos[id * 3 + 1] ?? this.trial.y0;
        this.trial.yaw0 = this.yaw;
      }
      return;
    }
    this.trial.acc += dt;
    if (this.trial.acc >= 0.5 && this.trial.samples.length < 1400) {
      this.trial.acc = 0;
      this.trial.samples.push(this.sampleTrial());
    }
    if (this.trial.t >= this.trial.limit) this.finishTrial(`${this.trial.limit} s`);
  }

  private sampleTrial(): TrialSample {
    const lrv = this.trial.vehicle === "lrv";
    const id = lrv ? this.bodyId.lrv : this.bodyId.rover;
    const att = lrv ? this.attitudeOf(this.lrvFree) : this.attitude();
    const speed = lrv ? this.lrvSpeed : this.speed;
    const slips = lrv
      ? this.lrvDriveJ.map((j) => {
          const vWheel = Math.abs(j.qvel[0] ?? 0) * 0.32;
          return vWheel > 0.05 ? clamp(1 - speed / vWheel, -0.5, 1) : 0;
        })
      : this.wheelSlips.slice();
    if (this.trial.samples.length === 0 && this.trial.kind === "manual") {
      this.trial.x0 = this.data.xpos[id * 3] ?? 0;
      this.trial.y0 = this.data.xpos[id * 3 + 1] ?? 0;
      this.trial.yaw0 = lrv ? this.lrvYaw : this.yaw;
    }
    const gear = lrv ? 58 : 86;
    const ctrl0 = lrv ? 6 : 0;
    const nMot = lrv ? this.lrvDriveJ.length : this.driveJ.length;
    let wheelW = 0;
    const joints = lrv ? this.lrvDriveJ : this.driveJ;
    for (let i = 0; i < nMot; i++) {
      const tau = Math.abs(this.data.ctrl[ctrl0 + i] ?? 0) * gear;
      wheelW += tau * Math.abs(joints[i]?.qvel[0] ?? 0);
    }
    const drawW = lrv ? this.drawL : this.drawR;
    const wh = lrv ? this.lrvWh : this.roverWh;
    const cap = lrv ? this.lrvCap : this.roverCap;
    const headingNow = lrv ? this.lrvYaw : this.yaw;
    if (this.trial.samples.length === 0) {
      this.spin = 0;
      this.spinLast = headingNow;
    } else {
      this.spin += wrapPi(headingNow - this.spinLast);
      this.spinLast = headingNow;
    }
    const sign = this.trial.dir < 0 ? -1 : 1;
    const cmd =
      this.trial.kind === "coast"
        ? this.trial.t < this.trial.limit * 0.5
          ? sign
          : 0
        : this.trial.kind === "pivot"
          ? 0
          : sign;
    return {
      t: this.trial.t,
      x: this.data.xpos[id * 3] ?? 0,
      y: this.data.xpos[id * 3 + 1] ?? 0,
      speed,
      pitch: att.pitch,
      roll: att.roll,
      grade: lrv ? this.lrvGrade : this.gradeDeg,
      slip: slips.reduce((a, b) => a + b, 0) / Math.max(1, slips.length),
      slips,
      rocker: lrv ? [0, 0] : this.rockerJ.map((j) => this.hingeDeg(j)),
      bogie: lrv ? [0, 0] : this.bogieJ.map((j) => this.hingeDeg(j)),
      drawW,
      wheelW,
      batt: cap > 0 ? (wh / cap) * 100 : 0,
      yaw: (this.spin * 180) / Math.PI,
      cmd,
    };
  }

  private attitudeOf(jnt: { qpos: Float64Array } | null) {
    const q = jnt?.qpos;
    if (!q || q.length < 7) return { pitch: 0, roll: 0 };
    const w = q[3];
    const x = q[4];
    const y = q[5];
    const z = q[6];
    const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
    const pitch = Math.asin(clamp(2 * (w * y - z * x), -1, 1));
    return { pitch: (pitch * 180) / Math.PI, roll: (roll * 180) / Math.PI };
  }

  private finishTrial(why: string) {
    const samples = this.trial.samples;
    const peak = (pick: (row: TrialSample) => number) => (samples.length ? Math.max(...samples.map((row) => Math.abs(pick(row)))) : 0);
    let distance = 0;
    for (let i = 1; i < samples.length; i++) distance += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
    const meanSpeed = samples.length ? samples.reduce((a, row) => a + row.speed, 0) / samples.length : 0;
    const meanDraw = samples.length ? samples.reduce((a, row) => a + row.drawW, 0) / samples.length : 0;
    const meanWheelW = samples.length ? samples.reduce((a, row) => a + row.wheelW, 0) / samples.length : 0;
    let energyWh = 0;
    for (let i = 1; i < samples.length; i++) energyWh += (samples[i].drawW * (samples[i].t - samples[i - 1].t)) / 3600;
    const whPerKm = distance > 0.5 ? energyWh / (distance / 1000) : 0;
    const record: TrialRecord = {
      id: `${this.trial.kind}-${Date.now()}`,
      kind: this.trial.kind,
      label: this.trial.label,
      vehicle: this.trial.vehicle,
      at: new Date().toISOString(),
      setup: `${this.trial.setup} Ended: ${why}.`,
      mu: this.trial.mu,
      dir: this.trial.dir < 0 ? -1 : 1,
      samples,
      summary: {
        duration: samples.length ? samples[samples.length - 1].t : 0,
        distance,
        peakPitch: peak((row) => row.pitch),
        peakRoll: peak((row) => row.roll),
        meanSpeed,
        peakSlip: peak((row) => row.slip),
        peakRocker: peak((row) => Math.max(Math.abs(row.rocker[0] ?? 0), Math.abs(row.rocker[1] ?? 0))),
        peakBogie: peak((row) => Math.max(Math.abs(row.bogie[0] ?? 0), Math.abs(row.bogie[1] ?? 0))),
        meanDraw,
        peakDraw: peak((row) => row.drawW),
        meanWheelW,
        peakWheelW: peak((row) => row.wheelW),
        energyWh,
        whPerKm,
        battStart: samples[0]?.batt ?? 0,
        battEnd: samples.length ? samples[samples.length - 1].batt : 0,
      },
    };
    if (samples.length > 2) {
      this.pendingTrial = record;
      this.trialSeq += 1;
      this.note(`${record.label} saved. ${record.summary.duration.toFixed(1)} s.`);
    }
    this.trial.on = false;
    this.trial.samples = [];
    this.restoreSlide();
    this.applyGravity(1.62);
  }

  private shockRead(who: "rover" | "lrv") {
    const names = who === "lrv" ? ["lrv_whl_fl", "lrv_whl_fr", "lrv_whl_rl", "lrv_whl_rr"] : ["wheel_fl", "wheel_fr", "wheel_ml", "wheel_mr", "wheel_rl", "wheel_rr"];
    const radius = who === "lrv" ? 0.503 : 0.252;
    return names.map((n) => {
      const id = this.bodyId[n];
      if (!id) return 0;
      const x = this.data.xpos[id * 3] ?? 0;
      const y = this.data.xpos[id * 3 + 1] ?? 0;
      const z = this.data.xpos[id * 3 + 2] ?? 0;
      return (hfieldHeight(x, y) + radius - z) * 100;
    });
  }

  private readWheelLoad(who: "rover" | "lrv") {
    const loads = who === "lrv" ? [0, 0, 0, 0, 0] : [0, 0, 0, 0, 0, 0];
    const start = who === "lrv" ? 6 : 0;
    const count = who === "lrv" ? 4 : 6;
    if (!this.mujoco.mj_contactForce || this.wheelGeom.length < 10) return loads;
    try {
      const vec = this.data.contact;
      const n = Math.min(this.data.ncon, typeof vec.size === "function" ? vec.size() : this.data.ncon, 64);
      for (let i = 0; i < n; i++) {
        const c = vec.get(i);
        const g1 = Number(c.geom1);
        const g2 = Number(c.geom2);
        let slot = this.wheelGeom.indexOf(g1);
        if (slot < 0) slot = this.wheelGeom.indexOf(g2);
        if (slot >= start && slot < start + count) {
          this.soilForce.fill(0);
          this.mujoco.mj_contactForce(this.model, this.data, i, this.soilForce);
          loads[slot - start] += Math.abs(this.soilForce[0]);
        }
        c.delete?.();
      }
      vec.delete?.();
    } catch {
      return loads;
    }
    return loads;
  }

  private snapshot(): HudSnapshot {
    const solIndex = 184 + Math.floor(this.solSeconds / SOL_SECONDS);
    const tod = ((this.solSeconds % SOL_SECONDS) + SOL_SECONDS) % SOL_SECONDS;
    const hh = Math.floor(tod / 3600);
    const mm = Math.floor((tod % 3600) / 60);
    const ss = Math.floor(tod % 60);
    const pad = (n: number) => n.toString().padStart(2, "0");
    const head = (deg: number) => ((deg % 360) + 360) % 360;
    const rp = this.poses.rover;
    const focus = this.input.vehicle === "lrv" ? this.poses.lrv : rp;
    const focusYaw = this.input.vehicle === "lrv" ? this.lrvYaw : this.yaw;
    let rockRange = 0;
    let rockBearing = 0;
    let rockSize = 0;
    let best = 1e9;
    for (const rock of ROCKS) {
      const dx = rock.x - focus.x;
      const dy = rock.y - focus.y;
      const d = Math.hypot(dx, dy);
      if (d >= best) continue;
      best = d;
      rockRange = d;
      rockBearing = (wrapPi(Math.atan2(dy, dx) - focusYaw) * 180) / Math.PI;
      rockSize = Math.max(rock.sx, rock.sy, rock.sz) * 2;
    }
    let relicName = "none";
    let relicRange = 0;
    let relicBearing = 0;
    let bestRelic = 1e9;
    for (const relic of RELICS) {
      const dx = relic.x - focus.x;
      const dy = relic.y - focus.y;
      const d = Math.hypot(dx, dy);
      if (d >= bestRelic) continue;
      bestRelic = d;
      relicRange = d;
      relicName = `${relic.mission} ${relic.name}`;
      relicBearing = (wrapPi(Math.atan2(dy, dx) - focusYaw) * 180) / Math.PI;
    }
    const riding = this.input.vehicle === "lrv" ? "lrv" : "rover";
    const sinkCm = this.shockRead(riding);
    const loadN = this.readWheelLoad(riding);
    return {
      day: this.input.day,
      gravity: this.grav,
      vehicle: this.input.vehicle,
      cam: this.input.cam,
      contactsOn: this.input.contacts,
      sound: this.input.sound,
      sol: `SOL ${solIndex}`,
      clock: `${pad(hh)}:${pad(mm)}:${pad(ss)}`,
      message: this.message,
      log: this.log.slice(),
      cmdLog: this.cmdLog.slice(),
      plan: this.planned.slice(),
      trial: {
        on: this.trial.on,
        kind: this.trial.kind,
        label: this.trial.on ? this.trial.label : "",
        t: this.trial.on ? this.trial.t : 0,
        limit: this.trial.limit,
        n: this.trial.samples.length,
        seq: this.trialSeq,
        mark: this.trialMark,
        phase: this.trial.on ? this.trial.phase : "",
      },
      running: this.input.running,
      charging: this.input.vehicle === "lrv" ? this.lrvCharging : this.roverCharging,
      roverCharging: this.roverCharging,
      lrvCharging: this.lrvCharging,
      pace: this.input.pace,
      lamps: {
        front: (this.input.vehicle === "lrv" ? this.input.lrvLamps : this.input.roverLamps).front,
        side: (this.input.vehicle === "lrv" ? this.input.lrvLamps : this.input.roverLamps).side,
        rear: (this.input.vehicle === "lrv" ? this.input.lrvLamps : this.input.roverLamps).rear,
      },
      alert: this.alert,
      code: {
        on: this.script !== null,
        line: this.script && this.scriptI < this.script.length ? this.script[this.scriptI].line : 0,
        total: this.script?.length ?? 0,
        note: this.scriptNote,
      },
      task: this.taskState(),
      wp: this.wp,
      phase: this.phase,
      trailR: this.trailR.slice(),
      trailH: this.trailH.slice(),
      rover: {
        mode: this.input.roverMode,
        battery: (this.roverWh / this.roverCap) * 100,
        solarW: this.solarR,
        drawW: this.drawR,
        speed: this.speed,
        heading: head((this.yaw * 180) / Math.PI),
        altitude: 0,
        distance: this.roverDist,
        status: this.roverStatus,
      },
      lrv: {
        mode: this.lrvOrder === "follow" ? "AUTO" : "MANUAL",
        battery: (this.lrvWh / this.lrvCap) * 100,
        solarW: this.solarL,
        drawW: this.drawL,
        speed: this.lrvSpeed,
        heading: head((this.lrvYaw * 180) / Math.PI),
        altitude: 0,
        distance: this.lrvDist,
        status: this.lrvStatus,
      },
      heli: {
        mode: this.input.heliMode,
        battery: (this.heliWh / this.heliCap) * 100,
        solarW: this.solarH,
        drawW: this.heliDraw,
        speed: this.heliSpeed,
        heading: head(this.heliHeading),
        altitude: this.heliAlt,
        distance: this.heliDist,
        status: this.heliStatus,
      },
      dyn: {
        steerDeg: (this.steer[0] * 180) / Math.PI,
        throttle: this.dbg.throttle,
        wpDist: this.wpDist,
        herrDeg: (this.herr * 180) / Math.PI,
        thrustN: this.heliThrust,
        weightN: HELI_MASS * G,
        rpm: this.heliRpm,
        tiltDeg: (this.heliTilt * 180) / Math.PI,
        mmrtgW: MMRTG_W,
        rockRange,
        rockBearing,
        rockSize,
        slip: this.slip,
        slips: this.wheelSlips.slice(),
        wheelRpm: this.wheelRpm,
        posX: focus.x,
        posY: focus.y,
        gradeDeg: this.input.vehicle === "lrv" ? this.lrvGrade : this.gradeDeg,
        pitchDeg: this.attitude().pitch,
        sensePitch: this.sensePitch,
        rollDeg: this.attitude().roll,
        rockerDeg: this.rockerJ.map((j) => this.hingeDeg(j)),
        bogieDeg: this.bogieJ.map((j) => this.hingeDeg(j)),
        sinkCm,
        loadN,
        latG: ((this.input.vehicle === "lrv" ? this.lrvSpeed : this.speed) * (this.input.vehicle === "lrv" ? (this.data.qvel[this.lrvDof + 5] ?? 0) : (this.data.qvel[5] ?? 0))) / 1.62,
        shocks: sinkCm,
        relicName,
        relicRange,
        relicBearing,
      },
    };
  }
}

// Gamepad start is ignored; keyboard and on-screen controls own mode changes.

declare global {
  interface Window {
    __controlsTest?: {
      getYaw: () => number;
      getSpeed: () => number;
      getSteps?: () => number;
      tick?: (frames: number) => void;
      getLrvSpeed?: () => number;
      setKeys?: (codes: string[]) => void;
      hold?: (codes: string[]) => void;
      ride?: (id: "rover" | "lrv") => void;
      setSteer?: (v: number) => void;
      getDbg?: () => { mode: string };
    };
  }
}

export function installProbe(sim: MissionSim) {
  window.__controlsTest = {
    getYaw: () => sim.yaw,
    getSpeed: () => sim.speed,
    getSteps: () => sim.qaSteps(),
    tick: (frames: number) => {
      for (let i = 0; i < frames; i++) sim.frame(0.016);
    },
    getLrvSpeed: () => sim.hud.lrv.speed,
    getDbg: () => sim.dbg,
    hold: (codes: string[]) => {
      sim.input.qa = codes.length ? codes : null;
      sim.input.running = true;
    },
    ride: (id: "rover" | "lrv") => {
      sim.input.vehicle = id;
      sim.input.running = true;
      sim.input.roverMode = "MANUAL";
      sim.input.qa = null;
    },
    setKeys: (codes: string[]) => {
      sim.input.qa = codes.length ? codes : null;
      if (sim.input.qa) {
        sim.input.vehicle = "rover";
        sim.input.roverMode = "MANUAL";
        sim.input.running = true;
      }
    },
    setSteer: (v: number) => {
      sim.input.joyX = clamp(-v, -1, 1);
      sim.input.vehicle = "rover";
      sim.input.roverMode = "MANUAL";
      sim.input.running = true;
    },
  };
}

export async function loadMission(input: Input) {
  const loadMujoco = (await import("@mujoco/mujoco")).default;
  const mujoco = (await loadMujoco()) as unknown as MujocoApi;
  const model = mujoco.MjModel.from_xml_string(buildMissionXml());
  const data = new mujoco.MjData(model);
  const sim = new MissionSim(mujoco, model, data, input);
  sim.settle();
  return sim;
}
