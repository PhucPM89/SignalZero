# Junie & JetBrains Air Engineering Guidelines — SIGNAL ZERO (Category 3 Event Mini Game)

1. **100% Original IP & Assets:** Never reference, bundle, or depict Riot Games, VALORANT, League of Legends, Cloud9 logos, or GRID telemetry data. All graphics are geometric HTML5 Canvas; all audio is procedural WebAudio API.
2. **60Hz Deterministic Lockstep Core:** `src/engine/` must remain 100% pure TypeScript with zero DOM dependencies and zero `Math.random()` calls so killcam replays and Vitest tests are bit-identical.
3. **Offline-First Booth OS:** All multi-screen sync (`?screen=play`, `?screen=broadcast`, `?screen=ops`), fan queue, and leaderboard features must work with zero internet connection via `BroadcastChannel` + `localStorage`.
4. **Shift-Left Verification:** Run `npm test && npm run build` after any change to visibility raycasting, collision resolution, AI memory, or killcam ring-buffer logic.
