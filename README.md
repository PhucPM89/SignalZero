# SIGNAL ZERO — X-Ray Acoustic Fog-of-War Esports Booth Duel & 3-Screen Broadcast OS

> **Category 3 (Event Mini Game) — Cloud9 × JetBrains: Sky's The Limit Hackathon 2026**
> **"THE CROWD SEES ALL. YOU HUNT BY SOUND."**
> **100% Original IP & Procedural Code-Only Assets** · Zero Riot/Cloud9 IP · Zero GRID Data · Zero-Wi-Fi Offline-First Booth OS.

![SIGNAL ZERO Live Fog-of-War Acoustic Duel with Overhead Crowd X-Ray Picture-in-Picture](./docs/hero.png)

**[▶ Play Live Kiosk](https://phucpm89.github.io/SignalZero/)** · **[Crowd X-Ray Wall (`?screen=broadcast`)](https://phucpm89.github.io/SignalZero/?screen=broadcast)** · **[Staff Ops (`?screen=ops`)](https://phucpm89.github.io/SignalZero/?screen=ops)** · **[Watch 3-Min Demo Video](https://youtu.be/VLSywwLv0vU)** · **[30-Second Judge Fast-Path](./JUDGE.md)** · **[JetBrains Workflow Story](./AI_SHOWCASE.md)**

---

## Verified Hardware & Physics Benchmarks (Real Chrome SwiftShader + Node Benchmarks)

| Verification Metric | Before | After (v26) | Measured Speedup / Proof | Receipt |
| :--- | :---: | :---: | :--- | :--- |
| **Attract Mode Frame Time** (Headless Chrome SwiftShader) | `225.60 ms` (`4.4 FPS`) | **`6.95 ms` (`144.0 FPS`)** | **`32.5×` real speedup** | [`v11_falsification_bench.json`](./benchmarks/v11_falsification_bench.json) |
| **Live Match + Overhead X-Ray PiP Frame Time** | `230.00 ms` (`4.3 FPS`) | **`9.94 ms` (`100.6 FPS`, `p95 7ms`)** | **`23.1×` real speedup** | [`v11_falsification_bench.json`](./benchmarks/v11_falsification_bench.json) |
| **First-Person 3D WebGL2 Volumetric PDE (`[V]`)** | `459.41 ms` (`2.2 FPS` SW) | **`103.89 ms` SW · `6.90 ms` (`144.9 FPS`) GPU** | **`4.42×` SW · locked `144.9 FPS` GPU** | [`v18_3d_webgl2_bench.json`](./benchmarks/v18_3d_webgl2_bench.json) |
| **2D Raycast Visibility Engine** (`200,000` real arena rays) | `225.23 ms` (`888k rays/s`) | **`26.40 ms` (`7.58M rays/s`)** | **`8.53×` speedup** (`1.14e-13 px` exact) | [`v12_falsification_bench.json`](./benchmarks/v12_falsification_bench.json) |
| **Deterministic Physics, 3-Screen E2E & Offline HTML** | `9` tests (v2) | **`41/41` Vitest + `21/21` Chrome E2E + `414 KB` `file://` HTML** | **`0` console errors · 3 Loadouts + Sudden Death** | [`scripts/e2e_booth_verify.mjs`](./scripts/e2e_booth_verify.mjs) |

---

## The Queue Controls the Arena — Live Crowd X-Ray Broadcast Wall (`?screen=broadcast`)

![SIGNAL ZERO Dedicated Crowd X-Ray Broadcast Wall with Live Queue Powers, Tension ECG, and Local Leaderboard](./docs/crowd_broadcast.png)

1. **Asymmetric Live-Crowd Spectacle (`Zero-Wi-Fi BroadcastChannel Sync`):**
   - Players on the booth kiosk fight inside dynamic **2D Raycast Fog-of-War**, tracking hidden rivals via wall-diffracting **2D Wave-Equation PDE sonar ripples**, **True Binaural HRTF ITD/ILD audio**, and a **Zero-Headphone Visual Acoustic Compass** built for 100dB convention halls.
   - Fans waiting in line watch **X-Ray God-View** on the overhead screen (`?screen=broadcast`) — and actively participate using **3 Live Crowd Queue Powers** (with 6s fair cooldown): **`[1] Seismic Pulse`** (rings all riveted steel floor plates), **`[2] 4s Blackout Flare`** (blinds the kiosk while X-Ray stays on!), and **`[3] Bait Ping`** (drops a center-arena decoy sonar burst).
2. **Real-Time Acoustic Physics & 60-Second Booth Depth:**
   - **Pre-baked Static Layers + Packed `Uint32Array` LUT PDE + 61,440-Cell WebGL2 GLSL Wave Solver** with physical moving-body acoustic back-scatter (`uEnemyBody`) and **Fink Time-Reversal Mirror (`[R]`)**.
   - **Shattering Acoustic Glass Wallbangs**, **Live Mic Voice-Sonar**, **30-Second Cloud9 Wall-Diffraction Audio-Flick Combine (`Pro Ear Grade S+/S/A/B`)**, **1-Hand Mouse Only Mode**, **First-Person 3D Acoustic View (`[V]`)**, **#1 Champion Ghost-DNA Boss**, and **Lights-On Ghost-Path Near-Miss Replay**.

---

## Quickstart & Verification

```bash
npm ci
npm test                             # 38/38 Vitest deterministic physics, lockstep & PDE tests
npm run build                        # TypeScript strict check + Vite production bundle
npm run build:offline                # Builds standalone 403KB dist/signal-zero-offline.html (file:// double-click!)
node scripts/e2e_booth_verify.mjs    # Automated 3-screen Playwright E2E + BroadcastChannel sync check
npm run preview                      # Launch offline booth server at http://localhost:4173/?seed=20270113
```
