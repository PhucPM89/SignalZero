# SIGNAL ZERO — 30-Second Judge Fast-Path

> **Cloud9 × JetBrains: Sky's The Limit Hackathon 2026** — **Category 3: Event Mini Game**

## 1. Experience the Viral Crowd Twist on ONE Monitor (10 seconds)
1. Open **[https://phucpm89.github.io/SignalZero/](https://phucpm89.github.io/SignalZero/)**.
2. Notice **Dual-Screen X-Ray: ON** is enabled by default so single-monitor judges immediately see:
   - **Left:** What the player sees (**Fog-of-War Darkness + Vision Cone + Sonar Ripples**).
   - **Right:** What the convention crowd sees (**Live Overhead X-Ray God-View + Tension ECG + Top Booth Leaderboard**).
3. Click **`PLAY 1P vs GHOST AI`** (or **`2P LOCAL DUEL`**):
   - Move with **`WASD`** (hold **`Shift`** to walk silently without sonar ripples).
   - Press **`E` / Right-Click** to launch a bouncing **Decoy Bluff** down a corridor — watch the Ghost AI turn toward your fake footsteps on the X-Ray screen!
   - Aim with **Mouse** and press **`Left-Click` / `Space`** to fire a **Rail-Ping** — shoot through cyan dashed **Acoustic Glass** for an **`ACOUSTIC WALLBANG! (+550)`** and instant **0.4× Slow-Mo X-Ray Killcam Replay**!
4. Click **`Crowd Screen ↗`** (`?screen=broadcast`) or **`Ops`** (`?screen=ops`) to test the zero-Wi-Fi multi-monitor Booth OS over `BroadcastChannel`.

## 2. Verify Engineering & Original IP Compliance Locally (<30 seconds)
```bash
npm ci
npm test      # 9 deterministic physics, 2D raycast, wallbang, decoy bait & lockstep Vitest tests
npm run build # Zero TypeScript errors
```
- **Zero Third-Party IP:** 100% original TypeScript Canvas rendering + procedural WebAudio synth; zero Riot/Cloud9/JetBrains logos, characters, maps, or GRID match files.
- **JetBrains Integration:** `.idea/runConfigurations/`, `.junie/guidelines.md`, `qodana.yaml`, and GitHub Actions CI.
