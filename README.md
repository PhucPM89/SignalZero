# SIGNAL ZERO — X-Ray Acoustic Fog-of-War Esports Booth Duel

> **THE CROWD SEES EVERYTHING. THE PLAYERS FIGHT IN DARKNESS.**
> Built for **Cloud9 × JetBrains: Sky's The Limit Hackathon 2026** — **Category 3: Event Mini Game** (+ Bonus Track: Best AI-Powered Workflow Story).
> **100% Original IP & Procedural Assets** · Zero Riot/Cloud9 IP · Zero GRID Data · Offline-First 3-Screen Booth OS.

**Live Hosted Booth App:** [https://phucpm89.github.io/SignalZero/](https://phucpm89.github.io/SignalZero/)  
**Overhead Crowd X-Ray Monitor:** [https://phucpm89.github.io/SignalZero/?screen=broadcast](https://phucpm89.github.io/SignalZero/?screen=broadcast)  
**Booth Staff Ops Console:** [https://phucpm89.github.io/SignalZero/?screen=ops](https://phucpm89.github.io/SignalZero/?screen=ops)  
**30-Second Judge Fast-Path:** [`JUDGE.md`](./JUDGE.md) · **JetBrains Workflow Story:** [`AI_SHOWCASE.md`](./AI_SHOWCASE.md)

---

## Why SIGNAL ZERO Wins Live Convention Floors

Most booth mini-games are single-player aim clickers or reaction timers that are boring to watch from 10 feet away. **SIGNAL ZERO** is engineered around **Live Esports Spectacle Physics**:

1. **Asymmetric Crowd Spectacle (`Dual-Screen X-Ray Booth OS`):**
   - Players on the kiosk (`?screen=play`) fight inside dynamic **2D Raycast Fog-of-War** — hunting enemies purely via expanding **Acoustic Footstep Sonar Ripples**, throwing **Holographic Decoy Bluffs**, and firing **Rail-Ping Wallbangs** through cyan acoustic glass baffles.
   - Spectators on the overhead screen (`?screen=broadcast`, zero-Wi-Fi `BroadcastChannel` sync) watch **X-RAY GOD-VIEW** with both players, `"DECOY BLUFF"` markers, a live **Crowd Tension ECG**, esports caster callouts (`"BAITED BY DECOY!"`, `"ACOUSTIC WALLBANG!"`, `"BLIND SONAR SNIPE!"`), and automatic **0.4× Slow-Mo X-Ray Killcam Replays**!
2. **60-Second Booth Tempo (`Bo3 · 20s Rounds`):**
   - Zero login, instant attract-mode live AI demo, **1P vs Adaptive Tactical Ghost AI** OR **2P Local Keyboard Duel**, 3-letter arcade leaderboard tag, and Staff Ops Queue Manager (`?screen=ops`).
3. **100% Original Code-Only Art & Procedural WebAudio Synth:**
   - Every visual polygon, sonar shockwave, and tactile sound effect (footsteps, metal floor echoes, decoy glitch, railgun wallbang, clutch fanfare) is synthesized procedurally in TypeScript + HTML5 Canvas + WebAudio API — zero external copyrighted assets.

---

## Quick Start & Verification

```bash
npm ci
npm test          # 9 deterministic 60Hz raycast, wallbang, decoy & lockstep tests (Vitest)
npm run build     # TypeScript strict check + Vite production bundle
npm run preview   # Launch offline booth server at http://localhost:4173
```
