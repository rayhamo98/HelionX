import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import {
  Moon,
  SunMedium,
  Volume2,
  VolumeX,
} from "lucide-react";
import { CRATERS } from "@/sim/moon";
import { slopeDeg } from "@/sim/plan";
import { Input, installProbe, loadMission, type HudSnapshot, type MissionSim, type TrialKind, type TrialRecord } from "@/sim/sim";
import { CHALLENGES, challengeScript } from "@/sim/challenges";
import { CPP_SCRIPT, SQUARE_SCRIPT, type LabLang } from "@/sim/script";
import { RELICS } from "@/sim/relics";
import { SITES } from "@/sim/sites";
import { createScene, type SceneHandle } from "@/components/mission/createScene";

const EMPTY: HudSnapshot = {
  day: true,
  gravity: 1.62,
  vehicle: "rover",
  cam: "rover",
  contactsOn: false,
  sound: false,
  sol: "SOL 184",
  clock: "11:42:00",
  message: "Compiling the surface model.",
  log: [],
  cmdLog: [],
  plan: [],
  trial: { on: false, kind: "", label: "", phase: "", t: 0, n: 0, seq: 0, mark: 0, limit: 15 },
  running: false,
  charging: false,
  roverCharging: false,
  lrvCharging: false,
  pace: "cruise",
  lamps: { front: false, side: false, rear: false },
  alert: "",
  code: { on: false, line: 0, total: 0, note: "" },
  wp: 0,
  phase: "pad",
  trailR: [],
  trailH: [],
  rover: blank("MANUAL"),
  heli: blank("AUTO"),
  lrv: blank("MANUAL"),
  dyn: {
    steerDeg: 0,
    throttle: 0,
    wpDist: 0,
    herrDeg: 0,
    thrustN: 0,
    weightN: 6.68,
    rpm: 0,
    tiltDeg: 0,
    mmrtgW: 110,
    rockRange: 0,
    rockBearing: 0,
    rockSize: 0,
    slip: 0,
    slips: [0, 0, 0, 0, 0, 0],
    wheelRpm: 0,
    posX: 0,
    posY: 0,
    gradeDeg: 0,
    pitchDeg: 0,
    sensePitch: 0,
    rollDeg: 0,
    rockerDeg: [0, 0],
    bogieDeg: [0, 0],
    sinkCm: [0, 0, 0, 0, 0, 0],
    loadN: [0, 0, 0, 0, 0, 0],
    latG: 0,
    shocks: [0, 0, 0, 0, 0, 0],
    relicName: "—",
    relicRange: 0,
    relicBearing: 0,
  },
  task: {
    id: 1,
    name: "First traverse",
    score: 0,
    total: 6,
    won: false,
    armed: false,
    stations: [],
  },
};

function blank(mode: "AUTO" | "MANUAL" | "CODE"): HudSnapshot["rover"] {
  return { mode, battery: 0, solarW: 0, drawW: 0, speed: 0, heading: 0, altitude: 0, distance: 0, status: "—" };
}

let tone: { ctx: AudioContext; gain: GainNode } | null = null;

function ensureTone() {
  if (tone) {
    if (tone.ctx.state === "suspended") void tone.ctx.resume();
    return tone;
  }
  const ctx = new AudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.value = 62;
  gain.gain.value = 0;
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  tone = { ctx, gain };
  return tone;
}

function lessonFor(line: string, lang: LabLang) {
  const t = line.trim();
  if (!t || t.startsWith("#") || t.startsWith("//")) {
    return lang === "cpp"
      ? "Lines starting with // are comments. The rover skips them. A for-loop body goes inside braces."
      : "Lines starting with # are comments. The rover skips them. Press Tab to indent a loop body four spaces.";
  }
  if (t.startsWith("#include")) return 'include "helionx.hpp" is the lab header. It is not a real flight library.';
  if (t.startsWith("int main") || t.startsWith("void main") || t.startsWith("def ")) {
    return lang === "cpp" ? "int main() wraps the program. The calls inside run in order." : "def main(): wraps the program. Indent every line inside it.";
  }
  if (t.startsWith("for ")) {
    return lang === "cpp"
      ? "for (int side = 0; side < 4; ++side) repeats the braced lines. Keep the count from 1 to 12."
      : "for name in range(n): repeats the indented lines. range(4) runs four times. Keep n from 1 to 12.";
  }
  if (t.includes("vehicle")) return 'vehicle("perseverance") or vehicle("lrv") picks which rover runs the next lines. The camera follows that rover when you press RUN.';
  if (t.includes("drive")) return "drive(meters) rolls that far, then the next line starts. drive(-3) backs up. Stay within 220 m.";
  if (t.includes("turn")) return "turn(degrees) yaws in place. Positive is left. turn(-90) is right.";
  if (t.includes("route")) return "route(east, north) plans with A* before the rover moves. Slope, rocks, and hardware are the cost. goto still just steers around whatever is in front of it.";
  if (t.includes("goto")) return "goto(east, north) is meters from the pad. goto(\"surveyor3\") drives to that object and stops short of it. Poles score only in order, 1 then 2 then 3.";
  if (t.includes("east") || t.includes("west") || t.includes("north") || t.includes("south")) return "east(m), west(m), north(m), and south(m) drive that many meters. East is +x. North is +y.";
  if (t.includes("speed")) return "speed(0.2 to 1) sets motor push for the moves after it. 1 is full trainer torque.";
  if (t.includes("wait")) return "wait(seconds) holds still, from 0 to 30 seconds, then continues.";
  if (t.includes("challenge")) return "challenge(1 to 9) arms the poles. Points count only while a program is running. goto(x, y) drives through a pole.";
  if (t.startsWith("follow") || t.startsWith("stop") || t.includes("follow(") || t.includes("stop(")) return "follow() tells the lunar rover to trail. stop() holds it.";
  if (t.startsWith("return")) return "return 0; ends main. The rover has already run the calls above it.";
  return lang === "cpp"
    ? "Call drive(8); turn(90); goto(14, 4); speed(0.5); or wait(2); One call finishes before the next starts."
    : "Call drive(8), turn(90), goto(14, 4), speed(0.5), or wait(2). One call finishes before the next starts.";
}

function paintLine(line: string, lang: LabLang) {
  const nodes: ReactNode[] = [];
  const re =
    lang === "cpp"
      ? /(\/\/.*)|("[^"]*")|(#\s*include\b|\b(?:int|for|return|void|if|else|while|const)\b)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)(?=\s*\()/g
      : /(#[^\n]*)|("[^"]*"|'[^']*')|\b(for|in|def|return|if|elif|else|while|and|or|not|True|False|None)\b|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)(?=\s*\()/g;
  let i = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(line))) {
    if (m.index > i) nodes.push(<span key={k++}>{line.slice(i, m.index)}</span>);
    const text = m[0];
    const cls = m[1] ? "text-[#6a9955]" : m[2] ? "text-[#ce9178]" : m[3] ? "text-[#569cd6]" : m[4] ? "text-[#b5cea8]" : "text-[#dcdcaa]";
    nodes.push(
      <span key={k++} className={cls}>
        {text}
      </span>,
    );
    i = m.index + text.length;
  }
  if (i < line.length) nodes.push(<span key={k++}>{line.slice(i)}</span>);
  if (!nodes.length) nodes.push(<span key="empty"> </span>);
  return nodes;
}

function LabEditor({
  source,
  lang,
  onChange,
  onLang,
  activeLine,
  status,
  error,
  onRun,
  onStop,
  onExample,
  onClose,
}: {
  source: string;
  lang: LabLang;
  onChange: (value: string) => void;
  onLang: (lang: LabLang) => void;
  activeLine: number;
  status: string;
  error: string;
  onRun: () => void;
  onStop: () => void;
  onExample: () => void;
  onClose: () => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState(0);
  const lines = source.split("\n");
  const cursorLine = source.slice(0, cursor).split("\n").length;
  const mark = activeLine > 0 ? activeLine : cursorLine;
  const note = lessonFor(lines[Math.min(lines.length, Math.max(1, mark)) - 1] ?? "", lang);
  const file = lang === "cpp" ? "rover.cpp" : "rover.py";

  function remember(el: HTMLTextAreaElement) {
    setCursor(el.selectionStart);
  }

  return (
    <div className="overflow-hidden border border-[#3c3c3c] bg-[#1e1e1e] shadow-2xl">
      <div className="flex items-center gap-2 bg-[#252526] px-3 py-1.5">
        <button type="button" aria-label="Close" className="size-2.5 rounded-full bg-[#ff5f57]" onClick={onClose} />
        <span className="size-2.5 rounded-full bg-[#febc2e]" />
        <span className="size-2.5 rounded-full bg-[#28c840]" />
        <span className="ml-1 font-mono text-[11px] tracking-wide text-[#cccccc]">HELIONX LAB</span>
        <div className="ml-auto flex overflow-hidden border border-[#3c3c3c]">
          <button
            type="button"
            className={`px-2 py-0.5 font-mono text-[10px] ${lang === "python" ? "bg-[#569cd6] text-white" : "text-[#cccccc]"}`}
            onClick={() => onLang("python")}
          >
            Python
          </button>
          <button
            type="button"
            className={`px-2 py-0.5 font-mono text-[10px] ${lang === "cpp" ? "bg-[#569cd6] text-white" : "text-[#cccccc]"}`}
            onClick={() => onLang("cpp")}
          >
            C++
          </button>
        </div>
      </div>
      <div className="flex items-end justify-between border-b border-[#3c3c3c] bg-[#1e1e1e] pr-2">
        <div className="border-t-2 border-[#569cd6] px-3 py-1 font-mono text-[12px] text-white">{file}</div>
        <div className="flex gap-1 py-1">
          <button type="button" className="h-7 bg-[#16825d] px-3 font-mono text-[11px] text-white" onClick={onRun}>
            RUN
          </button>
          <button type="button" className="h-7 border border-[#3c3c3c] px-2 font-mono text-[11px] text-[#cccccc]" onClick={onStop}>
            STOP
          </button>
          <button type="button" className="h-7 border border-[#3c3c3c] px-2 font-mono text-[11px] text-[#cccccc]" onClick={onExample}>
            EXAMPLE
          </button>
        </div>
      </div>
      <div className="h-56 overflow-auto">
        <div className="flex min-h-full w-max min-w-full font-mono text-[13px] leading-5">
          <div className="sticky left-0 z-10 w-10 shrink-0 select-none border-r border-white/10 bg-[#1e1e1e] py-2 pr-2 text-right text-[#858585]">
            {lines.map((_, i) => (
              <div key={i} className={i + 1 === mark ? "bg-white/10 text-white" : ""}>
                {i + 1}
              </div>
            ))}
          </div>
          <div className="relative min-h-full">
            {mark > 0 ? (
              <div className="pointer-events-none absolute right-0 left-0 bg-white/[0.06]" style={{ top: 8 + (mark - 1) * 20, height: 20 }} />
            ) : null}
            <pre className="pointer-events-none m-0 px-3 py-2 whitespace-pre text-[#d4d4d4]">
              {lines.map((line, i) => (
                <span key={i}>
                  {paintLine(line, lang)}
                  {i < lines.length - 1 ? "\n" : null}
                </span>
              ))}
            </pre>
            <textarea
              ref={area}
              value={source}
              spellCheck={false}
              wrap="off"
              onChange={(e) => {
                onChange(e.target.value);
                remember(e.target);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Tab") return;
                e.preventDefault();
                const el = e.currentTarget;
                const start = el.selectionStart;
                const pad = lang === "cpp" ? "    " : "    ";
                const next = `${source.slice(0, start)}${pad}${source.slice(el.selectionEnd)}`;
                onChange(next);
                requestAnimationFrame(() => {
                  el.selectionStart = start + pad.length;
                  el.selectionEnd = start + pad.length;
                  setCursor(start + pad.length);
                });
              }}
              onClick={(e) => remember(e.currentTarget)}
              onKeyUp={(e) => remember(e.currentTarget)}
              className="absolute inset-0 m-0 h-full w-full resize-none overflow-hidden bg-transparent px-3 py-2 font-mono text-[13px] leading-5 whitespace-pre text-transparent caret-[#d4d4d4] outline-none"
            />
          </div>
        </div>
      </div>
      <div className={`flex items-center justify-between px-2 py-0.5 font-mono text-[10px] text-white ${error ? "bg-[#a1260d]" : "bg-[#007acc]"}`}>
        <span className="truncate">{error || status}</span>
        <span className="shrink-0 pl-2">
          {lang === "cpp" ? "C++" : "Python"} · Ln {mark}
        </span>
      </div>
      <p className="border-t border-[#3c3c3c] bg-[#252526] px-3 py-2 text-[12px] leading-snug text-[#d4d4d4]">{note}</p>
    </div>
  );
}

function PhoneStick({ input, onDrive }: { input: Input; onDrive: () => void }) {
  const pad = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [show, setShow] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1024px)");
    const apply = () => setShow(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  if (!show) return null;

  function place(clientX: number, clientY: number) {
    const el = pad.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const max = box.width * 0.34;
    let dx = clientX - (box.left + box.width / 2);
    let dy = clientY - (box.top + box.height / 2);
    const mag = Math.hypot(dx, dy) || 1;
    if (mag > max) {
      dx = (dx / mag) * max;
      dy = (dy / mag) * max;
    }
    input.joyX = dx / max;
    input.joyY = -dy / max;
    setKnob({ x: dx, y: dy });
    if (Math.hypot(input.joyX, input.joyY) > 0.15) onDrive();
  }

  function release() {
    input.joyX = 0;
    input.joyY = 0;
    setKnob({ x: 0, y: 0 });
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    place(e.clientX, e.clientY);
  }

  return (
    <div className="absolute bottom-28 left-3 z-30 flex flex-col items-center gap-1">
      <div
        ref={pad}
        onPointerDown={down}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) place(e.clientX, e.clientY);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        className="relative size-32 rounded-full border border-line bg-surface/80"
        style={{ touchAction: "none" }}
        aria-label="Drive stick"
      >
        <div
          className="absolute top-1/2 left-1/2 size-12 rounded-full border border-fg bg-fg/90"
          style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
        />
      </div>
      <span className="font-mono text-[10px] tracking-[0.16em] text-muted">DRIVE</span>
    </div>
  );
}

export function MissionApp() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<Input | null>(null);
  if (!inputRef.current) inputRef.current = new Input();
  const input = inputRef.current;
  const simRef = useRef<MissionSim | null>(null);
  const sceneRef = useRef<SceneHandle | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const [hud, setHud] = useState<HudSnapshot>(EMPTY);
  const [brief, setBrief] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [trials, setTrials] = useState<TrialRecord[]>([]);
  const [codeOpen, setCodeOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [challengeId, setChallengeId] = useState(1);
  const [lang, setLang] = useState<LabLang>("python");
  const [sources, setSources] = useState<Record<LabLang, string>>({ python: SQUARE_SCRIPT, cpp: CPP_SCRIPT });
  const [codeError, setCodeError] = useState("");
  const hudRef = useRef(EMPTY);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("helionx.trials.v1");
      const parsed = raw ? (JSON.parse(raw) as TrialRecord[]) : [];
      if (Array.isArray(parsed)) setTrials(parsed.slice(0, 24));
    } catch {
      setTrials([]);
    }
  }, []);

  useEffect(() => {
    const rec = simRef.current?.takeTrial();
    if (!rec) return;
    setTrials((prev) => {
      if (prev.some((t) => t.id === rec.id)) return prev;
      const next = [rec, ...prev].slice(0, 24);
      localStorage.setItem("helionx.trials.v1", JSON.stringify(next));
      return next;
    });
  }, [hud.trial.seq]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let dead = false;
    let scene: SceneHandle | null = null;
    try {
      scene = createScene(canvas);
      sceneRef.current = scene;
    } catch (err) {
      setError(err instanceof Error ? err.message : "WebGL unavailable");
      setPhase("error");
      return;
    }
    const box = canvas.parentElement;
    const resize = () => {
      if (!box || !scene) return;
      const w = box.clientWidth;
      const h = box.clientHeight;
      scene.resize(w, h);
    };
    resize();
    const ro = new ResizeObserver(resize);
    if (box) ro.observe(box);

    loadMission(input)
      .then((sim) => {
        if (dead) return;
        simRef.current = sim;
        installProbe(sim);
        setPhase("ready");
        setHud(sim.hud);
        hudRef.current = sim.hud;
      })
      .catch((err) => {
        if (dead) return;
        setError(err instanceof Error ? err.message : "MuJoCo failed to start");
        setPhase("error");
      });

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const sim = simRef.current;
      if (sim && scene) {
        try {
          sim.frame(dt);
          scene.render(sim, dt);
        } catch (err) {
          (window as unknown as { __simError?: string }).__simError = err instanceof Error ? err.stack ?? err.message : String(err);
          cancelAnimationFrame(raf);
          return;
        }
        if (input.sound) {
          try {
            const a = ensureTone();
            const level = sim.input.running ? Math.min(0.03, 0.004 + sim.speed * 0.006 + sim.hud.heli.speed * 0.008) : 0;
            a.gain.gain.setTargetAtTime(level, a.ctx.currentTime, 0.08);
          } catch {
            input.sound = false;
          }
        } else if (tone) {
          tone.gain.gain.setTargetAtTime(0, tone.ctx.currentTime, 0.08);
        }
        if (sim.hud !== hudRef.current) {
          hudRef.current = sim.hud;
          setHud(sim.hud);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
        input.running = true;
        setStarted(true);
      }
      input.down(e.code, e.repeat);
    };
    const up = (e: KeyboardEvent) => input.up(e.code);
    const blur = () => input.clearHeld();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      scene?.dispose();
    };
  }, [input]);

  function tap(code: string) {
    input.down(code, false);
    input.up(code);
  }

  function release() {
    input.running = true;
    setStarted(true);
  }

  function runSequence(text: string, language: LabLang = lang) {
    setSources((prev) => ({ ...prev, [language]: text }));
    setLang(language);
    setCodeOpen(true);
    const sim = simRef.current;
    if (!sim) {
      setCodeError("Simulator is still starting.");
      return;
    }
    const err = sim.runScript(text, language);
    setCodeError(err ?? "");
    if (!err) setStarted(true);
  }

  const h = hud;
  const craft = h.vehicle === "lrv" ? h.lrv : h.rover;
  const d = h.dyn;

  return (
    <div className="safe-pad relative h-dvh w-full touch-none overflow-hidden bg-bg text-fg select-none">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 p-3 md:p-4">
        <div className="flex items-start gap-2">
          <div className="pointer-events-auto border border-line bg-surface/45 px-3 py-2 backdrop-blur-[2px]">
            <div className="font-mono text-[10px] tracking-[0.18em] text-muted">HELIONX · TRAINER · {h.vehicle === "lrv" ? "4×4" : "6×6"}</div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-mono text-sm text-fg">{h.sol}</span>
              <span className="font-mono text-sm text-muted">MET {h.clock}</span>
              <span className="font-mono text-[11px] text-muted">g {h.gravity.toFixed(2)}</span>
              <span className={`font-mono text-[11px] ${h.task.won ? "text-fg" : "text-muted"}`}>
                {h.task.armed ? `C${h.task.id} ${h.task.score}/${h.task.total}${h.task.won ? " WIN" : ""}` : ""}
              </span>
            </div>
          </div>
        </div>
        <div className="pointer-events-auto flex items-start gap-2">
          <button
            type="button"
            className="flex h-11 items-center gap-2 border border-line bg-surface/90 px-3 font-mono text-[11px] text-fg"
            onClick={() => {
              input.day = !input.day;
              const pack = input.vehicle === "lrv" ? input.lrvLamps : input.roverLamps;
              const night = !input.day;
              pack.front = night;
              pack.side = night;
              pack.rear = night;
            }}
          >
            {h.day ? <SunMedium className="size-4 text-mars" /> : <Moon className="size-4 text-fg" />}
            {h.day ? "DAY" : "NIGHT"}
          </button>
          <button
            type="button"
            className={`h-11 border px-3 font-mono text-[11px] ${testOpen ? "border-fg bg-fg text-bg" : "border-line bg-surface/90 text-fg"}`}
            onClick={() => {
              setTestOpen((v) => !v);
              setBrief(false);
            }}
          >
            TEST
          </button>
          <button
            type="button"
            className={`h-11 border px-3 font-mono text-[11px] ${brief ? "border-fg bg-fg text-bg" : "border-line bg-surface/90 text-fg"}`}
            onClick={() => {
              setBrief((v) => !v);
              setTestOpen(false);
            }}
          >
            BRIEF
          </button>
          <Minimap hud={h} open={mapOpen} onOpen={() => setMapOpen((v) => !v)} />
        </div>
      </header>

      {h.alert ? (
        <div className="pointer-events-none absolute top-28 right-3 z-20 w-[220px] max-w-[46vw]">
          <div className="border border-mars bg-black/85 px-3 py-2 text-left font-mono text-[11px] leading-snug text-mars">{h.alert}</div>
        </div>
      ) : null}

      <aside className="pointer-events-auto absolute top-[4.6rem] left-3 z-10 hidden max-h-[calc(100%-9.5rem)] w-[250px] overflow-y-auto lg:block">
        <Dynamics hud={h} />
      </aside>

      {mapOpen ? <FieldMap hud={h} onClose={() => setMapOpen(false)} /> : null}

      {testOpen ? (
        <TestBench
          hud={h}
          trials={trials}
          onClose={() => setTestOpen(false)}
          onStart={(kind, dir, mu, speed, seconds) => simRef.current?.beginTrial(kind, dir, mu, speed, seconds)}
          onStop={() => simRef.current?.stopTrial()}
          onDrop={(id) =>
            setTrials((prev) => {
              const next = prev.filter((t) => t.id !== id);
              localStorage.setItem("helionx.trials.v1", JSON.stringify(next));
              return next;
            })
          }
        />
      ) : null}

      {brief ? (
        <div className="absolute inset-x-3 bottom-3 z-30 max-h-[62%] overflow-y-auto border border-line bg-surface p-4 lg:top-36 lg:right-3 lg:bottom-auto lg:left-auto lg:max-h-[calc(100%-12rem)] lg:w-[320px]">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-mono text-[11px] tracking-[0.16em] text-muted">METHODS</h2>
            <button type="button" className="font-mono text-xs text-fg" onClick={() => setBrief(false)}>
              CLOSE
            </button>
          </div>
          <Briefing trials={trials} />
        </div>
      ) : null}

      {codeOpen ? (
        <div className="absolute inset-x-3 bottom-24 z-30 max-h-[82%] overflow-y-auto sm:inset-x-auto sm:right-3 sm:w-[600px]">
          <div className="mb-1">
            <p className="font-mono text-[10px] tracking-[0.16em] text-muted">
              {h.task.armed
                ? h.task.won
                  ? `CHALLENGE ${h.task.id} COMPLETE`
                  : `CHALLENGE ${h.task.id} · ${h.task.score}/${h.task.total}`
                : "CHALLENGE · NOT STARTED"}
            </p>
          </div>
          <LabEditor
            source={sources[lang]}
            lang={lang}
            activeLine={h.code.on ? h.code.line : 0}
            status={h.code.on ? h.code.note : "Ready. RUN sends this file to the rover named in vehicle()."}
            error={codeError}
            onChange={(value) => setSources((prev) => ({ ...prev, [lang]: value }))}
            onLang={setLang}
            onRun={() => runSequence(sources[lang], lang)}
            onStop={() => {
              simRef.current?.stopScript();
              setCodeError("");
            }}
            onExample={() => runSequence(lang === "cpp" ? CPP_SCRIPT : SQUARE_SCRIPT, lang)}
            onClose={() => setCodeOpen(false)}
          />
          <div className="mt-2 border border-line bg-surface/95 p-2">
            <div className="mb-1 font-mono text-[10px] tracking-[0.14em] text-muted">CHALLENGE · START TO DRIVE THE POLES</div>
            <div className="flex flex-wrap gap-1">
              {CHALLENGES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`h-8 min-w-8 border px-2 font-mono text-[11px] ${challengeId === c.id ? "border-fg bg-fg text-bg" : "border-line text-muted"}`}
                  onClick={() => {
                    setChallengeId(c.id);
                    setSources((prev) => ({ ...prev, [lang]: challengeScript(c, false, lang) }));
                    setCodeError("");
                  }}
                >
                  {c.id}
                </button>
              ))}
              <button
                type="button"
                className="h-8 border border-fg bg-fg px-2 font-mono text-[11px] text-bg"
                onClick={() => {
                  const c = CHALLENGES.find((item) => item.id === challengeId) ?? CHALLENGES[0];
                  const tutorial = c.id === 1;
                  const src = challengeScript(c, tutorial, lang);
                  setSources((prev) => ({ ...prev, [lang]: src }));
                  const sim = simRef.current;
                  if (!sim) {
                    setCodeError("Simulator is still starting.");
                    return;
                  }
                  sim.armChallenge(c.id, true);
                  if (!tutorial) {
                    setCodeError("");
                    return;
                  }
                  const err = sim.runScript(src, lang);
                  setCodeError(err ?? "");
                  if (!err) setStarted(true);
                }}
              >
                START
              </button>
            </div>
            <p className="mt-2 text-[11px] leading-snug text-muted">
              Challenge 1 is the tutorial. START fills in the route and drives it. Challenges 2–9 only list the pole coordinates. You write the goto lines, then press RUN. Points count only in order, 1 then 2 then 3. goto("surveyor3") uses that object's coordinates. {SITES.slice(0, 6).map((s) => `${s.id} ${s.x},${s.y}`).join(" · ")}
            </p>
          </div>
        </div>
      ) : null}

      <footer className="absolute inset-x-0 bottom-0 z-10 p-3 md:p-4 lg:pl-[280px]">
        <div className="mb-2 flex items-center justify-between gap-2 border border-line bg-surface/90 px-3 py-2 font-mono text-[11px] lg:hidden">
          <span>ROVER {h.vehicle === "lrv" ? "LRV" : "PER"}</span>
          <span>{craft.speed.toFixed(2)} m/s</span>
          <span>{h.vehicle === "rover" ? `MMRTG ${Math.round(h.dyn.mmrtgW)} W` : `${Math.round(craft.drawW)} W`}</span>
        </div>
        <div className="flex items-end justify-end gap-3">
          <div className="flex min-w-0 flex-1 flex-col items-end gap-2">
            <div className="max-w-full truncate font-mono text-[11px] text-muted">{h.vehicle === "lrv" ? h.lrv.status : h.rover.status}</div>
            <div className="flex flex-wrap justify-end gap-2">
              <Seg on={h.pace === "slow"} label="Slow" onClick={() => { input.pace = "slow"; }} />
              <Seg on={h.pace === "cruise"} label="Cruise" onClick={() => { input.pace = "cruise"; }} />
              <Seg on={h.pace === "climb"} label="Fast" onClick={() => { input.pace = "climb"; }} />
              <Seg on={h.vehicle === "lrv"} label={h.vehicle === "lrv" ? "Lunar rover" : "Perseverance"} onClick={() => tap("KeyL")} />
              <Seg
                on={h.lamps.front}
                label="Front"
                onClick={() => {
                  const pack = input.vehicle === "lrv" ? input.lrvLamps : input.roverLamps;
                  pack.front = !pack.front;
                }}
              />
              <Seg
                on={h.lamps.side}
                label="Sides"
                onClick={() => {
                  const pack = input.vehicle === "lrv" ? input.lrvLamps : input.roverLamps;
                  pack.side = !pack.side;
                }}
              />
              {h.vehicle === "lrv" ? (
                <Seg
                  on={h.lamps.rear}
                  label="Rear"
                  onClick={() => {
                    input.lrvLamps.rear = !input.lrvLamps.rear;
                  }}
                />
              ) : null}
              <Seg on={codeOpen || h.code.on} label="Code" onClick={() => setCodeOpen((v) => !v)} />
              <Seg
                on={h.task.armed}
                label="Challenge"
                onClick={() => setCodeOpen(true)}
              />
              <Seg on={false} label={h.cam === "mast" ? "Mast" : h.cam === "orbit" ? "Orbit" : "Chase"} onClick={() => tap("KeyC")} />
              <IconBtn
                label="Sound"
                onClick={() => {
                  try {
                    ensureTone();
                  } catch {
                    /* ignore */
                  }
                  tap("KeyM");
                }}
              >
                {h.sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
              </IconBtn>
            </div>
          </div>
        </div>
      </footer>

      {started ? <PhoneStick input={input} onDrive={release} /> : null}

      {started ? null : (
        <div className="absolute inset-0 z-20 flex items-end justify-center bg-bg/70 p-4 backdrop-blur-[2px] md:items-center">
          <div className="max-h-[92%] w-full max-w-lg overflow-y-auto border border-line bg-surface p-5 md:p-6">
            <div className="flex items-start justify-between gap-3">
              <p className="font-mono text-[10px] tracking-[0.2em] text-muted">LUNAR DRIVING TRAINER</p>
              <p className="text-right font-mono text-[11px] text-muted">Built by Rimon Hamo</p>
            </div>
            <h1 className="mt-2 font-sans text-3xl font-semibold tracking-tight">HelionX</h1>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Drive Perseverance and a lunar rover on one field. The point is to practice rover motion at lunar gravity and
              send short command sequences from the code window.
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] text-muted">
              <dt>Drive</dt>
              <dd className="text-fg">W S · A D, or Python / C++</dd>
              <dt>Vehicle</dt>
              <dd className="text-fg">L · Perseverance or lunar</dd>
              <dt>Camera</dt>
              <dd className="text-fg">C · chase, orbit, mast</dd>
            </dl>
            {phase === "error" ? <p className="mt-4 text-sm text-mars">{error}</p> : null}
            <button
              type="button"
              disabled={phase !== "ready"}
              onClick={release}
              className="mt-5 h-12 w-full bg-fg font-semibold text-bg disabled:opacity-50"
            >
              {phase === "loading" ? "Compiling physics" : phase === "error" ? "Unavailable" : "Start"}
            </button>
            <p className="mt-3 text-xs leading-relaxed text-muted">
              Perseverance uses the public NASA/JPL-Caltech mesh. The lunar rover is an original model.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function FlightGauge({ hud }: { hud: HudSnapshot }) {
  const d = hud.dyn;
  const lrv = hud.vehicle === "lrv";
  const labels = lrv ? ["FL", "FR", "RL", "RR"] : ["FL", "FR", "ML", "MR", "RL", "RR"];
  return (
    <div className="mt-2 border-t border-white/10 pt-2">
      <div className="font-mono text-[10px] tracking-[0.14em] text-muted">WHEELS, CM</div>
      <div className="mt-1 grid grid-cols-3 gap-x-2 gap-y-0.5 font-mono text-[10px]">
        {labels.map((label, i) => {
          const sink = d.sinkCm[i] ?? 0;
          return (
            <div key={label} className="flex justify-between text-muted">
              <span>{label}</span>
              <span className="text-fg">{sink.toFixed(1)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Dynamics({ hud }: { hud: HudSnapshot }) {
  const d = hud.dyn;
  const lrv = hud.vehicle === "lrv";
  const craft = lrv ? hud.lrv : hud.rover;
  return (
    <div className="flex h-full flex-col gap-2">
      <section className="border border-line/80 bg-surface/80 p-3 backdrop-blur-[2px]">
        <div className="flex items-center justify-between">
          <h2 className="font-sans text-sm font-semibold">{lrv ? "Lunar rover" : "Perseverance"}</h2>
          <span className="font-mono text-[11px] text-muted">{craft.speed.toFixed(2)} m/s</span>
        </div>
        <FlightGauge hud={hud} />
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px]">
          <dt className="text-muted">Rocker L / R</dt>
          <dd className="text-right">{lrv ? "—" : `${d.rockerDeg[0].toFixed(1)}° / ${d.rockerDeg[1].toFixed(1)}°`}</dd>
          <dt className="text-muted">Bogie L / R</dt>
          <dd className="text-right">{lrv ? "—" : `${d.bogieDeg[0].toFixed(1)}° / ${d.bogieDeg[1].toFixed(1)}°`}</dd>
          <dt className="text-muted">Diff sum</dt>
          <dd className="text-right">{lrv ? "—" : `${(d.rockerDeg[0] + d.rockerDeg[1]).toFixed(2)}°`}</dd>
          <dt className="text-muted">Pitch</dt>
          <dd className="text-right">{lrv ? "—" : `${d.pitchDeg.toFixed(1)}°`}</dd>
          <dt className="text-muted">Roll</dt>
          <dd className="text-right">{lrv ? "—" : `${d.rollDeg.toFixed(1)}°`}</dd>
          <dt className="text-muted">Slip</dt>
          <dd className="text-right">{lrv ? "—" : d.slip.toFixed(2)}</dd>
          <dt className="text-muted">Grade</dt>
          <dd className="text-right">{d.gradeDeg.toFixed(1)}°</dd>
          <dt className="text-muted">Heading</dt>
          <dd className="text-right">{craft.heading.toFixed(0)}°</dd>
          <dt className="text-muted">Source</dt>
          <dd className="text-right">{lrv ? "LRV pack" : "MMRTG 110 W"}</dd>
          <dt className="text-muted">Load</dt>
          <dd className="text-right">{craft.drawW.toFixed(0)} W</dd>
        </dl>
        <p className="mt-2 text-[11px] leading-snug text-muted">{craft.status}</p>
      </section>
      <section className="border border-line/80 bg-surface/45 p-3 backdrop-blur-[2px]">
        <div className="font-mono text-[10px] tracking-[0.16em] text-muted">NEAREST NASA HARDWARE</div>
        <p className="mt-1 text-[12px] leading-snug text-fg">{d.relicName}</p>
        <p className="mt-1 font-mono text-[11px] text-muted">
          {d.relicRange.toFixed(0)} m · bearing {d.relicBearing.toFixed(0)}°
        </p>
      </section>
      <section className="border border-line/80 bg-surface/45 p-3 backdrop-blur-[2px]">
        <div className="font-mono text-[10px] tracking-[0.16em] text-muted">LINK</div>
        <p className="mt-1 text-sm text-fg">{hud.message}</p>
      </section>
    </div>
  );
}

function Briefing({ trials }: { trials: TrialRecord[] }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed text-muted">
      <p>
        <span className="text-fg">What this panel is.</span> The methods note. It is here so a number on the screen can be defended, and so nothing is briefed as flight hardware if it is not. Recorded runs are on TEST, not here.
      </p>
      <p>
        <span className="text-fg">The editor is a teaching lab, not NASA code.</span> Switch it between Python and C++. Both are small subsets that compile to the same drive, turn, and goto moves. They are not CPython, not a C++ compiler, and not flight software. Mars rovers are sequenced in the Rover Sequencing and Visualization Program. RUN follows the rover named by vehicle() and points the camera at it. Pressing L only changes the view. Challenge stays off until you press Challenge, pick 1 to 9, and press START. Challenge 1 writes the route and drives it. Challenges 2 to 9 only list the pole coordinates. You write the goto lines, then press RUN. A pole scores only in order, 1 then 2 then 3, and only while that program is running. Manual driving does not score.
      </p>
      <p>
        <span className="text-fg">Vehicle.</span> Mesh and joint origins are the public Perseverance URDF, NASA/JPL-Caltech, nasa-jpl/m2020-urdf-models, release URS307049. That file shipped zero inertias. Total mass is the published 1,025 kg. The split is assumed: chassis 955 kg, 6 kg a wheel, and the rocker, bogie, and steer links making up the rest. The inertias are the old trainer tensor scaled so the total matches. The scene gravity is lunar, 1.62 m/s². A Perseverance test switches the world to 3.71 m/s² for that run only, on this same terrain, so it is not a Mars prediction. Rocker and bogie are the joint angles from the solver. Diff sum is the two rocker angles added, and it stays near zero while the tie holds. Wheel sink is the center against the ground height. Wheel load is the contact normal. Neither is a typed-in soil number. Slip is 1 − v / (ω r). A test holds the body near the speed you pick and records what the suspension and the ground do. Manual drive is separate. Slow is 0.20 m/s, Cruise is 0.60 m/s, Climb is 1.00 m/s.
      </p>
      <p>
        <span className="text-fg">Ground.</span> Synthesized the way JPL lunasynth stacks crater bowls on a base relief. It is not a LOLA tile and not a landing site. The same height function feeds the mesh and the MuJoCo heightfield. The gravel photograph is a repeating surface texture. The stones are solid ellipsoids the size of the mesh. Slide friction is 0.95, or 0.50 on a test. Rolling friction is 0.02 m. Manual drive tops out at 0.20, 0.60, or 1.00 m/s depending on Slow, Cruise, or Fast. A tire leaves a dark pressed line on the surface, behind the wheel. It does not rise up through the tire. Night turns the sun and the fill lights off. The lamps are what you see. {frictionNote(trials)} One slide coefficient is not a soil model. Perseverance holds 1.5 m off the landed hardware and the other rover. Rocks do not stop it. On a challenge the route is checked again about every 1.6 s and the drive slows near that hardware. If it is already too close, it backs up, turns, and plans again.
      </p>
      <p>
        <span className="text-fg">Lunar rover.</span> NASA does not publish an LRV URDF. This one is an original model. The chassis is an assumed 320 kg, not the Apollo empty mass of about 210 kg. The wheels are the Apollo mesh tire: a woven metal carcass with a shallow chevron tread molded into the surface, not blades and not a car tire. Fiberglass fenders sit over them. Seats, a hand controller, and a mesh high-gain dish ride on the tube frame. Both front wheels steer the same way. The real Apollo LRV ran on two silver-zinc batteries, used about 35 to 56 Wh/km, and had no solar arrays. The small panels on the back stay folded. They do not charge the pack. This rover runs on its battery. Perseverance has no arrays. Its source is a constant 110 W MMRTG into an assumed 400 Wh pack. There is no waypoint auto mode. Switch with L. A program started on either rover keeps running on that rover. follow() and stop() are mode orders. drive(), turn(), and goto() after vehicle("lrv") wait their turn. That class is still this teaching Python, not Apollo crew procedure. The mast camera stays level.
      </p>
      <p>
        <span className="text-fg">Hardware park.</span> The Lunar Module beside the flag is the NASA 3D Resources Apollo Lunar Module model. Surveyor, ALSEP, and the retroreflector are original models of equipment NASA left on the Moon. Surveyor and the lander are contact shapes on the body, the legs, and the footpads, not one box of empty air. The flag pole and a second parked lunar rover are solid too. The driven lunar rover is not a duplicate solid at the same spot. The proximity stop holds Perseverance about 1.5 m off that hardware. Rocks do not stop it. That hold is Perseverance only. They are not at their real coordinates. This field is not Tranquility Base.
      </p>
      <p>
        <span className="text-fg">Numbers to quote.</span> East, north, speed, heading, pitch, roll, grade, per-wheel slip, rocker and bogie angle, and the test-page watt-hours. Do not quote a solar wattage for Perseverance. The header says MMRTG. Wheel height is relative, not a shock stroke. Saved runs are on TEST. The side panel follows whichever vehicle you are riding.
      </p>
    </div>
  );
}

function tracesFor(rec: TrialRecord) {
  const s = rec.samples;
  const y0 = s[0]?.y ?? 0;
  const speed = s.map((p) => p.speed);
  const slip = s.map((p) => p.slip);
  if (rec.kind === "straight") {
    return [
      { name: "Speed", color: "#7ec8ff", unit: "m/s", values: speed },
      { name: "Cross-track", color: "#e2b15a", unit: "m", values: s.map((p) => p.y - y0) },
      { name: "Slip", color: "#7dcea0", unit: "ratio", values: slip },
    ];
  }
  if (rec.kind === "grade") {
    return [
      { name: "Grade", color: "#e2b15a", unit: "°", values: s.map((p) => p.grade) },
      { name: "Pitch", color: "#d7e2ea", unit: "°", values: s.map((p) => p.pitch) },
      { name: "Speed", color: "#7ec8ff", unit: "m/s", values: speed },
    ];
  }
  if (rec.kind === "pivot") {
    return [
      { name: "Yaw", color: "#d7e2ea", unit: "°", values: s.map((p) => p.yaw ?? 0) },
      { name: "Speed", color: "#7ec8ff", unit: "m/s", values: speed },
      { name: "Slip", color: "#7dcea0", unit: "ratio", values: slip },
    ];
  }
  if (rec.kind === "coast") {
    return [
      { name: "Speed", color: "#7ec8ff", unit: "m/s", values: speed },
      { name: "Throttle", color: "#e07a5f", unit: "command", values: s.map((p) => p.cmd ?? 0) },
      { name: "Pack", color: "#e2b15a", unit: "W", values: s.map((p) => p.drawW) },
    ];
  }
  return [
    { name: "Speed", color: "#7ec8ff", unit: "m/s", values: speed },
    { name: "Pitch", color: "#d7e2ea", unit: "°", values: s.map((p) => p.pitch) },
    { name: "Slip", color: "#7dcea0", unit: "ratio", values: slip },
  ];
}

function tickText(v: number, span = Math.abs(v)) {
  const a = Math.abs(v);
  if (a < 1e-6) return "0";
  if (span < 0.02 || a < 0.02) return v.toFixed(3);
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

function axisTicks(min: number, max: number) {
  let lo = min;
  let hi = max;
  if (!(hi > lo)) {
    const pad = Math.abs(lo) > 1e-6 ? Math.abs(lo) * 0.25 : 0.1;
    lo -= pad;
    hi += pad;
  }
  const span = hi - lo;
  const rough = span / 3;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const err = rough / mag;
  const step = err >= 7.5 ? 10 * mag : err >= 3.5 ? 5 * mag : err >= 1.5 ? 2 * mag : mag;
  const start = Math.ceil((lo - step * 1e-6) / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= hi + step * 0.01; v += step) ticks.push(Number(v.toFixed(6)));
  return { lo, hi, ticks: ticks.length >= 2 ? ticks : [lo, hi] };
}

function EngPlot({ name, color, unit, values, times }: { name: string; color: string; unit: string; values: number[]; times: number[] }) {
  const n = values.length;
  const t0 = times[0] ?? 0;
  const t1 = times[n - 1] ?? t0 + 1;
  const { lo, hi, ticks } = axisTicks(Math.min(...values), Math.max(...values));
  const left = 46;
  const right = 312;
  const top = 16;
  const bottom = 78;
  const xOf = (i: number) => left + (i / (n - 1)) * (right - left);
  const yOf = (v: number) => bottom - ((v - lo) / (hi - lo || 1)) * (bottom - top);
  const pts = values.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");
  const xTicks = [t0, t0 + (t1 - t0) / 2, t1];
  const zero = lo < 0 && hi > 0 ? yOf(0) : null;
  return (
    <svg viewBox="0 0 320 96" className="h-36 w-full border border-white/10 bg-bg">
      <text x="8" y="11" fill="#d7e2ea" fontSize="8" fontFamily="ui-monospace, monospace">
        {name}
        {unit ? `, ${unit}` : ""}
      </text>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={left} y1={yOf(v)} x2={right} y2={yOf(v)} stroke="#2a343c" strokeWidth="0.6" />
          <text x={left - 4} y={yOf(v) + 2.5} fill="#8ea0ab" fontSize="7" fontFamily="ui-monospace, monospace" textAnchor="end">
            {tickText(v, hi - lo)}
          </text>
        </g>
      ))}
      {zero !== null ? <line x1={left} y1={zero} x2={right} y2={zero} stroke="#5c6b76" strokeWidth="0.7" /> : null}
      <line x1={left} y1={top} x2={left} y2={bottom} stroke="#5c6b76" strokeWidth="0.7" />
      <line x1={left} y1={bottom} x2={right} y2={bottom} stroke="#5c6b76" strokeWidth="0.7" />
      <polyline fill="none" stroke={color} strokeWidth="1.4" points={pts} />
      {xTicks.map((t, i) => {
        const x = left + (i / 2) * (right - left);
        return (
          <text key={`${t}-${i}`} x={x} y="90" fill="#8ea0ab" fontSize="7" fontFamily="ui-monospace, monospace" textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"}>
            {tickText(t)} s
          </text>
        );
      })}
    </svg>
  );
}

function trialStory(rec: TrialRecord) {
  const s = rec.samples;
  const y0 = s[0]?.y ?? 0;
  const x0 = s[0]?.x ?? 0;
  const cross = Math.max(...s.map((p) => Math.abs(p.y - y0)), 0);
  const peakGrade = Math.max(...s.map((p) => Math.abs(p.grade)), 0);
  const yaw = Math.abs(s[s.length - 1]?.yaw ?? 0);
  const moved = Math.hypot((s[s.length - 1]?.x ?? x0) - x0, (s[s.length - 1]?.y ?? y0) - y0);
  let powered = 0;
  let coast = 0;
  for (let i = 1; i < s.length; i++) {
    const step = Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y);
    if (Math.abs(s[i].cmd ?? 0) > 0.05) powered += step;
    else coast += step;
  }
  if (rec.kind === "straight") return `Heading hold on open ground. Cross-track is how far it drifted off the east line. That peaked at ${cross.toFixed(2)} m. Mean speed ${rec.summary.meanSpeed.toFixed(2)} m/s. Slip is wheel spin beyond ground speed.`;
  if (rec.kind === "grade") return `Starts on the crater floor and drives out over the east rim. Peak grade ${peakGrade.toFixed(1)}°. Peak pitch ${rec.summary.peakPitch.toFixed(1)}°. Pitch should rise with the grade, then ease once it is past the rim. Reverse starts just outside and drives back down the same wall.`;
  if (rec.kind === "pivot") return `Turn in place, wheels opposed, no drive command. Yaw changed ${yaw.toFixed(0)}°. The center moved ${moved.toFixed(2)} m. A clean pivot stays near one point. A long move means it drove an arc.`;
  if (rec.kind === "coast") return `Wheels commanded at the flight rate for 12 s, then the motor command is zero. No brake is added. Powered distance ${powered.toFixed(1)} m. Distance after the cut ${coast.toFixed(1)} m.`;
  return `Peak pitch ${rec.summary.peakPitch.toFixed(1)}°. Peak slip ${rec.summary.peakSlip.toFixed(2)}. Mean speed ${rec.summary.meanSpeed.toFixed(2)} m/s.`;
}

function TrialReadout({ rec }: { rec: TrialRecord }) {
  const traces = tracesFor(rec);
  const times = rec.samples.map((p) => p.t);
  return (
    <div className="mt-3 space-y-2">
      {traces.map((t) => (
        <EngPlot key={t.name} name={t.name} color={t.color} unit={t.unit} values={t.values} times={times} />
      ))}
      <p className="text-[10px] leading-snug text-muted">Each plot uses the measured numbers, not a stretch to the tallest line. The left side is the value. The bottom is time from the start of the run. A gray line, when it appears, is zero.</p>
      <p className="mt-2 text-[11px] leading-snug text-fg">{trialStory(rec)}</p>
      <p className="mt-1 text-[11px] leading-snug text-muted">{rec.setup}</p>
      <p className="mt-1 font-mono text-[10px] text-fg">
        Pack {(rec.summary.meanDraw ?? 0).toFixed(0)} W mean, {(rec.summary.peakDraw ?? 0).toFixed(0)} W peak. Wheels {(rec.summary.meanWheelW ?? 0).toFixed(0)} W mean. {(rec.summary.energyWh ?? 0).toFixed(3)} Wh. {(rec.summary.whPerKm ?? 0).toFixed(0)} Wh/km. Battery {(rec.summary.battStart ?? 0).toFixed(1)}% to {(rec.summary.battEnd ?? 0).toFixed(1)}%.
      </p>
    </div>
  );
}

function frictionNote(trials: TrialRecord[]) {
  const forward = trials.filter((t) => t.kind === "straight" && t.dir !== -1 && typeof t.mu === "number");
  const hi = forward.find((t) => Math.abs((t.mu ?? 0) - 0.95) < 0.02);
  const lo = forward.find((t) => Math.abs((t.mu ?? 0) - 0.5) < 0.02);
  if (!hi || !lo) return "Save one forward heading hold at 0.95 and one at 0.50. Distance, mean speed, and peak slip are compared after both exist. No result is written before that.";
  const slip = lo.summary.peakSlip - hi.summary.peakSlip;
  const dist = lo.summary.distance - hi.summary.distance;
  return `Measured, same heading hold, forward. μ 0.95: ${hi.summary.distance.toFixed(1)} m, mean speed ${hi.summary.meanSpeed.toFixed(2)} m/s, peak slip ${hi.summary.peakSlip.toFixed(2)}. μ 0.50: ${lo.summary.distance.toFixed(1)} m, mean speed ${lo.summary.meanSpeed.toFixed(2)} m/s, peak slip ${lo.summary.peakSlip.toFixed(2)}. Lower friction changed distance by ${dist >= 0 ? "+" : ""}${dist.toFixed(1)} m and peak slip by ${slip >= 0 ? "+" : ""}${slip.toFixed(2)}.`;
}

function trialCsv(rec: TrialRecord) {
  const head = ["t_s", "x_m", "y_m", "speed_m_s", "slip", "pitch_deg", "roll_deg", "grade_deg", "rocker_l_deg", "rocker_r_deg", "bogie_l_deg", "bogie_r_deg", "pack_W", "wheel_W", "battery_pct", "yaw_deg", "cmd", "slip_fl", "slip_fr", "slip_ml", "slip_mr", "slip_rl", "slip_rr"];
  const lines = rec.samples.map((s) => {
    const slips = s.slips ?? [];
    const cells = [
      s.t,
      s.x,
      s.y,
      s.speed,
      s.slip,
      s.pitch,
      s.roll,
      s.grade,
      s.rocker[0] ?? 0,
      s.rocker[1] ?? 0,
      s.bogie[0] ?? 0,
      s.bogie[1] ?? 0,
      s.drawW,
      s.wheelW,
      s.batt,
      s.yaw ?? 0,
      s.cmd ?? 0,
      slips[0] ?? 0,
      slips[1] ?? 0,
      slips[2] ?? 0,
      slips[3] ?? 0,
      slips[4] ?? 0,
      slips[5] ?? 0,
    ];
    return cells.map((n) => Number(n).toFixed(4)).join(",");
  });
  const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `helionx-${rec.kind}-mu${(rec.mu ?? 0).toFixed(2)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function TestBench({
  hud,
  trials,
  onClose,
  onStart,
  onStop,
  onDrop,
}: {
  hud: HudSnapshot;
  trials: TrialRecord[];
  onClose: () => void;
  onStart: (kind: TrialKind, dir: 1 | -1, mu: number, speed: number, seconds: number) => void;
  onStop: () => void;
  onDrop: (id: string) => void;
}) {
  const [a, setA] = useState(trials[0]?.id ?? "");
  const [b, setB] = useState(trials[1]?.id ?? "");
  const [openId, setOpenId] = useState(trials[0]?.id ?? "");
  const [dir, setDir] = useState<1 | -1>(1);
  const [mu, setMu] = useState<0.95 | 0.5>(0.95);
  const [speed, setSpeed] = useState(0.4);
  const [seconds, setSeconds] = useState(15);
  const speeds = [
    { v: 0.04, name: "Flight" },
    { v: 0.15, name: "Slow" },
    { v: 0.4, name: "Cruise" },
    { v: 0.8, name: "Fast" },
  ];
  const times = [
    { n: 5, name: "5 sec" },
    { n: 10, name: "10 sec" },
    { n: 15, name: "15 sec" },
    { n: 30, name: "30 sec" },
    { n: 45, name: "45 sec" },
    { n: 60, name: "1 min" },
  ];
  const left = trials.find((t) => t.id === a);
  const right = trials.find((t) => t.id === b);
  const open = trials.find((t) => t.id === openId) ?? trials[0];
  const kinds: { id: TrialKind; label: string; about: string }[] = [
    { id: "straight", label: "Heading hold", about: "Flat ground, stay on a line" },
    { id: "grade", label: "Rim climb", about: "From the crater floor, up and out" },
    { id: "pivot", label: "Turn in place", about: "Flat ground, yaw 180°" },
    { id: "coast", label: "Throttle cut", about: "Flat ground, then roll" },
    { id: "rock", label: "Rock climb", about: "Flat ground, 12 stones" },
    { id: "manual", label: "Record while I drive", about: "Starts now" },
  ];
  const countdown = hud.trial.on && hud.trial.phase === "arm" ? Math.max(0, Math.ceil(3 - hud.trial.t)) : 0;
  const cell = (n: number, unit: string, d = 1) => `${n.toFixed(d)}${unit}`;
  const delta = (p: number, q: number, unit: string, d = 1) => `${(p - q >= 0 ? "+" : "")}${(p - q).toFixed(d)}${unit}`;
  return (
    <div className="absolute inset-x-3 bottom-3 z-30 max-h-[78%] overflow-y-auto border border-line bg-surface p-4 lg:top-36 lg:right-3 lg:bottom-auto lg:left-auto lg:max-h-[calc(100%-10rem)] lg:w-[520px]">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-mono text-[11px] tracking-[0.16em] text-muted">MODEL TESTS</h2>
        <button type="button" className="font-mono text-xs text-fg" onClick={onClose}>
          CLOSE
        </button>
      </div>
      <p className="text-[12px] leading-snug text-muted">
        Pick a direction, a speed, and a time. The run starts after a 3 second hold. Flight is the real Perseverance traverse rate.
      </p>
      <p className="mt-2 text-[12px] leading-snug text-fg">{frictionNote(trials)}</p>
      <p className="mt-3 font-mono text-[10px] tracking-[0.16em] text-muted">DIRECTION</p>
      <div className="mt-1.5 flex gap-1.5">
        <button type="button" onClick={() => setDir(1)} className={`h-8 flex-1 border font-mono text-[11px] ${dir > 0 ? "border-fg bg-fg text-bg" : "border-line text-fg"}`}>
          Forward
        </button>
        <button type="button" onClick={() => setDir(-1)} className={`h-8 flex-1 border font-mono text-[11px] ${dir < 0 ? "border-fg bg-fg text-bg" : "border-line text-fg"}`}>
          Reverse
        </button>
      </div>
      <p className="mt-3 font-mono text-[10px] tracking-[0.16em] text-muted">SPEED</p>
      <div className="mt-1.5 flex gap-1.5">
        {speeds.map((s) => (
          <button key={s.v} type="button" onClick={() => setSpeed(s.v)} className={`h-11 flex-1 border font-mono text-[11px] leading-tight ${speed === s.v ? "border-fg bg-fg text-bg" : "border-line text-fg"}`}>
            <span className="block">{s.name}</span>
            <span className="block text-[9px] opacity-80">{s.v.toFixed(2)} m/s</span>
          </button>
        ))}
      </div>
      <p className="mt-3 font-mono text-[10px] tracking-[0.16em] text-muted">TIME</p>
      <div className="mt-1.5 flex gap-1.5">
        {times.map((t) => (
          <button key={t.n} type="button" onClick={() => setSeconds(t.n)} className={`h-8 flex-1 border font-mono text-[10px] ${seconds === t.n ? "border-fg bg-fg text-bg" : "border-line text-fg"}`}>
            {t.name}
          </button>
        ))}
      </div>
      <p className="mt-3 font-mono text-[10px] tracking-[0.16em] text-muted">GROUND</p>
      <div className="mt-1.5 flex gap-1.5">
        <button type="button" onClick={() => setMu(0.95)} className={`h-8 flex-1 border font-mono text-[11px] ${mu === 0.95 ? "border-fg bg-fg text-bg" : "border-line text-fg"}`}>
          Firm · μ 0.95
        </button>
        <button type="button" onClick={() => setMu(0.5)} className={`h-8 flex-1 border font-mono text-[11px] ${mu === 0.5 ? "border-fg bg-fg text-bg" : "border-line text-fg"}`}>
          Loose · μ 0.50
        </button>
      </div>
      <p className="mt-2 font-mono text-[11px] text-fg">
        {dir > 0 ? "Forward" : "Reverse"} · {speeds.find((s) => s.v === speed)?.name} {speed.toFixed(2)} m/s · {seconds === 60 ? "1 min" : `${seconds} sec`} · {mu === 0.95 ? "firm ground" : "loose ground"}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {kinds.map((k) => (
          <button key={k.id} type="button" disabled={hud.trial.on} onClick={() => onStart(k.id, dir, mu, speed, seconds)} className="border border-line bg-bg px-2 py-1.5 text-left disabled:opacity-40">
            <span className="block font-mono text-[11px] text-fg">{k.label}</span>
            <span className="block text-[10px] text-muted">{k.about}</span>
          </button>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between font-mono text-[11px]">
        <span className="text-muted">
          {hud.trial.on
            ? countdown > 0
              ? `${hud.trial.label} · starts in ${countdown} s`
              : `${hud.trial.label} · ${Math.max(0, hud.trial.limit - hud.trial.t).toFixed(0)} s left`
            : "Idle"}
        </span>
        <button type="button" disabled={!hud.trial.on} onClick={onStop} className="h-8 border border-line px-3 text-fg disabled:opacity-40">
          Stop
        </button>
      </div>
      {open && open.samples.length > 2 ? <TrialReadout rec={open} /> : null}
      <div className="mt-3 font-mono text-[10px] tracking-[0.16em] text-muted">SAVED</div>
      <ul className="mt-1 max-h-36 space-y-1 overflow-y-auto">
        {trials.length === 0 ? <li className="text-[12px] text-muted">No runs saved yet.</li> : null}
        {trials.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 border border-white/10 px-2 py-1 font-mono text-[10px]">
            <button type="button" className="min-w-0 truncate text-left text-fg" onClick={() => setOpenId(t.id)}>
              {t.label} · {t.summary.distance.toFixed(1)} m · slip {t.summary.peakSlip.toFixed(2)}
            </button>
            <button type="button" className="text-muted" onClick={() => trialCsv(t)}>
              csv
            </button>
            <button type="button" className="text-muted" onClick={() => onDrop(t.id)}>
              drop
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[10px]">
        <select className="h-8 border border-line bg-bg px-1 text-fg" value={a} onChange={(e) => setA(e.target.value)}>
          <option value="">Compare A</option>
          {trials.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label} {t.summary.duration.toFixed(0)}s
            </option>
          ))}
        </select>
        <select className="h-8 border border-line bg-bg px-1 text-fg" value={b} onChange={(e) => setB(e.target.value)}>
          <option value="">Compare B</option>
          {trials.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label} {t.summary.duration.toFixed(0)}s
            </option>
          ))}
        </select>
      </div>
      {left && right ? (
        <table className="mt-2 w-full font-mono text-[10px] text-muted">
          <thead>
            <tr className="text-left text-fg">
              <th className="py-1"></th>
              <th>A</th>
              <th>B</th>
              <th>A−B</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ["Time", left.summary.duration, right.summary.duration, " s", 1],
                ["Distance", left.summary.distance, right.summary.distance, " m", 1],
                ["Mean speed", left.summary.meanSpeed, right.summary.meanSpeed, " m/s", 2],
                ["Peak pitch", left.summary.peakPitch, right.summary.peakPitch, "°", 1],
                ["Peak roll", left.summary.peakRoll, right.summary.peakRoll, "°", 1],
                ["Peak slip", left.summary.peakSlip, right.summary.peakSlip, "", 2],
                ["Peak rocker", left.summary.peakRocker, right.summary.peakRocker, "°", 1],
                ["Peak bogie", left.summary.peakBogie, right.summary.peakBogie, "°", 1],
                ["Mean pack", left.summary.meanDraw ?? 0, right.summary.meanDraw ?? 0, " W", 0],
                ["Peak pack", left.summary.peakDraw ?? 0, right.summary.peakDraw ?? 0, " W", 0],
                ["Mean wheels", left.summary.meanWheelW ?? 0, right.summary.meanWheelW ?? 0, " W", 0],
                ["Pack energy", left.summary.energyWh ?? 0, right.summary.energyWh ?? 0, " Wh", 3],
                ["Wh/km", left.summary.whPerKm ?? 0, right.summary.whPerKm ?? 0, "", 0],
                ["Battery end", left.summary.battEnd ?? 0, right.summary.battEnd ?? 0, "%", 1],
              ] as [string, number, number, string, number][]
            ).map(([name, p, q, unit, d]) => (
              <tr key={name}>
                <td className="py-0.5">{name}</td>
                <td>{cell(p, unit, d)}</td>
                <td>{cell(q, unit, d)}</td>
                <td>{delta(p, q, unit, d)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

function Seg({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-11 border px-3 font-mono text-[11px] ${on ? "border-fg bg-fg text-bg" : "border-line bg-surface/90 text-fg"}`}
    >
      {label}
    </button>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="flex h-11 w-11 items-center justify-center border border-line bg-surface/90 text-fg">
      {children}
    </button>
  );
}

function Hold({ label, value, onHold }: { label: string; value: number; onHold: (v: number) => void }) {
  return (
    <button
      type="button"
      className="h-11 border border-line bg-surface/90 px-4 font-mono text-[11px] text-fg"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(value);
      }}
      onPointerUp={() => onHold(0)}
      onPointerCancel={() => onHold(0)}
    >
      {label}
    </button>
  );
}

function FieldMap({ hud, onClose }: { hud: HudSnapshot; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, z: 1.4 });
  const drag = useRef<{ px: number; py: number; x: number; y: number; moved: boolean } | null>(null);
  const [pick, setPick] = useState("Drag to look around. Scroll to zoom. Click a site.");

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const span = 260 / view.z;
    const scale = w / span;
    const cx = hud.dyn.posX + view.x;
    const cy = hud.dyn.posY + view.y;
    const X = (x: number) => w / 2 + (x - cx) * scale;
    const Y = (y: number) => h / 2 - (y - cy) * scale;
    ctx.fillStyle = "#10161c";
    ctx.fillRect(0, 0, w, h);
    const step = 10;
    const x0s = Math.floor((cx - span) / step) * step;
    const y0s = Math.floor((cy - span) / step) * step;
    for (let x = x0s; x < cx + span; x += step) {
      for (let y = y0s; y < cy + span; y += step) {
        const deg = slopeDeg(x, y, step);
        if (deg < 4) continue;
        ctx.fillStyle = `rgba(196, 122, 64, ${Math.min(0.42, deg / 36)})`;
        ctx.fillRect(X(x), Y(y + step), Math.max(2, step * scale), Math.max(2, step * scale));
      }
    }
    ctx.strokeStyle = "#24303a";
    ctx.lineWidth = 1;
    const x0 = Math.floor((cx - span) / 20) * 20;
    const y0 = Math.floor((cy - span) / 20) * 20;
    for (let x = x0; x < cx + span; x += 20) {
      ctx.beginPath();
      ctx.moveTo(X(x), 0);
      ctx.lineTo(X(x), h);
      ctx.stroke();
    }
    for (let y = y0; y < cy + span; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, Y(y));
      ctx.lineTo(w, Y(y));
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(90, 170, 120, 0.28)";
    ctx.lineWidth = Math.max(10, 22 * scale);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    hud.trailR.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#7dcea0";
    ctx.beginPath();
    hud.trailR.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
    ctx.stroke();
    if (hud.plan.length > 1) {
      ctx.strokeStyle = "#7ec8ff";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      hud.plan.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.lineWidth = 1;
    for (const c of CRATERS) {
      ctx.strokeStyle = "rgba(190,180,160,0.45)";
      ctx.beginPath();
      ctx.arc(X(c.x), Y(c.y), Math.max(3, c.r * scale), 0, Math.PI * 2);
      ctx.stroke();
    }
    const seen = (x: number, y: number) => hud.trailR.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < 196);
    ctx.font = "12px ui-monospace, monospace";
    for (const site of SITES) {
      const on = seen(site.x, site.y);
      ctx.fillStyle = on ? "#e7c56a" : "#5a5148";
      ctx.beginPath();
      ctx.arc(X(site.x), Y(site.y), on ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (on || view.z > 1.6) {
        ctx.fillStyle = on ? "#f4f1ea" : "#8a847c";
        ctx.fillText(site.id, X(site.x) + 7, Y(site.y) - 7);
      }
    }
    for (const st of hud.task.stations) {
      ctx.fillStyle = st.hit ? "#7dcea0" : "#f0d78c";
      ctx.fillRect(X(st.x) - 3, Y(st.y) - 3, 6, 6);
    }
    const hdg = ((hud.vehicle === "lrv" ? hud.lrv.heading : hud.rover.heading) * Math.PI) / 180;
    ctx.save();
    ctx.translate(X(hud.dyn.posX), Y(hud.dyn.posY));
    ctx.rotate(Math.PI / 2 - hdg);
    ctx.fillStyle = "#f4f7fa";
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(-6, 7);
    ctx.fill();
    ctx.restore();
  }, [hud, view]);

  function metersAt(e: PointerEvent<HTMLCanvasElement>) {
    const canvas = e.currentTarget;
    const r = canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * canvas.width;
    const py = ((e.clientY - r.top) / r.height) * canvas.height;
    const span = 260 / view.z;
    const scale = canvas.width / span;
    const mx = hud.dyn.posX + view.x + (px - canvas.width / 2) / scale;
    const my = hud.dyn.posY + view.y - (py - canvas.height / 2) / scale;
    return { mx, my };
  }

  return (
    <div className="pointer-events-auto absolute top-20 right-3 z-30 w-[min(460px,94vw)] border border-line bg-[#10161c]/95 p-2">
      <div className="mb-1 flex items-center justify-between">
        <p className="font-mono text-[10px] tracking-[0.16em] text-muted">SURFACE MAP · EAST / NORTH</p>
        <button type="button" className="font-mono text-[11px] text-fg" onClick={onClose}>
          CLOSE
        </button>
      </div>
      <canvas
        ref={ref}
        width={640}
        height={420}
        className="h-auto w-full touch-none border border-white/10"
        onPointerDown={(e) => {
          drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.px;
          const dy = e.clientY - d.py;
          if (dx * dx + dy * dy > 16) d.moved = true;
          const span = 260 / view.z;
          const scale = 640 / span;
          const rect = e.currentTarget.getBoundingClientRect();
          const k = 640 / rect.width;
          setView((v) => ({ ...v, x: d.x - (dx * k) / scale, y: d.y + (dy * k) / scale }));
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d || d.moved) return;
          const { mx, my } = metersAt(e);
          let best = "";
          let bestD = 10;
          const seen = (x: number, y: number) => hud.trailR.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < 196);
          for (const site of SITES) {
            const dist = Math.hypot(site.x - mx, site.y - my);
            if (dist < bestD) {
              bestD = dist;
              best = `${site.name} · E ${site.x} m · N ${site.y} m · ${seen(site.x, site.y) ? "scanned" : "not scanned yet"}`;
            }
          }
          setPick(best || `E ${mx.toFixed(0)} m · N ${my.toFixed(0)} m`);
        }}
        onWheel={(e) => {
          e.preventDefault();
          const next = Math.max(0.45, Math.min(4, view.z * (e.deltaY > 0 ? 0.9 : 1.1)));
          setView((v) => ({ ...v, z: next }));
        }}
      />
      <p className="mt-1 font-mono text-[11px] text-muted">{pick}</p>
    </div>
  );
}

function Minimap({ hud, open, onOpen }: { hud: HudSnapshot; open: boolean; onOpen: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#10161c";
    ctx.fillRect(0, 0, w, h);
    const span = 180;
    const s = w / span;
    const cx = hud.dyn.posX;
    const cy = hud.dyn.posY;
    const X = (x: number) => w / 2 + (x - cx) * s;
    const Y = (y: number) => h / 2 - (y - cy) * s;
    ctx.strokeStyle = "#24303a";
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.strokeStyle = "rgba(90, 170, 120, 0.35)";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    hud.trailR.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
    ctx.stroke();
    if (hud.plan.length > 1) {
      ctx.strokeStyle = "#7ec8ff";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      hud.plan.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    }
    ctx.strokeStyle = "rgba(180,170,150,0.7)";
    for (const c of CRATERS) {
      ctx.beginPath();
      ctx.arc(X(c.x), Y(c.y), Math.max(2, c.r * s), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = "#e7c56a";
    for (const relic of RELICS) {
      ctx.fillRect(X(relic.x) - 2, Y(relic.y) - 2, 4, 4);
    }
    ctx.fillStyle = "#e7c56a";
    for (const st of hud.task.stations) {
      ctx.fillStyle = st.hit ? "#7dcea0" : "#e7c56a";
      ctx.beginPath();
      ctx.arc(X(st.x), Y(st.y), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#f4f7fa";
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2 - 6);
    ctx.lineTo(w / 2 + 4, h / 2 + 5);
    ctx.lineTo(w / 2 - 4, h / 2 + 5);
    ctx.fill();
  }, [hud]);
  return (
    <button type="button" onClick={onOpen} aria-label="Open map" aria-pressed={open} className={`border ${open ? "border-fg" : "border-line"}`}>
      <canvas ref={ref} width={176} height={176} className="pointer-events-none h-14 w-14 md:h-28 md:w-28" />
    </button>
  );
}
