import { ARENA_HEIGHT, ARENA_WIDTH, type ArenaDef } from "./arena";
import { WAVE_H, WAVE_W, type AcousticPrism, type AcousticWaveField } from "./waveGrid";
import type { TimeReversalState } from "./timeReversal";

const MAX_WALLS = 24;

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
  vec2 p = POS[gl_VertexID];
  v_uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_res;
uniform vec2 u_arena;
uniform vec2 u_camPos;
uniform float u_camAngle;
uniform float u_time;
uniform float u_blackout;
uniform int u_wallCount;
uniform vec4 u_walls[${MAX_WALLS}];      // x0, y0, x1, y1 in arena pixels
uniform float u_wallGlass[${MAX_WALLS}]; // 1.0 = frosted acoustic glass, 0.0 = concrete
uniform vec4 u_enemy;                    // x, y, aliveAndVisible(0..1), echoGlow(0..1)
uniform vec4 u_trmFocus;                 // x, y, active(0..1), energy
uniform vec4 u_prism0;                   // x, y, active(0..1), 0
uniform vec4 u_prism1;                   // x, y, active(0..1), 0
uniform float u_fireFlash;               // 0..1 muzzle flash
uniform float u_goldCharge;              // 0..1 constructive interference phase charge
uniform float u_timeFrozen;              // 1.0 = TENET Acoustic Time-Crystal Freeze active!
uniform vec4 u_beam0;                    // x1, y1, x2, y2 of live 3D player/enemy laser beam!
uniform vec4 u_beam0Meta;                // active(0..1), owner(0=lime,1=red), wallbanged(0..1), alpha
uniform sampler2D u_waveTex;             // R=P1 lime, G=P2 crimson, B=gold interference, A=TRM cyan

vec4 sampleWave(vec2 wp) {
  vec2 uv = clamp(wp / u_arena, vec2(0.004), vec2(0.996));
  return texture(u_waveTex, uv);
}

vec3 waveToColor(vec4 w) {
  vec3 lime = vec3(0.72, 1.0, 0.17) * pow(w.r, 0.92) * 1.45;
  vec3 red  = vec3(1.0, 0.16, 0.37) * pow(w.g, 0.92) * 1.55;
  vec3 gold = vec3(1.0, 0.85, 0.18) * pow(w.b, 0.85) * 2.25;
  vec3 cyan = vec3(0.22, 0.88, 1.0) * pow(w.a, 0.88) * 1.95;
  return lime + red + gold + cyan;
}

// Analytical 3D Ray-vs-AABB intersection (box spans [x0..x1], [y0..y1], z=[0..wallH])
// Returns (tEnter, normalFaceId): 0=xface, 1=yface, 2=top
vec2 hitBox(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax) {
  vec3 inv = 1.0 / (rd + vec3(1e-7));
  vec3 t0 = (bmin - ro) * inv;
  vec3 t1 = (bmax - ro) * inv;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  float tEnter = max(max(tmin.x, tmin.y), tmin.z);
  float tExit  = min(min(tmax.x, tmax.y), tmax.z);
  if (tExit < 0.0 || tEnter > tExit || tEnter < 1.0) return vec2(-1.0, 0.0);
  float face = (tmin.x > tmin.y && tmin.x > tmin.z) ? 0.0 : (tmin.y > tmin.z ? 1.0 : 2.0);
  return vec2(tEnter, face);
}

void main() {
  // Screen UV (-1..+1), aspect-corrected perspective camera
  vec2 ndc = v_uv * 2.0 - 1.0;
  float aspect = u_res.x / u_res.y;
  float fovTan = 0.70;

  // Forward (X, Y in arena space), Right (clockwise 90 deg in arena space), Up (+Z)
  vec3 fwd = vec3(cos(u_camAngle), sin(u_camAngle), 0.0);
  vec3 right = vec3(-sin(u_camAngle), cos(u_camAngle), 0.0);
  vec3 up = vec3(0.0, 0.0, 1.0);

  vec3 ro = vec3(u_camPos, 46.0); // Eye height = 46 units (walls = 96 units tall)
  vec3 rd = normalize(fwd + right * (ndc.x * aspect * fovTan) + up * (ndc.y * fovTan));

  float wallH = 96.0;
  float bestT = 1600.0;
  int hitType = 0; // 0=sky/ceiling, 1=floor, 2=concrete wall, 3=outer rim
  float hitFace = 0.0;
  vec3 hitPos = ro + rd * bestT;

  // 1. Floor (z = 0) & Ceiling (z = wallH) intersections
  if (rd.z < -1e-4) {
    float tf = (0.0 - ro.z) / rd.z;
    if (tf > 1.0 && tf < bestT) {
      bestT = tf;
      hitType = 1;
      hitPos = ro + rd * tf;
    }
  } else if (rd.z > 1e-4) {
    float tc = (wallH - ro.z) / rd.z;
    if (tc > 1.0 && tc < bestT) {
      bestT = tc;
      hitType = 0;
      hitPos = ro + rd * tc;
    }
  }

  // 2. Outer arena perimeter boundary walls
  vec4 rim[4];
  rim[0] = vec4(-24.0, 0.0, 0.0, u_arena.y);
  rim[1] = vec4(u_arena.x, 0.0, u_arena.x + 24.0, u_arena.y);
  rim[2] = vec4(0.0, -24.0, u_arena.x, 0.0);
  rim[3] = vec4(0.0, u_arena.y, u_arena.x, u_arena.y + 24.0);
  for (int i = 0; i < 4; i++) {
    vec2 h = hitBox(ro, rd, vec3(rim[i].xy, 0.0), vec3(rim[i].zw, wallH));
    if (h.x > 0.0 && h.x < bestT) {
      bestT = h.x;
      hitType = 3;
      hitFace = h.y;
      hitPos = ro + rd * h.x;
    }
  }

  // 3. Solid Concrete Bunkers (opaque) & Frosted Acoustic Glass (tracked separately for translucent overlay!)
  float glassT = 1600.0;
  vec3 glassPos = vec3(0.0);
  float glassFace = 0.0;
  bool hasGlass = false;

  for (int i = 0; i < ${MAX_WALLS}; i++) {
    if (i >= u_wallCount) break;
    vec4 w = u_walls[i];
    vec2 h = hitBox(ro, rd, vec3(w.xy, 0.0), vec3(w.zw, wallH));
    if (h.x > 0.0) {
      if (u_wallGlass[i] > 0.5) {
        if (h.x < glassT) {
          glassT = h.x;
          glassPos = ro + rd * h.x;
          glassFace = h.y;
          hasGlass = true;
        }
      } else if (h.x < bestT) {
        bestT = h.x;
        hitType = 2;
        hitFace = h.y;
        hitPos = ro + rd * h.x;
      }
    }
  }

  // 4. Shade Opaque Hit (Floor / Ceiling / Concrete Wall) with LIVE GPU PDE WAVE TEXTURE!
  float fog = exp(-bestT * 0.0019);
  vec3 col = vec3(0.012, 0.015, 0.022);

  if (hitType == 1) {
    // WET ARCHITECTURAL CONCRETE FLOOR with live silky-smooth bilinear PDE wave propagation!
    vec4 w = sampleWave(hitPos.xy);
    vec3 waveCol = waveToColor(w);
    // Subtle 60px concrete expansion joints
    vec2 g = abs(fract(hitPos.xy / 60.0 - 0.5) - 0.5) / fwidth(hitPos.xy / 60.0 + 1e-4);
    float gridLine = 1.0 - min(min(g.x, g.y), 1.0);
    vec3 baseFloor = mix(vec3(0.024, 0.028, 0.038), vec3(0.055, 0.068, 0.082), gridLine * 0.65);
    if (u_blackout > 0.5) baseFloor *= 0.22;

    // Wet floor fresnel sheen amplifies incoming acoustic wave glow!
    float fresnel = pow(1.0 - clamp(-rd.z, 0.0, 1.0), 2.4);
    col = baseFloor * fog + waveCol * (0.68 + 0.55 * fresnel) * fog;
    // Highlight concrete grid joints where wave passes over them!
    col += waveCol * gridLine * 0.45 * fog;

    // 3D Floor Acoustic Prisms glow!
    for (int p = 0; p < 2; p++) {
      vec4 pr = (p == 0) ? u_prism0 : u_prism1;
      if (pr.z > 0.5) {
        float dp = length(hitPos.xy - pr.xy);
        if (dp < 28.0) {
          float ring = smoothstep(2.5, 0.0, abs(dp - 13.0));
          col += vec3(0.75, 1.0, 0.22) * (ring * 1.1 + exp(-dp * 0.09) * 0.45);
        }
      }
    }

    // 3D Fink Time-Reversal Focus Ring on the floor!
    if (u_trmFocus.z > 0.5) {
      float dt = length(hitPos.xy - u_trmFocus.xy);
      float ring = smoothstep(3.0, 0.0, abs(dt - 20.0));
      col += vec3(0.22, 0.88, 1.0) * (ring * 1.6 + exp(-dt * 0.06) * 0.7);
    }
  } else if (hitType == 0) {
    // INDUSTRIAL CEILING with subtle bounced PDE ambient reflection + overhead beam trusses
    vec4 w = sampleWave(hitPos.xy);
    vec3 waveCol = waveToColor(w);
    float truss = smoothstep(0.92, 0.98, abs(sin(hitPos.x * 0.045)));
    vec3 baseCeil = vec3(0.015, 0.018, 0.025) + vec3(0.02, 0.025, 0.032) * truss;
    if (u_blackout > 0.5) baseCeil *= 0.15;
    col = baseCeil * fog + waveCol * 0.28 * fog;
  } else {
    // 3D CONCRETE BUNKER / PERIMETER WALL — sample live PDE wave 10px off the wall surface!
    vec2 sampleXY = hitPos.xy - rd.xy * 11.0;
    vec4 w = sampleWave(sampleXY);
    vec3 waveCol = waveToColor(w);

    // Architectural concrete rib paneling & vertical AO near floor/ceiling
    float wallCoord = (hitFace < 0.5) ? hitPos.y : hitPos.x;
    float rib = smoothstep(0.88, 0.98, abs(sin(wallCoord * 0.11)));
    float heightAO = smoothstep(0.0, 14.0, hitPos.z) * smoothstep(wallH, wallH - 14.0, hitPos.z);
    float faceShade = (hitFace < 0.5) ? 1.0 : 0.76;

    vec3 concrete = vec3(0.055, 0.062, 0.078) * faceShade * (0.78 + 0.22 * heightAO) * (1.0 - rib * 0.28);
    if (u_blackout > 0.5) concrete *= 0.18;

    // Horizontal sonar contour bands sweeping up the wall when illuminated by PDE wave!
    float waveMag = length(waveCol);
    float contour = 0.75 + 0.25 * sin(hitPos.z * 0.26 - u_time * 6.0);
    col = concrete * fog + waveCol * (0.85 * contour * faceShade) * fog;

    // Crisp glowing top & bottom architectural LED sonar trim where wave strikes wall
    float edgeTrim = smoothstep(3.2, 0.0, hitPos.z) + smoothstep(wallH - 3.2, wallH, hitPos.z);
    col += waveCol * edgeTrim * 1.15 * fog;
    if (hitType == 2 && u_blackout < 0.5) {
      col += vec3(0.14, 0.17, 0.22) * edgeTrim * 0.5 * fog;
    }
    if (waveMag < 0.04 && u_blackout < 0.5) {
      col += vec3(0.04, 0.05, 0.07) * rib * fog;
    }
  }

  // 5. 3D THERMAL ENEMY CAPSULE SILHOUETTE (visible if in front of concrete wall OR glowing through acoustic echo!)
  if (u_enemy.z > 0.05 || u_enemy.w > 0.05) {
    vec2 hE = hitBox(ro, rd, vec3(u_enemy.xy - vec2(12.0), 4.0), vec3(u_enemy.xy + vec2(12.0), 64.0));
    if (hE.x > 0.0) {
      bool unoccluded = hE.x < bestT;
      if (unoccluded || u_enemy.w > 0.1) {
        vec3 ep = ro + rd * hE.x;
        float visor = smoothstep(4.5, 0.5, abs(ep.z - 50.0));
        vec3 enemyCol = mix(vec3(1.0, 0.16, 0.37), vec3(1.0, 0.96, 0.98), visor);
        float alpha = unoccluded ? 0.94 : clamp(u_enemy.w * 0.58, 0.0, 0.58);
        col = mix(col, enemyCol * (1.1 + 0.4 * visor), alpha);
      }
    }
  }

  // 5b. TRUE 3D VOLUMETRIC ACOUSTIC WAVEFRONT RAYMARCHING THROUGH MID-AIR!
  // Lets you literally WALK INSIDE frozen/propagating 3D acoustic waves like Tenet/Matrix!
  vec3 volGlow = vec3(0.0);
  float marchMax = min(bestT, 560.0);
  const int STEPS = 18;
  float stepLen = marchMax / float(STEPS);
  for (int s = 1; s <= STEPS; s++) {
    float mt = (float(s) - 0.5) * stepLen;
    vec3 mp = ro + rd * mt;
    if (mp.z < 2.0 || mp.z > wallH - 2.0) continue;
    vec4 mw = sampleWave(mp.xy);
    float mag = mw.r + mw.g + mw.b * 1.6 + mw.a * 1.4;
    if (mag > 0.16) {
      // Sculpt suspended 3D acoustic standing-wave ribbons in mid-air (stronger during Time-Freeze!)
      float zBand = 0.55 + 0.45 * sin(mp.z * 0.19 + (u_timeFrozen > 0.5 ? 0.0 : u_time * 5.0));
      float freezeBoost = (u_timeFrozen > 0.5) ? 0.085 : 0.032;
      volGlow += waveToColor(mw) * zBand * freezeBoost * exp(-mt * 0.0022);
    }
    // TRUE 3D VOLUMETRIC RAILGUN LASER BEAM SUSPENDED IN 3D SPACE!
    if (u_beam0Meta.x > 0.5) {
      vec2 ba = u_beam0.zw - u_beam0.xy;
      float bLen2 = max(1.0, dot(ba, ba));
      float proj = clamp(dot(mp.xy - u_beam0.xy, ba) / bLen2, 0.0, 1.0);
      vec2 closest = u_beam0.xy + ba * proj;
      float d3 = length(vec3(mp.xy - closest, mp.z - 42.0));
      if (d3 < 18.0) {
        vec3 bCol = (u_beam0Meta.z > 0.5) ? vec3(1.0, 0.85, 0.18) : (u_beam0Meta.y > 0.5 ? vec3(1.0, 0.18, 0.38) : vec3(0.75, 1.0, 0.22));
        volGlow += bCol * exp(-d3 * 0.24) * 0.55 * u_beam0Meta.w;
      }
    }
  }
  col += volGlow;

  // 6. TRANSLUCENT 3D FROSTED ACOUSTIC GLASS PANEL OVERLAY (See enemy & corridors THROUGH glass!)
  if (hasGlass && glassT < bestT) {
    vec2 gSample = glassPos.xy - rd.xy * 6.0;
    vec4 gw = sampleWave(gSample);
    vec3 gWaveCol = waveToColor(gw);
    float gCoord = (glassFace < 0.5) ? glassPos.y : glassPos.x;
    // Diagonal specular frost refraction lines
    float diag = smoothstep(0.84, 0.96, abs(sin((gCoord + glassPos.z * 0.7) * 0.18)));
    float gEdge = smoothstep(3.5, 0.0, glassPos.z) + smoothstep(wallH - 3.5, wallH, glassPos.z);
    float gFog = exp(-glassT * 0.0017);
    vec3 glassTint = vec3(0.45, 0.85, 1.0) * (0.28 + 0.35 * diag) + gWaveCol * 0.85;
    col = mix(col, glassTint * gFog, 0.34);
    col += (vec3(0.72, 0.94, 1.0) + gWaveCol) * gEdge * 0.95 * gFog;
  }

  // 7. Muzzle Flash & TENET Time-Crystal Freeze Chromatic Vignette
  if (u_fireFlash > 0.01) {
    float centerGlow = exp(-length(ndc) * 4.5) * u_fireFlash;
    vec3 fCol = mix(vec3(0.72, 1.0, 0.17), vec3(1.0, 0.85, 0.18), u_goldCharge);
    col += fCol * centerGlow * 0.95;
  }
  if (u_timeFrozen > 0.5) {
    // Crisp crystalline cyan-indigo edge refraction when time-crystal freezes acoustic waves in 3D space!
    float rimGlow = smoothstep(0.52, 1.15, length(ndc));
    col = mix(col, col * vec3(0.84, 0.96, 1.18) + vec3(0.06, 0.28, 0.42) * rimGlow, 0.55);
  }

  // Filmic ACES-inspired tone-map + subtle vignette
  col = col / (col + vec3(0.75));
  col = pow(col, vec3(0.92));
  float vig = 1.0 - dot(ndc * 0.42, ndc * 0.42);
  col *= clamp(vig, 0.48, 1.0);

  outColor = vec4(col, 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.error("WebGL2 shader compile error:", gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export class WebGLAcoustic3DRenderer {
  public readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private waveTex: WebGLTexture | null = null;
  private texBytes: Uint8Array;
  private wallBuf = new Float32Array(MAX_WALLS * 4);
  private glassBuf = new Float32Array(MAX_WALLS);
  private loc: Record<string, WebGLUniformLocation | null> = {};

  constructor(width = ARENA_WIDTH, height = ARENA_HEIGHT) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = width;
    this.canvas.height = height;
    this.texBytes = new Uint8Array(WAVE_W * WAVE_H * 4);
    this.init();
  }

  public isReady(): boolean {
    return Boolean(this.gl && this.prog && this.waveTex);
  }

  private init(): void {
    const gl = this.canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false });
    if (!gl) return;
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error("WebGL2 link error:", gl.getProgramInfoLog(prog));
      return;
    }

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, WAVE_W, WAVE_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.texBytes);

    this.gl = gl;
    this.prog = prog;
    this.waveTex = tex;

    const names = [
      "u_res", "u_arena", "u_camPos", "u_camAngle", "u_time", "u_blackout",
      "u_wallCount", "u_walls", "u_wallGlass", "u_enemy", "u_trmFocus",
      "u_prism0", "u_prism1", "u_fireFlash", "u_goldCharge", "u_timeFrozen",
      "u_beam0", "u_beam0Meta", "u_waveTex",
    ];
    for (const n of names) this.loc[n] = gl.getUniformLocation(prog, n);
  }

  public render(params: {
    arena: ArenaDef;
    camX: number;
    camY: number;
    camAngle: number;
    timeSec: number;
    blackout: boolean;
    field: AcousticWaveField;
    trm: TimeReversalState | null;
    enemyX: number;
    enemyY: number;
    enemyVisible: boolean;
    enemyEchoGlow: number;
    prisms: AcousticPrism[];
    fireFlash: number;
    goldCharge: number;
    timeFrozen?: boolean;
    activeBeam?: { x1: number; y1: number; x2: number; y2: number; owner: 0 | 1; wallbanged: boolean; alpha: number } | null;
  }): boolean {
    const gl = this.gl;
    if (!gl || !this.prog || !this.waveTex) return false;

    // 1. Pack live 2D PDE Wave Channels directly into RGBA8 GPU Texture (zero allocations!)
    const c0 = params.field.curr0;
    const c1 = params.field.curr1;
    const ci = params.field.interference;
    const ctr = params.trm?.active ? params.trm.currTR : null;
    const bytes = this.texBytes;
    const n = WAVE_W * WAVE_H;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      bytes[o] = Math.min(255, Math.round(Math.abs(c0[i]) * 185));
      bytes[o + 1] = Math.min(255, Math.round(Math.abs(c1[i]) * 185));
      bytes[o + 2] = Math.min(255, Math.round(ci[i] * 520));
      bytes[o + 3] = ctr ? Math.min(255, Math.round(Math.abs(ctr[i]) * 210)) : 0;
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.waveTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WAVE_W, WAVE_H, gl.RGBA, gl.UNSIGNED_BYTE, bytes);

    // 2. Pack arena walls into uniform buffer
    const wCount = Math.min(MAX_WALLS, params.arena.walls.length);
    for (let i = 0; i < wCount; i++) {
      const w = params.arena.walls[i];
      this.wallBuf[i * 4] = w.x;
      this.wallBuf[i * 4 + 1] = w.y;
      this.wallBuf[i * 4 + 2] = w.x + w.w;
      this.wallBuf[i * 4 + 3] = w.y + w.h;
      this.glassBuf[i] = w.pierceable ? 1.0 : 0.0;
    }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    gl.uniform2f(this.loc.u_res, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.loc.u_arena, ARENA_WIDTH, ARENA_HEIGHT);
    gl.uniform2f(this.loc.u_camPos, params.camX, params.camY);
    gl.uniform1f(this.loc.u_camAngle, params.camAngle);
    gl.uniform1f(this.loc.u_time, params.timeSec);
    gl.uniform1f(this.loc.u_blackout, params.blackout ? 1.0 : 0.0);
    gl.uniform1i(this.loc.u_wallCount, wCount);
    gl.uniform4fv(this.loc.u_walls, this.wallBuf);
    gl.uniform1fv(this.loc.u_wallGlass, this.glassBuf);
    gl.uniform4f(
      this.loc.u_enemy,
      params.enemyX,
      params.enemyY,
      params.enemyVisible ? 1.0 : 0.0,
      params.enemyEchoGlow
    );
    const fp = params.trm?.active ? params.trm.focusPeak : null;
    gl.uniform4f(this.loc.u_trmFocus, fp?.x ?? 0, fp?.y ?? 0, fp ? 1.0 : 0.0, fp?.energy ?? 0);
    const pr0 = params.prisms[0];
    const pr1 = params.prisms[1];
    gl.uniform4f(this.loc.u_prism0, pr0?.x ?? 0, pr0?.y ?? 0, pr0 ? 1.0 : 0.0, 0);
    gl.uniform4f(this.loc.u_prism1, pr1?.x ?? 0, pr1?.y ?? 0, pr1 ? 1.0 : 0.0, 0);
    gl.uniform1f(this.loc.u_fireFlash, params.fireFlash);
    gl.uniform1f(this.loc.u_goldCharge, params.goldCharge);
    gl.uniform1f(this.loc.u_timeFrozen, params.timeFrozen ? 1.0 : 0.0);
    const bm = params.activeBeam;
    gl.uniform4f(this.loc.u_beam0, bm?.x1 ?? 0, bm?.y1 ?? 0, bm?.x2 ?? 0, bm?.y2 ?? 0);
    gl.uniform4f(
      this.loc.u_beam0Meta,
      bm ? 1.0 : 0.0,
      bm?.owner ?? 0,
      bm?.wallbanged ? 1.0 : 0.0,
      bm?.alpha ?? 0
    );
    gl.uniform1i(this.loc.u_waveTex, 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
}
