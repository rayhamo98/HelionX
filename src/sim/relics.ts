export type RelicKind = "lm" | "lrv" | "flag" | "lrr" | "surveyor" | "alsep";

export type Relic = {
  mission: string;
  name: string;
  x: number;
  y: number;
  kind: RelicKind;
};

/** Models of hardware NASA left on the Moon. The park sits by the flag. Far pieces mark the longer challenges. Positions are on this training field, not the real sites. */
export const RELICS: Relic[] = [
  { mission: "Apollo 11", name: "Lunar Module", x: 16, y: -10, kind: "lm" },
  { mission: "Apollo 15", name: "Lunar Roving Vehicle", x: 20, y: -1, kind: "lrv" },
  { mission: "Apollo 12", name: "Surveyor 3", x: 11, y: 3, kind: "surveyor" },
  { mission: "Apollo 16", name: "ALSEP", x: 2, y: 6, kind: "alsep" },
  { mission: "Apollo 11", name: "Laser retroreflector", x: 1, y: -12, kind: "lrr" },
  { mission: "Apollo 17", name: "Lunar Roving Vehicle", x: 108, y: 36, kind: "lrv" },
  { mission: "Apollo 14", name: "ALSEP", x: -70, y: 22, kind: "alsep" },
  { mission: "Apollo 15", name: "descent stage", x: 78, y: -86, kind: "lm" },
  { mission: "Apollo 12", name: "Surveyor 3", x: -92, y: -38, kind: "surveyor" },
  { mission: "Apollo 16", name: "ALSEP", x: 36, y: 78, kind: "alsep" },
  { mission: "Apollo 17", name: "Laser retroreflector", x: -60, y: -58, kind: "lrr" },
];
