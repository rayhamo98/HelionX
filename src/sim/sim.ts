import { buildMissionXml } from "@/sim/buildXml";
import { parseProgram, type LabLang, type RoverCmd, type Who } from "@/sim/script";
import { hfieldHeight, FIELD_HALF } from "@/sim/moon";
import { CHALLENGES, challengeById } from "@/sim/challenges";
import { RELICS } from "@/sim/relics";
import { HELI_SURVEY, LANDING_PAD, ROCKS, ROVER_WAYPOINTS, type Xy } from "@/sim/terrain";

type Hazard = { name: string; x: number; y: number; r: number; warn: number; stop: number };

const HAZARDS: Hazard[] = (() => {
  const out: Hazard[] = [];
  for (const relic of RELICS) {
    if (relic.kind === "lrv" && Math.hypot(relic.x - 20, relic.y + 1) < 4) continue;
    const name = `${relic.mission} ${relic.name}`;
    const r =
      relic.kind === "surveyor" ? 1.05 : relic.kind === "lm" ? 2.05 : relic.kind === "alsep" ? 0.95 : relic.kind === "lrv" ? 1.9 : 0.45;
    out.push({ name, x: relic.x, y: relic.y, r, warn: 5, stop: 1 });
  }
  out.push({ name: "flag", x: 6.4, y: -4.2, r: 0.2, warn: 5, stop: 1 });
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
  wheelRpm: number;
  posX: number;
  posY: number;
  gradeDeg: number;
  latG: number;
  shocks: number[];
  relicName: string;
  relicRange: number;
  relicBearing: number;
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
  vehicle: "rover" | "lrv" | "heli";
  cam: CamMode;
  contactsOn: boolean;
  sound: boolean;
  sol: string;
  clock: string;
  message: string;
  log: string[];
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
  jnt_dofadr?: Float64Array | number[];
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
    get: (i: number) => { pos: ArrayLike<number>; delete?: () => void };
    delete?: () => void;
  };
  jnt: (name: string) => { qpos: Float64Array; qvel: Float64Array; delete?: () => void };
  delete: () => void;
};
type MujocoApi = {
  mj_step: (m: MjModel, d: MjData) => void;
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
    this.hud = this.snapshot();
  }

  qaSteps() {
    return this.steps;
  }

  settle() {
    this.data.ctrl.fill(0);
    for (let i = 0; i < 240; i++) this.mujoco.mj_step(this.model, this.data);
    this.capturePoses();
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
    if (tap("KeyG")) {
      if (this.input.vehicle === "lrv") {
        this.lrvCharging = !this.lrvCharging;
        this.note(this.lrvCharging ? "Lunar rover arrays charging on their own." : "Lunar rover arrays stowed.");
      } else {
        this.roverCharging = !this.roverCharging;
        this.note(this.roverCharging ? "Perseverance arrays charging on their own." : "Perseverance arrays stowed.");
      }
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
