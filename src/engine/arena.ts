export interface RectWall {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Thin acoustic glass walls block sightlines & movement, but Rail-Ping shots pierce them for WALLBANG hype! */
  pierceable?: boolean;
}

export interface ArenaDef {
  id: string;
  name: string;
  tagline: string;
  width: number;
  height: number;
  walls: RectWall[];
  spawns: [{ x: number; y: number; angle: number }, { x: number; y: number; angle: number }];
  /** Metal acoustic zones amplify footstep sonar radius by 1.6x! */
  metalZones: Array<{ x: number; y: number; w: number; h: number }>;
}

export const ARENA_WIDTH = 960;
export const ARENA_HEIGHT = 600;

export const ARENAS: ArenaDef[] = [
  {
    id: "nexus-grid",
    name: "NEXUS GRID",
    tagline: "Symmetrical 3-lane acoustic arena with center glass wallbang baffles",
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 96, y: 300, angle: 0 },
      { x: 864, y: 300, angle: Math.PI },
    ],
    walls: [
      // Mid central bunker (pierceable top/bottom acoustic glass baffles)
      { x: 446, y: 236, w: 68, h: 128, pierceable: false },
      { x: 464, y: 98, w: 32, h: 86, pierceable: true },
      { x: 464, y: 416, w: 32, h: 86, pierceable: true },
      // Left-side tactical pillars & elbow cover
      { x: 210, y: 120, w: 112, h: 32, pierceable: false },
      { x: 210, y: 448, w: 112, h: 32, pierceable: false },
      { x: 248, y: 266, w: 34, h: 68, pierceable: true },
      // Right-side mirrored tactical pillars & elbow cover
      { x: 638, y: 120, w: 112, h: 32, pierceable: false },
      { x: 638, y: 448, w: 112, h: 32, pierceable: false },
      { x: 678, y: 266, w: 34, h: 68, pierceable: true },
    ],
    metalZones: [
      { x: 374, y: 224, w: 58, h: 152 },
      { x: 528, y: 224, w: 58, h: 152 },
    ],
  },
  {
    id: "echo-vault",
    name: "ECHO VAULT",
    tagline: "Tight CQB corridors & flanking pinch tunnels for rapid decoy bluffs",
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 90, y: 120, angle: 0.45 },
      { x: 870, y: 480, angle: Math.PI + 0.45 },
    ],
    walls: [
      { x: 260, y: 180, w: 150, h: 30, pierceable: false },
      { x: 550, y: 390, w: 150, h: 30, pierceable: false },
      { x: 390, y: 270, w: 180, h: 28, pierceable: true },
      { x: 220, y: 360, w: 34, h: 140, pierceable: false },
      { x: 706, y: 100, w: 34, h: 140, pierceable: false },
      { x: 465, y: 80, w: 30, h: 120, pierceable: true },
      { x: 465, y: 400, w: 30, h: 120, pierceable: true },
    ],
    metalZones: [
      { x: 410, y: 220, w: 140, h: 160 },
    ],
  },
  {
    id: "crossfire-lab",
    name: "CROSSFIRE LAB",
    tagline: "Open diamond sightlines built for high-speed blind sonar snipes",
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 92, y: 486, angle: -0.4 },
      { x: 868, y: 114, angle: Math.PI - 0.4 },
    ],
    walls: [
      { x: 430, y: 255, w: 100, h: 90, pierceable: true },
      { x: 195, y: 215, w: 80, h: 40, pierceable: false },
      { x: 685, y: 345, w: 80, h: 40, pierceable: false },
      { x: 320, y: 95, w: 40, h: 110, pierceable: false },
      { x: 600, y: 395, w: 40, h: 110, pierceable: false },
      { x: 320, y: 420, w: 110, h: 28, pierceable: true },
      { x: 530, y: 152, w: 110, h: 28, pierceable: true },
    ],
    metalZones: [
      { x: 375, y: 205, w: 210, h: 190 },
    ],
  },
];

export function getArenaById(id: string): ArenaDef {
  return ARENAS.find((a) => a.id === id) || ARENAS[0];
}

export function isPointInMetalZone(arena: ArenaDef, x: number, y: number): boolean {
  return arena.metalZones.some((z) => x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h);
}
