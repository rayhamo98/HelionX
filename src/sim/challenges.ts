export type Station = { n: number; x: number; y: number };

export type Challenge = {
  id: number;
  name: string;
  brief: string;
  stations: Station[];
};

function stations(points: Array<[number, number]>): Station[] {
  return points.map(([x, y], i) => ({ n: i + 1, x, y }));
}

export const CHALLENGES: Challenge[] = [
  {
    id: 1,
    name: "First traverse",
    brief: "The original station line, east of the pad, including the crater floor.",
    stations: stations([
      [14, 4],
      [28, 12],
      [40, 16],
      [50, 28],
      [30, 28],
      [16, 12],
    ]),
  },
  {
    id: 2,
    name: "Crater floors",
    brief: "Drop into bowls. Number 1 is the station-3 floor.",
    stations: stations([
      [40, 16],
      [58, 8],
      [70, 16],
      [48, 22],
      [8, -26],
    ]),
  },
  {
    id: 3,
    name: "Hardware park",
    brief: "The flag and the NASA models beside it. The poles stand clear of the hardware so there is room to drive around.",
    stations: stations([
      [-4, -4],
      [26, -14],
      [30, 1],
      [11, 13],
      [0, 16],
      [-2, -21],
    ]),
  },
  {
    id: 4,
    name: "West range",
    brief: "A longer drive into the western craters.",
    stations: stations([
      [-24, -16],
      [-36, -6],
      [-52, 30],
      [-64, -36],
      [-96, 24],
    ]),
  },
  {
    id: 5,
    name: "North line",
    brief: "Climb toward the northern massifs.",
    stations: stations([
      [-10, 28],
      [12, 56],
      [28, 84],
      [-28, 18],
      [8, 40],
    ]),
  },
  {
    id: 6,
    name: "South bowls",
    brief: "South of the pad. Watch the grade number on the way down.",
    stations: stations([
      [8, -26],
      [40, -18],
      [36, -48],
      [-16, -60],
      [86, -28],
    ]),
  },
  {
    id: 7,
    name: "East traverse",
    brief: "The long east line. One goto will not be enough.",
    stations: stations([
      [28, 12],
      [70, 16],
      [110, 40],
      [86, -28],
      [50, 28],
    ]),
  },
  {
    id: 8,
    name: "Full tour",
    brief: "Home, the crater, the west bowl, and the far east ridge.",
    stations: stations([
      [0, 0],
      [18, 10],
      [40, 16],
      [-24, -16],
      [-64, -36],
      [113, 45],
      [-4, -4],
    ]),
  },
  {
    id: 9,
    name: "Nine poles",
    brief: "Nine numbered poles. Drive through each one. Score only in order: 1, then 2, then 3.",
    stations: stations([
      [18, 10],
      [40, 16],
      [70, 16],
      [113, 45],
      [28, 84],
      [-52, 30],
      [-64, -36],
      [8, -26],
      [-4, -4],
    ]),
  },
];

export function challengeById(id: number) {
  return CHALLENGES.find((c) => c.id === id) ?? null;
}

/** Comments list the numbers. solved=true writes the goto calls. */
export function challengeScript(c: Challenge, solved: boolean, lang: "python" | "cpp" = "python") {
  if (lang === "cpp") {
    const lines = [
      `// Challenge ${c.id} — ${c.name}`,
      `// ${c.brief}`,
      "// challenge() arms the poles. Score only in order: pole 1, then 2, then 3.",
      "// goto(east, north) or goto(\"surveyor3\"). east() north() south() west() are compass drives.",
      "// C++ subset for this lab. Not NASA flight software.",
      '#include "helionx.hpp"',
      "",
      "int main() {",
      `    challenge(${c.id});`,
      "    speed(0.5);",
    ];
    for (const s of c.stations) {
      lines.push(solved ? `    goto(${s.x}, ${s.y});  // pole ${s.n}` : `    // pole ${s.n} is at ${s.x}, ${s.y}`);
    }
    if (!solved) lines.push("    // Write a goto(x, y); for every pole, then press RUN.");
    lines.push("    return 0;", "}");
    return `${lines.join("\n")}\n`;
  }
  const lines = [
    `# Challenge ${c.id} — ${c.name}`,
    `# ${c.brief}`,
    "# challenge() arms the poles. Score only in order: pole 1, then 2, then 3.",
    "# goto(east, north) or goto(\"surveyor3\"). east() north() south() west() are compass drives.",
    "# Python subset for this lab. Not NASA flight software.",
    `challenge(${c.id})`,
    "speed(0.5)",
  ];
  for (const s of c.stations) {
    lines.push(solved ? `goto(${s.x}, ${s.y})  # pole ${s.n}` : `# pole ${s.n} is at ${s.x}, ${s.y}`);
  }
  if (!solved) lines.push("# Write a goto(x, y) for every pole, then press RUN.");
  return `${lines.join("\n")}\n`;
}
