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
2. **Destructible Shattering Acoustic Glass + Live Mic Voice-Sonar + #1 Champion Ghost DNA (v2):**
   - **Shattering Acoustic Glass:** Punching a Rail-Ping through cyan dashed baffles shatters the panel with 18 flying neon shards, screen shake, and a permanent tactical breach hole (`+550 ACOUSTIC WALLBANG`).
   - **Live Microphone Voice-Sonar (`🎤 Mic Stealth`):** On a loud booth floor, speaking or trash-talking above threshold emits a real amber **`VOICE LEAK!`** sonar ripple exposing your operator in the fog.
   - **#1 Champion Ghost-DNA Cloning (`BEAT #1 GHOST`):** Every booth champion's recorded 10Hz movement & decoy rhythm is cloned into a playable Ghost Boss for the next fan in line, paired with a downloadable **Tactical Scout Card (`.png`)** archetype souvenir.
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
