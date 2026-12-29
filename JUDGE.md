# SIGNAL ZERO v26.0 — 30-Second Judge Fast-Path (Category 3: Event Mini Game)

> **Cloud9 × JetBrains: Sky's The Limit Hackathon 2026**
> **"THE CROWD SEES ALL. YOU HUNT BY SOUND."**
> **100% Original IP & Procedural Code-Only Assets** · Zero Riot/Cloud9 IP · Zero GRID Data · Zero-Wi-Fi Offline-First Booth OS.

---

## 1. Experience the Viral Crowd Twist & 144 FPS Physics (30 Seconds)
1. Open **[https://phucpm89.github.io/SignalZero/?seed=20270113](https://phucpm89.github.io/SignalZero/?seed=20270113)** (notice deterministic `SEED #20270113` judge badge & 1-Hand Mouse / WASD toggle).
2. Click **`▶ PLAY 1P VS AI`**:
   - **Player View:** Pitch-black 2D Raycast Fog-of-War + wall-diffracting **2D Wave-Equation PDE sonar ripples** + **Zero-Headphone Visual Acoustic Compass** (for 100dB convention halls) + **True Binaural HRTF audio**.
   - **3 Instant Tactical Loadouts (`[1]` RAILGUN · `[2]` RICOCHET · `[3]` PHANTOM DASH):** Switch mid-round between acoustic-glass wallbang railgun, exact 1st-order wall-bounce Ricochet bank-shots (with live aim preview), and silent Phantom Dash blade-slashes + last-8s **Sudden Death Closing Plasma Ring**, `65 ms` Hitstop & Kill Shockwaves.
   - **Floating Overhead X-Ray PiP:** Shows what the waiting crowd sees simultaneously (`100.6 FPS` live+PiP, `23.1×` measured speedup).
   - Press **`[V]`** to flip into **Neon First-Person 3D WebGL2 Volumetric PDE Mode** (locked **`144.9 FPS` / `6.9 ms`** on Native GPU, **`4.42×`** faster on SwiftShader, glowing floor wave reflections + thermal enemy silhouettes), **`[T]`** for Tenet Time-Crystal Freeze, **`[R]`** for Fink Time-Reversal Mirror, and **`[E]` / RMB** to bait the AI with Decoys.
3. Click **`Crowd Feed`** (`?screen=broadcast`) in the top-right to open the dedicated Crowd Wall in a second tab:
   - Press **`[1] Seismic Pulse`**, **`[2] 4s Blackout`**, or **`[3] Bait Ping`** — fans waiting in line directly control the arena over zero-Wi-Fi `BroadcastChannel` with live diegetic Kiosk toast alerts!
4. Try **`30s C9 Combine`** (Pro Ear Grade `S+/S/A/B`) or **`5s Near-Miss Replay`** (Lights-On Ghost-Path Reveal) from the lobby secondary bar.

---

## 2. Verified Hardware Benchmarks & Offline Booth Verification (<60s)
```bash
npm ci
npm test                              # 41/41 Vitest (Ricochet, Phantom Dash, Sudden Death, 600-tick lockstep, 1,000-tick fuzz, CFL PDE)
npm run build:offline                 # Builds standalone 414 KB dist/signal-zero-offline.html (file:// double-click!)
node scripts/e2e_booth_verify.mjs     # 21-assertion 4-context Chrome E2E (Kiosk + 3D WebGL2 + Crowd Sync + Ops + file://)
```
- **Receipts:** [`v11_falsification_bench.json`](./benchmarks/v11_falsification_bench.json) (`32.5×` Attract `144 FPS` · `23.1×` Live+PiP `100.6 FPS`), [`v12_falsification_bench.json`](./benchmarks/v12_falsification_bench.json) (`8.53×` Slab Raycaster `7.58M rays/s`), [`v18_3d_webgl2_bench.json`](./benchmarks/v18_3d_webgl2_bench.json) (`4.42×` SwiftShader · `144.9 FPS` Native GPU).
- **CI:** [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) enforces `41/41` Vitest + `414 KB` offline single-file HTML compilation on every push.
