import { siteById } from "@/sim/sites";

export type Who = "rover" | "lrv";

export type RoverCmd =
  | { op: "drive"; meters: number; line: number; who: Who }
  | { op: "turn"; deg: number; line: number; who: Who }
  | { op: "goto"; x: number; y: number; line: number; who: Who }
  | { op: "route"; x: number; y: number; line: number; who: Who }
  | { op: "cardinal"; dir: "n" | "s" | "e" | "w"; meters: number; line: number; who: Who }
  | { op: "speed"; value: number; line: number }
  | { op: "wait"; seconds: number; line: number; who: Who }
  | { op: "challenge"; id: number; line: number }
  | { op: "lrv"; method: "follow" | "stop"; line: number };

export const SQUARE_SCRIPT = `# rover.py — Python for this rover, not NASA flight code.
# drive(meters) and turn(degrees) finish before the next line.
# Positive turn is left. vehicle() picks the rover.

vehicle("perseverance")
speed(0.45)

for side in range(4):
    drive(8)
    turn(90)

vehicle("lrv")
drive(6)
turn(-90)
drive(6)
`;

export const CRATER_SCRIPT = `# x and y are meters from the pad.
speed(0.45)
goto(40, 16)
`;

export const CPP_SCRIPT = `// rover.cpp — HelionX lab. A small C++ subset, not NASA flight software.
#include "helionx.hpp"

int main() {
    vehicle("perseverance");
    speed(0.45);
    for (int side = 0; side < 4; ++side) {
        drive(8);
        turn(90);
    }
    vehicle("lrv");
    drive(6);
    turn(-90);
    drive(6);
    return 0;
}
`;


function unwrapMain(src: string) {
  const lines = src.split(/\r?\n/);
  const idx = lines.findIndex((raw) => /^\s*def\s+(main|run)\s*\(\s*\)\s*:/.test(raw.replace(/#.*/, "")));
  if (idx < 0) return src;
  return lines
    .map((raw, i) => {
      if (i <= idx) return "";
      if (raw.startsWith("    ")) return raw.slice(4);
      if (raw.startsWith("\t")) return raw.slice(1);
      return raw;
    })
    .join("\n");
}

function pushCall(
  cmds: RoverCmd[],
  who: Who,
  name: string,
  nums: number[],
  str: string | null,
  line: number,
): { who: Who } | { error: string } {
  if (name === "vehicle") {
    const w = str ?? "";
    if (w === "lrv" || w === "lunar") return { who: "lrv" };
    if (w === "rover" || w === "perseverance" || w === "percy") return { who: "rover" };
    return { error: `Line ${line}: vehicle("perseverance") or vehicle("lrv")` };
  }
  if (name === "drive") {
    if (nums.length !== 1) return { error: `Line ${line}: drive(meters)` };
    if (Math.abs(nums[0]) > 220) return { error: `Line ${line}: keep drive within 220 m` };
    cmds.push({ op: "drive", meters: nums[0], line, who });
    return { who };
  }
  if (name === "turn") {
    if (nums.length !== 1) return { error: `Line ${line}: turn(degrees)` };
    if (Math.abs(nums[0]) > 360) return { error: `Line ${line}: keep a turn within 360°` };
    cmds.push({ op: "turn", deg: nums[0], line, who });
    return { who };
  }
  if (name === "goto" || name === "route") {
    if (str && nums.length === 0) {
      const site = siteById(str);
      if (!site) return { error: `Line ${line}: unknown site "${str}". Try surveyor3, flag, lm, alsep, retro, pad.` };
      cmds.push({ op: name, x: site.x, y: site.y, line, who });
      return { who };
    }
    if (nums.length !== 2) return { error: `Line ${line}: ${name}(east, north) or ${name}("surveyor3")` };
    if (Math.hypot(nums[0], nums[1]) > 320) return { error: `Line ${line}: that point is off the map` };
    cmds.push({ op: name, x: nums[0], y: nums[1], line, who });
    return { who };
  }
  if (name === "north" || name === "south" || name === "east" || name === "west") {
    if (nums.length !== 1) return { error: `Line ${line}: ${name}(meters)` };
    if (nums[0] <= 0 || nums[0] > 220) return { error: `Line ${line}: keep ${name} within 220 m` };
    const dir = name === "north" ? "n" : name === "south" ? "s" : name === "east" ? "e" : "w";
    cmds.push({ op: "cardinal", dir, meters: nums[0], line, who });
    return { who };
  }
  if (name === "speed") {
    if (nums.length !== 1) return { error: `Line ${line}: speed(0.2 to 1)` };
    cmds.push({ op: "speed", value: Math.max(0.2, Math.min(1, nums[0])), line });
    return { who };
  }
  if (name === "wait") {
    if (nums.length !== 1) return { error: `Line ${line}: wait(seconds)` };
    if (nums[0] < 0 || nums[0] > 30) return { error: `Line ${line}: wait is 0 to 30 s` };
    cmds.push({ op: "wait", seconds: nums[0], line, who });
    return { who };
  }
  if (name === "challenge") {
    if (nums.length !== 1) return { error: `Line ${line}: challenge(1 to 9)` };
    if (nums[0] < 1 || nums[0] > 9) return { error: `Line ${line}: challenges are 1 to 9` };
    cmds.push({ op: "challenge", id: nums[0], line });
    return { who };
  }
  if (name === "follow" || name === "stop") {
    if (nums.length || str) return { error: `Line ${line}: ${name}()` };
    cmds.push({ op: "lrv", method: name, line });
    return { who };
  }
  return { error: `Line ${line}: unknown call ${name}(). Use drive, turn, goto, route, north, south, east, west, wait, speed, vehicle, challenge.` };
}

function parseCall(text: string, line: number): { name: string; nums: number[]; str: string | null } | { error: string } {
  const m = text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*$/);
  if (!m) return { error: `Line ${line}: write a call, like drive(8) or turn(90).` };
  const name = m[1].toLowerCase();
  const inside = m[2].trim();
  if (!inside) return { name, nums: [], str: null };
  const nums: number[] = [];
  let str: string | null = null;
  for (const part of inside.split(",").map((s) => s.trim()).filter(Boolean)) {
    const quoted = part.match(/^["']([A-Za-z0-9_]+)["']$/);
    if (quoted) {
      str = quoted[1].toLowerCase();
      continue;
    }
    const v = Number(part);
    if (!Number.isFinite(v)) return { error: `Line ${line}: ${name}() needs a number, not ${part}` };
    nums.push(v);
  }
  return { name, nums, str };
}

function legacyLine(raw: string, line: number, who: Who, cmds: RoverCmd[]): { who: Who } | { error: string } {
  const p = raw.split(/[\s,]+/);
  const op = p[0].toLowerCase();
  const n = (k: number) => {
    const v = Number(p[k]);
    return Number.isFinite(v) ? v : null;
  };
  if (op === "vehicle") {
    const w = (p[1] ?? "").toLowerCase();
    if (p.length !== 2 || (w !== "lrv" && w !== "lunar" && w !== "rover" && w !== "perseverance" && w !== "percy")) {
      return { error: `Line ${line}: vehicle("perseverance") or vehicle("lrv")` };
    }
    return { who: w === "lrv" || w === "lunar" ? "lrv" : "rover" };
  }
  if (op === "drive") {
    const meters = n(1);
    if (meters === null || p.length !== 2) return { error: `Line ${line}: drive(meters)` };
    return pushCall(cmds, who, "drive", [meters], null, line);
  }
  if (op === "turn") {
    const deg = n(1);
    if (deg === null || p.length !== 2) return { error: `Line ${line}: turn(degrees)` };
    return pushCall(cmds, who, "turn", [deg], null, line);
  }
  if (op === "goto" || op === "route") {
    const x = n(1);
    const y = n(2);
    if (x === null || y === null || p.length !== 3) return { error: `Line ${line}: ${op}(x, y)` };
    return pushCall(cmds, who, op, [x, y], null, line);
  }
  if (op === "speed") {
    const value = n(1);
    if (value === null || p.length !== 2) return { error: `Line ${line}: speed(0.2 to 1)` };
    return pushCall(cmds, who, "speed", [value], null, line);
  }
  if (op === "wait") {
    const seconds = n(1);
    if (seconds === null || p.length !== 2) return { error: `Line ${line}: wait(seconds)` };
    return pushCall(cmds, who, "wait", [seconds], null, line);
  }
  if (op === "challenge") {
    const id = n(1);
    if (id === null || p.length !== 2) return { error: `Line ${line}: challenge(1 to 9)` };
    return pushCall(cmds, who, "challenge", [id], null, line);
  }
  if (op === "lrv") {
    const method = (p[1] ?? "").toLowerCase();
    if (method === "follow" || method === "stop") return pushCall(cmds, who, method, [], null, line);
    if (method === "drive") {
      const meters = n(2);
      if (meters === null) return { error: `Line ${line}: drive(meters)` };
      return pushCall(cmds, "lrv", "drive", [meters], null, line);
    }
    if (method === "turn") {
      const deg = n(2);
      if (deg === null) return { error: `Line ${line}: turn(degrees)` };
      return pushCall(cmds, "lrv", "turn", [deg], null, line);
    }
    if (method === "goto" || method === "route") {
      const x = n(2);
      const y = n(3);
      if (x === null || y === null) return { error: `Line ${line}: ${method}(x, y)` };
      return pushCall(cmds, "lrv", method, [x, y], null, line);
    }
  }
  return { error: `Line ${line}: write drive(8), turn(90), or a for loop.` };
}

export function parseRoverScript(src: string, defaultWho: Who = "rover"): { cmds: RoverCmd[]; error: string | null } {
  const cmds: RoverCmd[] = [];
  const lines = unwrapMain(src).split(/\r?\n/);
  let who: Who = defaultWho;
  let i = 0;
  const codeOf = (raw: string) => raw.replace(/#.*/, "").trim();
  const indentOf = (raw: string) => {
    const code = raw.replace(/#.*/, "");
    if (!code.trim()) return 0;
    const spaces = code.match(/^[ ]*/);
    return spaces ? spaces[0].length : 0;
  };
  const emitText = (text: string, line: number) => {
    if (text.includes("(")) {
      const call = parseCall(text, line);
      if ("error" in call) return call.error;
      const next = pushCall(cmds, who, call.name, call.nums, call.str, line);
      if ("error" in next) return next.error;
      who = next.who;
      return null;
    }
    const next = legacyLine(text, line, who, cmds);
    if ("error" in next) return next.error;
    who = next.who;
    return null;
  };

  while (i < lines.length) {
    const raw = lines[i];
    const text = codeOf(raw);
    const line = i + 1;
    if (!text) {
      i += 1;
      continue;
    }
    if (indentOf(raw) > 0) return { cmds: [], error: `Line ${line}: that line is indented outside a for loop.` };
    const loop = text.match(/^for\s+[A-Za-z_]\w*\s+in\s+range\s*\(\s*(\d+)\s*\)\s*:$/);
    if (loop) {
      const times = Number(loop[1]);
      if (times < 1 || times > 12) return { cmds: [], error: `Line ${line}: range() is 1 to 12 so a lesson stays short.` };
      i += 1;
      const body: { text: string; line: number }[] = [];
      while (i < lines.length) {
        const inner = lines[i];
        const innerText = codeOf(inner);
        if (!innerText) {
          i += 1;
          continue;
        }
        if (indentOf(inner) === 0) break;
        body.push({ text: innerText, line: i + 1 });
        i += 1;
      }
      if (!body.length) return { cmds: [], error: `Line ${line}: the for loop needs an indented body.` };
      for (let n = 0; n < times; n += 1) {
        for (const step of body) {
          const err = emitText(step.text, step.line);
          if (err) return { cmds: [], error: err };
          if (cmds.length > 80) return { cmds: [], error: "Keep the program under 80 moves." };
        }
      }
      continue;
    }
    const err = emitText(text, line);
    if (err) return { cmds: [], error: err };
    if (cmds.length > 80) return { cmds: [], error: "Keep the program under 80 moves." };
    i += 1;
  }
  if (!cmds.length) return { cmds: [], error: "Write at least one call, such as drive(8)." };
  return { cmds, error: null };
}

export type LabLang = "python" | "cpp";

function stripCpp(src: string) {
  const noBlock = src.replace(/\/\*[\s\S]*?\*\//g, "");
  return noBlock.split(/\r?\n/).map((raw) => raw.replace(/\/\/.*/, "").trim());
}

function cppCall(text: string) {
  return text.replace(/;+\s*$/, "").trim();
}

export function parseCpp(src: string, defaultWho: Who = "rover"): { cmds: RoverCmd[]; error: string | null } {
  const cmds: RoverCmd[] = [];
  const lines = stripCpp(src);
  let who: Who = defaultWho;
  let i = 0;
  const skip = (text: string) =>
    !text ||
    text === "{" ||
    text === "}" ||
    text.startsWith("#") ||
    /^using\b/.test(text) ||
    /^return\b/.test(text) ||
    /^int\s+main\s*\(/.test(text) ||
    /^void\s+main\s*\(/.test(text);

  const emit = (text: string, line: number) => {
    const call = parseCall(cppCall(text), line);
    if ("error" in call) return call.error;
    const next = pushCall(cmds, who, call.name, call.nums, call.str, line);
    if ("error" in next) return next.error;
    who = next.who;
    return null;
  };

  while (i < lines.length) {
    const text = lines[i];
    const line = i + 1;
    if (skip(text)) {
      i += 1;
      continue;
    }
    const loop = text.match(
      /^for\s*\(\s*int\s+[A-Za-z_]\w*\s*=\s*\d+\s*;\s*[A-Za-z_]\w*\s*<\s*(\d+)\s*;\s*(?:\+\+\s*[A-Za-z_]\w*|[A-Za-z_]\w*\s*\+\+)\s*\)\s*\{?$/,
    );
    if (loop) {
      const times = Number(loop[1]);
      if (times < 1 || times > 12) return { cmds: [], error: `Line ${line}: keep the for-loop under 12.` };
      i += 1;
      if (lines[i] === "{") i += 1;
      const body: { text: string; line: number }[] = [];
      while (i < lines.length && lines[i] !== "}") {
        if (!skip(lines[i])) body.push({ text: lines[i], line: i + 1 });
        i += 1;
      }
      if (lines[i] === "}") i += 1;
      if (!body.length) return { cmds: [], error: `Line ${line}: the for loop needs a body inside braces.` };
      for (let n = 0; n < times; n += 1) {
        for (const step of body) {
          const err = emit(step.text, step.line);
          if (err) return { cmds: [], error: err };
          if (cmds.length > 80) return { cmds: [], error: "Keep the program under 80 moves." };
        }
      }
      continue;
    }
    const err = emit(text, line);
    if (err) return { cmds: [], error: err };
    if (cmds.length > 80) return { cmds: [], error: "Keep the program under 80 moves." };
    i += 1;
  }
  if (!cmds.length) return { cmds: [], error: "Write at least one call, such as drive(8);" };
  return { cmds, error: null };
}

export function parseProgram(src: string, lang: LabLang, who: Who = "rover") {
  return lang === "cpp" ? parseCpp(src, who) : parseRoverScript(src, who);
}

