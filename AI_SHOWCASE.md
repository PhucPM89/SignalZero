# JetBrains × Shift-Left Engineering Showcase — SIGNAL ZERO

## Toolchain
- **JetBrains WebStorm + JetBrains Air + Junie** guided by [`.junie/guidelines.md`](./.junie/guidelines.md), shared [`.idea/runConfigurations/`](./.idea/runConfigurations/), and [`qodana.yaml`](./qodana.yaml).

## Shift-Left Verification Cycles
1. **Cycle 1 — Pure 60Hz Deterministic Core Before UI:**
   - Built `arena.ts`, `visibility.ts`, `ai.ts`, and `simulation.ts` completely decoupled from React DOM with zero `Math.random()` calls, pinning **9 Vitest physics & lockstep invariants** before writing a single UI screen.
   - Caught an exact geometry range boundary on `nexus-grid` (`238px` solid elbow cover behind the `64px` pierceable glass baffle) during Shift-Left raycast testing.
2. **Cycle 2 — Zero-Wi-Fi 3-Screen Booth OS (`BroadcastChannel`):**
   - Designed for real convention floor realities (congested Wi-Fi, 60-second line turnover, staff queue control) by syncing `?screen=play`, `?screen=broadcast`, and `?screen=ops` locally at 20Hz via `BroadcastChannel` + `localStorage` persistence, plus a **Dual-Screen X-Ray Judge Mode** so async online judges feel the crowd dynamic on a single laptop monitor.
3. **Cycle 3 — 100% Original Procedural WebAudio & Zero-Asset Guarantee:**
   - Eliminated external asset/copyright/IP risks completely by generating every foley cue (footsteps, metal zones, decoy chirp, railgun crack, wallbang chime, victory chord) procedurally via `AudioContext` oscillators.
