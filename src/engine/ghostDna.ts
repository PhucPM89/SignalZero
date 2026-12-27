import type { PlayerInput } from "./ai";

export interface GhostSample {
  /** Sampled every 6 ticks (10Hz) for ultra-compact localStorage persistence */
  mx: number;
  my: number;
  ang: number;
  sil: boolean;
  dec: boolean;
}

export interface PlaystyleArchetype {
  title: string;
  tagline: string;
  stealth: number; // 0..100
  deception: number; // 0..100
  aggression: number; // 0..100
  precision: number; // 0..100
}

export interface ChampionGhostDNA {
  tag: string;
  score: number;
  arenaId: string;
  archetype: PlaystyleArchetype;
  samples: GhostSample[];
  recordedAt: number;
}

const GHOST_KEY = "signal_zero_champion_ghost_v2";

export function classifyPlaystyle(stats: {
  silentTicks: number;
  totalTicks: number;
  decoysUsed: number;
  decoysBaited: number;
  wallbangs: number;
  blindKills: number;
  shotsFired: number;
  roundsWon: number;
}): PlaystyleArchetype {
  const stealth = Math.min(100, Math.round((stats.silentTicks / Math.max(1, stats.totalTicks)) * 180));
  const deception = Math.min(100, Math.round(stats.decoysUsed * 24 + stats.decoysBaited * 40));
  const aggression = Math.min(100, Math.round(100 - stealth * 0.55 + stats.shotsFired * 9));
  const precision = Math.min(100, Math.round(40 + stats.wallbangs * 28 + stats.blindKills * 24 + stats.roundsWon * 12));

  if (stats.wallbangs >= 1) {
    return {
      title: "PHANTOM WALLBANGER",
      tagline: "Reads acoustic glass ripples and punishes through cover.",
      stealth,
      deception,
      aggression,
      precision,
    };
  }
  if (stats.decoysBaited >= 1 || deception >= 65) {
    return {
      title: "DECOY TRICKSTER",
      tagline: "Manipulates enemy crosshairs with holographic sound bluffs.",
      stealth,
      deception,
      aggression,
      precision,
    };
  }
  if (stealth >= 55) {
    return {
      title: "SILENT ASSASSIN",
      tagline: "Moves unseen through fog with near-zero acoustic signature.",
      stealth,
      deception,
      aggression,
      precision,
    };
  }
  return {
    title: "SONAR HUNTER",
    tagline: "Relentless tempo pressure that overwhelms defenders on contact.",
    stealth,
    deception,
    aggression,
    precision,
  };
}

const SEED_CHAMPION_GHOST: ChampionGhostDNA = {
  tag: "VEX",
  score: 1380,
  arenaId: "nexus-grid",
  archetype: {
    title: "PHANTOM WALLBANGER",
    tagline: "Reads acoustic glass ripples and punishes through cover.",
    stealth: 64,
    deception: 78,
    aggression: 72,
    precision: 92,
  },
  samples: Array.from({ length: 40 }, (_, i) => ({
    mx: i < 15 ? -1 : i < 25 ? 0 : -0.6,
    my: i < 12 ? -0.7 : i < 28 ? 0.8 : -0.5,
    ang: Math.PI + Math.sin(i * 0.25) * 0.4,
    sil: i >= 12 && i <= 24,
    dec: i === 8 || i === 28,
  })),
  recordedAt: Date.now() - 600000,
};

export function loadChampionGhost(): ChampionGhostDNA {
  try {
    const raw = localStorage.getItem(GHOST_KEY);
    if (!raw) return SEED_CHAMPION_GHOST;
    const parsed = JSON.parse(raw) as ChampionGhostDNA;
    return parsed && Array.isArray(parsed.samples) && parsed.samples.length > 0 ? parsed : SEED_CHAMPION_GHOST;
  } catch {
    return SEED_CHAMPION_GHOST;
  }
}

export function saveChampionGhost(ghost: ChampionGhostDNA): ChampionGhostDNA {
  try {
    localStorage.setItem(GHOST_KEY, JSON.stringify(ghost));
  } catch {
    // ignore storage quota
  }
  return ghost;
}

/**
 * Blends recorded Champion Ghost DNA movement/decoy rhythm with live adaptive targeting
 * whenever the ghost hears or spots the challenger!
 */
export function blendChampionGhostInput(
  ghost: ChampionGhostDNA,
  tick: number,
  adaptiveInput: PlayerInput,
  hasActiveTargetSignal: boolean
): PlayerInput {
  if (hasActiveTargetSignal || ghost.samples.length === 0) {
    return adaptiveInput;
  }
  const idx = Math.floor(tick / 6) % ghost.samples.length;
  const s = ghost.samples[idx];
  // Mirror X direction since recorded player played from Left spawn (P0) and Ghost spawns Right (P1)
  return {
    moveX: -s.mx,
    moveY: s.my,
    aimAngle: adaptiveInput.aimAngle,
    silent: s.sil,
    fire: adaptiveInput.fire,
    decoy: s.dec || adaptiveInput.decoy,
  };
}
