# AI-Powered Workflow Story — Building SIGNAL ZERO with JetBrains

> **"The crowd sees all. You hunt by sound."**

## Which JetBrains Tools We Used & What Each One Did

- **JetBrains WebStorm & Rider Workflow (`.idea/runConfigurations/`):** Developed, debugged, and ran the 60Hz deterministic TypeScript game engine, WebGL2 3D acoustic shader, Web Audio 3D stereo engine, and `21/21` automated physics tests.
- **JetBrains Air & AI Coding Agent Junie (`.junie/guidelines.md`):** Drove rapid playtest-and-fix loops across controls, 3D camera aiming, soundwave shaders, and multi-screen offline booth sync (`?screen=broadcast` and `?screen=ops`).

## How AI Accelerated Our Hardest Challenges

1. **Real Soundwave Physics at 60fps:** Building a live soundwave simulation that bounces cleanly off concrete walls and frosted glass — in both 2D and real-time WebGL2 3D — normally takes weeks. With JetBrains + Junie, we built, stress-tested (1,000-tick zero-`NaN` fuzz test), and visually tuned it in hours.
2. **Instant Control Fixes from Real Playtesting:** When playtesting revealed 3D mouse-turning felt inverted compared to 2D aiming, we used WebStorm + Junie to cleanly split true FPS pointer-lock steering from top-down aiming without breaking 2P local duels.
3. **True Booth Reliability:** Automated Playwright browser audits tested every arena, control key, 3D countdown transition, and offline `BroadcastChannel` screen so the game resets cleanly between booth players with zero hiccups.

*Full JetBrains project evidence is committed in [`.idea/`](./.idea/) and [`.junie/guidelines.md`](./.junie/guidelines.md).*
