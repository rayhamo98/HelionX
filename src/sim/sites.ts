export type Site = { id: string; name: string; x: number; y: number };

/** Meters from the pad. +x is east, +y is north. These are this field, not the real landing sites. */
export const SITES: Site[] = [
  { id: "pad", name: "Pad", x: 0, y: 0 },
  { id: "flag", name: "Flag", x: 6.4, y: -4.2 },
  { id: "surveyor3", name: "Apollo 12 Surveyor 3", x: 11, y: 3 },
  { id: "lm", name: "Apollo 11 Lunar Module", x: 16, y: -10 },
  { id: "lrv", name: "Apollo 15 Lunar Rover", x: 20, y: -1 },
  { id: "alsep", name: "Apollo 16 ALSEP", x: 2, y: 6 },
  { id: "retro", name: "Apollo 11 retroreflector", x: 1, y: -12 },
  { id: "lrv_far", name: "Apollo 17 Lunar Rover", x: 108, y: 36 },
  { id: "alsep_north", name: "Apollo 14 ALSEP", x: -70, y: 22 },
  { id: "lm_south", name: "Apollo 15 descent stage", x: 78, y: -86 },
  { id: "surveyor_far", name: "Apollo 12 Surveyor 3, far", x: -92, y: -38 },
  { id: "alsep_east", name: "Apollo 16 ALSEP, east", x: 36, y: 78 },
  { id: "retro_far", name: "Apollo 17 retroreflector", x: -60, y: -58 },
];

export function siteById(id: string) {
  const key = id.toLowerCase().replace(/[\s-]+/g, "");
  return SITES.find((s) => s.id === key) ?? null;
}
