import type { MatchState } from "../engine/simulation";

export interface LeaderboardEntry {
  id: string;
  tag: string;
  score: number;
  arenaId: string;
  mode: "1p-ai" | "ghost-boss" | "2p-duel";
  wallbangs: number;
  blindKills: number;
  decoysBaited: number;
  timestamp: number;
}

export interface QueueEntry {
  id: string;
  tag: string;
  mode: "1p-ai" | "ghost-boss" | "2p-duel";
  joinedAt: number;
}

export interface BoothStreak {
  championTag: string;
  streak: number;
  dethronedTag: string | null;
}

const LB_KEY = "signal_zero_booth_leaderboard_v1";
const QUEUE_KEY = "signal_zero_booth_queue_v1";
const STREAK_KEY = "signal_zero_booth_streak_v1";
const CHANNEL_NAME = "signal_zero_booth_os_sync_v1";

const DEFAULT_STREAK: BoothStreak = { championTag: "VEX", streak: 2, dethronedTag: null };

export function loadBoothStreak(): BoothStreak {
  try {
    const raw = localStorage.getItem(STREAK_KEY);
    if (!raw) return DEFAULT_STREAK;
    const parsed = JSON.parse(raw) as BoothStreak;
    return parsed?.championTag ? parsed : DEFAULT_STREAK;
  } catch {
    return DEFAULT_STREAK;
  }
}

export function recordBoothWin(winnerTag: string, current: BoothStreak = loadBoothStreak()): BoothStreak {
  const clean = winnerTag.trim().toUpperCase().slice(0, 6) || "ACE";
  const next: BoothStreak =
    clean === current.championTag
      ? { championTag: clean, streak: current.streak + 1, dethronedTag: null }
      : { championTag: clean, streak: 1, dethronedTag: current.championTag };
  try {
    localStorage.setItem(STREAK_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  broadcastBoothMessage({ type: "STREAK_SYNC", streak: next });
  return next;
}

const DEFAULT_LEADERBOARD: LeaderboardEntry[] = [
  { id: "seed-1", tag: "VEX", score: 1380, arenaId: "nexus-grid", mode: "1p-ai", wallbangs: 2, blindKills: 1, decoysBaited: 2, timestamp: Date.now() - 1800000 },
  { id: "seed-2", tag: "KAI", score: 1210, arenaId: "echo-vault", mode: "1p-ai", wallbangs: 1, blindKills: 2, decoysBaited: 1, timestamp: Date.now() - 1200000 },
  { id: "seed-3", tag: "SYN", score: 1060, arenaId: "crossfire-lab", mode: "2p-duel", wallbangs: 1, blindKills: 1, decoysBaited: 1, timestamp: Date.now() - 900000 },
  { id: "seed-4", tag: "NYX", score: 940, arenaId: "nexus-grid", mode: "1p-ai", wallbangs: 0, blindKills: 2, decoysBaited: 1, timestamp: Date.now() - 600000 },
  { id: "seed-5", tag: "ZED", score: 820, arenaId: "echo-vault", mode: "2p-duel", wallbangs: 1, blindKills: 0, decoysBaited: 0, timestamp: Date.now() - 300000 },
];

export function loadLeaderboard(): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(LB_KEY);
    if (!raw) return DEFAULT_LEADERBOARD;
    const parsed = JSON.parse(raw) as LeaderboardEntry[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_LEADERBOARD;
  } catch {
    return DEFAULT_LEADERBOARD;
  }
}

export function addLeaderboardEntry(entry: Omit<LeaderboardEntry, "id" | "timestamp">): LeaderboardEntry[] {
  const next: LeaderboardEntry[] = [
    ...loadLeaderboard(),
    { ...entry, id: `lb-${Date.now()}`, timestamp: Date.now() },
  ]
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);
  try {
    localStorage.setItem(LB_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  broadcastBoothMessage({ type: "LEADERBOARD_SYNC", leaderboard: next });
  return next;
}

export function resetLeaderboard(): LeaderboardEntry[] {
  try {
    localStorage.setItem(LB_KEY, JSON.stringify(DEFAULT_LEADERBOARD));
  } catch {
    // ignore
  }
  broadcastBoothMessage({ type: "LEADERBOARD_SYNC", leaderboard: DEFAULT_LEADERBOARD });
  return DEFAULT_LEADERBOARD;
}

export function loadQueue(): QueueEntry[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as QueueEntry[];
  } catch {
    return [];
  }
}

export function saveQueue(queue: QueueEntry[]): QueueEntry[] {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // ignore
  }
  broadcastBoothMessage({ type: "QUEUE_SYNC", queue });
  return queue;
}

export type BoothMessage =
  | { type: "STATE_SNAPSHOT"; snapshot: MatchState }
  | { type: "LEADERBOARD_SYNC"; leaderboard: LeaderboardEntry[] }
  | { type: "QUEUE_SYNC"; queue: QueueEntry[] }
  | { type: "STREAK_SYNC"; streak: BoothStreak }
  | { type: "OPS_START_MATCH"; tag: string; mode: "1p-ai" | "ghost-boss" | "2p-duel"; arenaId: string }
  | { type: "OPS_RESET_ATTRACT" }
  | { type: "CROWD_SEISMIC_PULSE"; intensity: number }
  | { type: "CROWD_BLACKOUT_FLARE"; durationSec: number }
  | { type: "CROWD_DECOY_DROP" };

let sharedChannel: BroadcastChannel | null = null;
function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!sharedChannel) sharedChannel = new BroadcastChannel(CHANNEL_NAME);
  return sharedChannel;
}

export function broadcastBoothMessage(msg: BoothMessage): void {
  try {
    getChannel()?.postMessage(msg);
  } catch {
    // ignore
  }
}

export function subscribeBoothMessages(handler: (msg: BoothMessage) => void): () => void {
  const ch = getChannel();
  if (!ch) return () => {};
  const listener = (ev: MessageEvent<BoothMessage>) => {
    if (ev.data) handler(ev.data);
  };
  ch.addEventListener("message", listener);
  return () => ch.removeEventListener("message", listener);
}
