import { ARENA_HEIGHT, ARENA_WIDTH, type ArenaDef } from "./arena";
import { WAVE_H, WAVE_W, type AcousticPrism, type AcousticWaveField } from "./waveGrid";
import type { TimeReversalState } from "./timeReversal";

const MAX_WALLS = 24;

// Pre-baked 256-entry gamma LUTs shifted left to startup so GLSL waveToColor executes ZERO pow() calls per pixel!
const GAMMA_092 = new Uint8Array(256);
const GAMMA_085 = new Uint8Array(256);
const GAMMA_088 = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  GAMMA_092[i] = Math.min(255, Math.round(Math.pow(v, 0.92) * 255));
  GAMMA_085[i] = Math.min(255, Math.round(Math.pow(v, 0.85) * 255));
  GAMMA_088[i] = Math.min(255, Math.round(Math.pow(v, 0.88) * 255));
}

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
precision mediump float;

in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_res;
uniform vec2 u_arena;
uniform vec2 u_invArena;
uniform vec2 u_camPos;
uniform vec2 u_camDir;                   // (cos(angle), sin(angle)) precomputed on CPU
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
uniform float u_waveActive;              // 1.0 if wave field has visible energy, else 0.0 (early-out!)
uniform vec4 u_beam0;                    // x1, y1, x2, y2 of live 3D player/enemy laser beam!
uniform vec4 u_beam0Meta;                // active(0..1), owner(0=lime,1=red), wallbanged(0..1), alpha
uniform sampler2D u_waveTex;             // Pre-gamma-baked RGBA8: R=P1 lime, G=P2 crimson, B=gold, A=TRM cyan

vec4 sampleWave(vec2 wp) {
  vec2 uv = clamp(wp * u_invArena, vec2(0.004), vec2(0.996));
  return texture(u_waveTex, uv);
}

// Pure linear FMA wave-to-color (gamma already baked into texture LUT on CPU — ZERO pow() in shader!)
vec3 waveToColor(vec4 w) {
  return w.r * vec3(1.044, 1.45, 0.2465)
       + w.g * vec3(1.55, 0.248, 0.5735)
       + w.b * vec3(2.25, 1.9125, 0.405)
       + w.a * vec3(0.429, 1.716, 1.95);
}

// Fast 2D Slab Ray-vs-FullHeight-Wall intersection (uses precomputed invRd2; z-bounds already guaranteed by floor/ceil bestT!)
vec2 hitWall2D(vec2 ro2, vec2 invRd2, vec4 box) {
  vec2 t0 = (box.xy - ro2) * invRd2;
  vec2 t1 = (box.zw - ro2) * invRd2;
  vec2 tmin = min(t0, t1);
  vec2 tmax = max(t0, t1);
  float tEnter = max(tmin.x, tmin.y);
  float tExit  = min(tmax.x, tmax.y);
  if (tExit < 0.0 || tEnter > tExit || tEnter < 1.0) return vec2(-1.0, 0.0);
  float face = (tmin.x > tmin.y) ? 0.0 : 1.0;
  return vec2(tEnter, face);
}

// 3D AABB intersection (used only for enemy capsule)
vec2 hitBox3D(vec3 ro, vec3 invRd, vec3 bmin, vec3 bmax) {
  vec3 t0 = (bmin - ro) * invRd;
  vec3 t1 = (bmax - ro) * invRd;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  float tEnter = max(max(tmin.x, tmin.y), tmin.z);
  float tExit  = min(min(tmax.x, tmax.y), tmax.z);
  if (tExit < 0.0 || tEnter > tExit || tEnter < 1.0) return vec2(-1.0, 0.0);
  return vec2(tEnter, 0.0);
}

void main() {
  vec2 ndc = v_uv * 2.0 - 1.0;
  float aspect = u_res.x / u_res.y;
  float fovTan = 0.70;

  vec3 fwd = vec3(u_camDir.x, u_camDir.y, 0.0);
  vec3 right = vec3(-u_camDir.y, u_camDir.x, 0.0);
  vec3 ro = vec3(u_camPos, 46.0);
  vec3 rd = normalize(fwd + right * (ndc.x * aspect * fovTan) + vec3(0.0, 0.0, ndc.y * fovTan));
  vec3 invRd = 1.0 / (rd + vec3(1e-6));
  vec2 invRd2 = invRd.xy;

  float wallH = 96.0;
  float bestT = 1600.0;
  int hitType = 0; // 0=ceiling, 1=floor, 2=concrete wall, 3=outer rim
  float hitFace = 0.0;

  // 1. Floor (z = 0) & Ceiling (z = wallH)
  if (rd.z < -1e-4) {
    float tf = -ro.z * invRd.z;
    if (tf > 1.0 && tf < bestT) {
      bestT = tf;
      hitType = 1;
    }
  } else if (rd.z > 1e-4) {
    float tc = (wallH - ro.z) * invRd.z;
    if (tc > 1.0 && tc < bestT) {
      bestT = tc;
      hitType = 0;
    }
  }

  // 2. Analytical Outer Arena Perimeter (2 scalar planes instead of 4 AABB box tests!)
  float txRim = ((rd.x > 0.0 ? u_arena.x : 0.0) - ro.x) * invRd2.x;
  float tyRim = ((rd.y > 0.0 ? u_arena.y : 0.0) - ro.y) * invRd2.y;
  float tRim = min(txRim, tyRim);
  if (tRim > 1.0 && tRim < bestT) {
    bestT = tRim;
    hitType = 3;
    hitFace = (txRim < tyRim) ? 0.0 : 1.0;
  }

  // 3. Solid Concrete Bunkers & Frosted Acoustic Glass (2D slab — z guaranteed in [0, wallH] since bestT <= floor/ceil)
  float glassT = 1600.0;
  float glassFace = 0.0;
  bool hasGlass = false;

  for (int i = 0; i < ${MAX_WALLS}; i++) {
    if (i >= u_wallCount) break;
    vec2 h = hitWall2D(ro.xy, invRd2, u_walls[i]);
    if (h.x > 0.0) {
      if (u_wallGlass[i] > 0.5) {
        if (h.x < glassT) {
          glassT = h.x;
          glassFace = h.y;
          hasGlass = true;
        }
      } else if (h.x < bestT) {
        bestT = h.x;
        hitType = 2;
        hitFace = h.y;
      }
    }
  }

  vec3 hitPos = ro + rd * bestT;
  float fog = exp(-bestT * 0.0019);
  vec3 col = vec3(0.012, 0.015, 0.022);

  // 4. Shade Opaque Hit with LIVE GPU PDE WAVE TEXTURE + Neon Cyberpunk Architectural Lighting
  if (hitType == 1) {
    vec3 waveCol = (u_waveActive > 0.5) ? waveToColor(sampleWave(hitPos.xy)) : vec3(0.0);
    vec2 gFrac = abs(fract(hitPos.xy * (1.0 / 60.0) - 0.5) - 0.5);
    float gridLine = 1.0 - smoothstep(0.0, 0.036, min(gFrac.x, gFrac.y));
    float centerRing = smoothstep(4.5, 0.0, abs(length(hitPos.xy - vec2(500.0, 310.0)) - 130.0));
    vec3 baseFloor = mix(vec3(0.025, 0.036, 0.062), vec3(0.08, 0.22, 0.34), gridLine * 0.75);
    baseFloor += vec3(0.18, 0.78, 1.0) * centerRing * 0.45;
    if (u_blackout > 0.5) baseFloor *= 0.18;

    float oneMinusCos = 1.0 - clamp(-rd.z, 0.0, 1.0);
    float fresnel = oneMinusCos * oneMinusCos;
    col = baseFloor * fog + waveCol * (0.78 + 0.65 * fresnel + gridLine * 0.55) * fog;

    if (u_prism0.z > 0.5) {
      float dp = length(hitPos.xy - u_prism0.xy);
      if (dp < 28.0) {
        float ring = smoothstep(2.5, 0.0, abs(dp - 13.0));
        col += vec3(0.75, 1.0, 0.22) * (ring * 1.1 + exp(-dp * 0.09) * 0.45);
      }
    }
    if (u_prism1.z > 0.5) {
      float dp = length(hitPos.xy - u_prism1.xy);
      if (dp < 28.0) {
        float ring = smoothstep(2.5, 0.0, abs(dp - 13.0));
        col += vec3(0.75, 1.0, 0.22) * (ring * 1.1 + exp(-dp * 0.09) * 0.45);
      }
    }
    if (u_trmFocus.z > 0.5) {
      float dt = length(hitPos.xy - u_trmFocus.xy);
      float ring = smoothstep(3.0, 0.0, abs(dt - 20.0));
      col += vec3(0.22, 0.88, 1.0) * (ring * 1.6 + exp(-dt * 0.06) * 0.7);
    }
  } else if (hitType == 0) {
    vec3 waveCol = (u_waveActive > 0.5) ? waveToColor(sampleWave(hitPos.xy)) : vec3(0.0);
    float truss = smoothstep(0.90, 0.98, abs(sin(hitPos.x * 0.045)));
    vec3 baseCeil = vec3(0.018, 0.026, 0.044) + vec3(0.07, 0.24, 0.36) * truss;
    if (u_blackout > 0.5) baseCeil *= 0.14;
    col = baseCeil * fog + waveCol * 0.32 * fog;
  } else {
    vec2 sampleXY = hitPos.xy - rd.xy * 11.0;
    vec3 waveCol = (u_waveActive > 0.5) ? waveToColor(sampleWave(sampleXY)) : vec3(0.0);
    float wallCoord = (hitFace < 0.5) ? hitPos.y : hitPos.x;
    float rib = smoothstep(0.88, 0.98, abs(sin(wallCoord * 0.11)));
    float heightAO = smoothstep(0.0, 14.0, hitPos.z) * smoothstep(wallH, wallH - 14.0, hitPos.z);
    float faceShade = (hitFace < 0.5) ? 1.0 : 0.78;

    vec3 concrete = vec3(0.068, 0.088, 0.125) * faceShade * (0.76 + 0.24 * heightAO) * (1.0 - rib * 0.25);
    if (u_blackout > 0.5) concrete *= 0.16;

    float contour = 0.75 + 0.25 * sin(hitPos.z * 0.26 - u_time * 6.0);
    col = concrete * fog + waveCol * (0.95 * contour * faceShade) * fog;

    float edgeTrim = smoothstep(3.6, 0.0, hitPos.z) + smoothstep(wallH - 3.6, wallH, hitPos.z);
    float midNeon = smoothstep(1.6, 0.0, abs(hitPos.z - wallH * 0.5));
    col += waveCol * edgeTrim * 1.25 * fog;
    if (u_blackout < 0.5) {
      vec3 trimTint = (hitType == 2) ? vec3(0.16, 0.74, 1.0) : vec3(0.72, 1.0, 0.20);
      col += trimTint * (edgeTrim * 0.42 + midNeon * 0.18) * fog;
      col += vec3(0.05, 0.12, 0.18) * rib * fog;
    }
  }

  // 5. 3D Thermal Enemy Capsule Silhouette
  if (u_enemy.z > 0.05 || u_enemy.w > 0.05) {
    vec2 hE = hitBox3D(ro, invRd, vec3(u_enemy.xy - vec2(12.0), 4.0), vec3(u_enemy.xy + vec2(12.0), 64.0));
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

  // 5b. 8-Step IGN-Jittered Volumetric Acoustic Wavefront March (skipped completely when field is silent!)
  if (u_waveActive > 0.5) {
    vec3 volGlow = vec3(0.0);
    float marchMax = min(bestT, 540.0);
    const int STEPS = 8;
    float stepLen = marchMax * (1.0 / float(STEPS));
    // Interleaved Gradient Noise dithering eliminates slice banding with 2.25x fewer samples
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float freezeBoost = (u_timeFrozen > 0.5) ? 0.185 : 0.070;
    float timePhase = (u_timeFrozen > 0.5) ? 0.0 : u_time * 5.0;
    for (int s = 0; s < STEPS; s++) {
      float mt = (float(s) + jitter) * stepLen;
      vec3 mp = ro + rd * mt;
      if (mp.z < 2.0 || mp.z > wallH - 2.0) continue;
      vec4 mw = sampleWave(mp.xy);
      float mag = mw.r + mw.g + mw.b * 1.6 + mw.a * 1.4;
      if (mag > 0.16) {
        float zBand = 0.55 + 0.45 * sin(mp.z * 0.19 + timePhase);
        volGlow += waveToColor(mw) * zBand * freezeBoost * exp(-mt * 0.0022);
      }
    }
    col += volGlow;
  }

  // 5c. Analytical 3D Railgun Laser Beam (hoisted OUT of volumetric loop — O(1) per pixel!)
  if (u_beam0Meta.x > 0.5) {
    vec3 p1 = vec3(u_beam0.xy, 42.0);
    vec3 d2 = vec3(u_beam0.zw - u_beam0.xy, 0.0);
    vec3 w0 = ro - p1;
    float a = dot(rd, rd);
    float b = dot(rd, d2);
    float c = dot(d2, d2);
    float d = dot(rd, w0);
    float e = dot(d2, w0);
    float denom = max(1e-4, a * c - b * b);
    float sc = clamp((b * e - c * d) / denom, 0.0, bestT);
    float tc = clamp((a * e - b * d) / denom, 0.0, 1.0);
    float distBeam = length((ro + rd * sc) - (p1 + d2 * tc));
    if (distBeam < 20.0) {
      vec3 bCol = (u_beam0Meta.z > 0.5)
        ? vec3(1.0, 0.85, 0.18)
        : (u_beam0Meta.y > 0.5 ? vec3(1.0, 0.18, 0.38) : vec3(0.75, 1.0, 0.22));
      col += bCol * exp(-distBeam * 0.22) * 0.95 * u_beam0Meta.w;
    }
  }

  // 6. Translucent 3D Frosted Acoustic Glass Overlay
  if (hasGlass && glassT < bestT) {
    vec3 glassPos = ro + rd * glassT;
    vec3 gWaveCol = (u_waveActive > 0.5) ? waveToColor(sampleWave(glassPos.xy - rd.xy * 6.0)) : vec3(0.0);
    float gCoord = (glassFace < 0.5) ? glassPos.y : glassPos.x;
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
    float rimGlow = smoothstep(0.52, 1.15, length(ndc));
    col = mix(col, col * vec3(0.84, 0.96, 1.18) + vec3(0.06, 0.28, 0.42) * rimGlow, 0.55);
  }

  // Fast Reinhard tone-map + vignette (no pow() in final pass)
  col = col / (col + vec3(0.72));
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
  private lastArenaId = "";
  private isSoftwareGpu = false;
  private baseW: number;
  private baseH: number;
  private renderScale = 0.72;
  private emaFrameMs = 12;
  private lastRenderTs = 0;

  constructor(width = ARENA_WIDTH, height = ARENA_HEIGHT) {
    this.baseW = width;
    this.baseH = height;
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.round(width * this.renderScale);
    this.canvas.height = Math.round(height * this.renderScale);
    this.texBytes = new Uint8Array(WAVE_W * WAVE_H * 4);
    this.init();
  }

  public isReady(): boolean {
    return Boolean(this.gl && this.prog && this.waveTex);
  }

  public getRenderResolution(): { width: number; height: number; scale: number; softwareGpu: boolean } {
    return {
      width: this.canvas.width,
      height: this.canvas.height,
      scale: this.renderScale,
      softwareGpu: this.isSoftwareGpu,
    };
  }

  private applyScale(scale: number): void {
    const clamped = Math.max(0.32, Math.min(0.85, scale));
    if (Math.abs(clamped - this.renderScale) < 0.03) return;
    this.renderScale = clamped;
    this.canvas.width = Math.max(240, Math.round(this.baseW * clamped));
    this.canvas.height = Math.max(144, Math.round(this.baseH * clamped));
  }

  private init(): void {
    const gl = this.canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      powerPreference: "high-performance",
    });
    if (!gl) return;

    // Detect software WebGL rasterizers (SwiftShader / llvmpipe / Microsoft Basic Render) upfront!
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererStr = String(
      dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    ).toLowerCase();
    if (
      rendererStr.includes("swiftshader") ||
      rendererStr.includes("llvmpipe") ||
      rendererStr.includes("software") ||
      rendererStr.includes("basic render")
    ) {
      this.isSoftwareGpu = true;
      this.applyScale(0.38);
    }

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
      "u_res", "u_arena", "u_invArena", "u_camPos", "u_camDir", "u_time", "u_blackout",
      "u_wallCount", "u_walls", "u_wallGlass", "u_enemy", "u_trmFocus",
      "u_prism0", "u_prism1", "u_fireFlash", "u_goldCharge", "u_timeFrozen", "u_waveActive",
      "u_beam0", "u_beam0Meta", "u_waveTex",
    ];
    for (const n of names) this.loc[n] = gl.getUniformLocation(prog, n);

    gl.useProgram(prog);
    gl.uniform2f(this.loc.u_arena, ARENA_WIDTH, ARENA_HEIGHT);
    gl.uniform2f(this.loc.u_invArena, 1 / ARENA_WIDTH, 1 / ARENA_HEIGHT);
    gl.uniform1i(this.loc.u_waveTex, 0);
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

    // Closed-loop adaptive resolution governor: keep booth frames crisp and smooth on any GPU
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    if (this.lastRenderTs > 0 && now > this.lastRenderTs) {
      const dt = Math.min(250, now - this.lastRenderTs);
      this.emaFrameMs = this.emaFrameMs * 0.85 + dt * 0.15;
      if (this.emaFrameMs > 28 && this.renderScale > 0.34) {
        this.applyScale(this.renderScale - 0.06);
      } else if (!this.isSoftwareGpu && this.emaFrameMs < 13 && this.renderScale < 0.82) {
        this.applyScale(this.renderScale + 0.04);
      }
    }
    this.lastRenderTs = now;

    // 1. Pack live 2D PDE Wave Channels using pre-baked gamma LUTs (zero Math.pow in fragment shader!)
    const c0 = params.field.curr0;
    const c1 = params.field.curr1;
    const ci = params.field.interference;
    const ctr = params.trm?.active ? params.trm.currTR : null;
    const bytes = this.texBytes;
    const n = WAVE_W * WAVE_H;
    let peakByte = 0;
    for (let i = 0; i < n; i++) {
      const o = i << 2;
      const v0 = c0[i];
      const a0 = (v0 < 0 ? -v0 : v0) * 185;
      const rIdx = a0 >= 255 ? 255 : a0 | 0;
      const v1 = c1[i];
      const a1 = (v1 < 0 ? -v1 : v1) * 185;
      const gIdx = a1 >= 255 ? 255 : a1 | 0;
      const ai = ci[i] * 520;
      const bIdx = ai >= 255 ? 255 : ai | 0;
      let aIdx = 0;
      if (ctr) {
        const vt = ctr[i];
        const at = (vt < 0 ? -vt : vt) * 210;
        aIdx = at >= 255 ? 255 : at | 0;
      }
      const rb = GAMMA_092[rIdx];
      const gb = GAMMA_092[gIdx];
      const bb = GAMMA_085[bIdx];
      const ab = aIdx > 0 ? GAMMA_088[aIdx] : 0;
      bytes[o] = rb;
      bytes[o + 1] = gb;
      bytes[o + 2] = bb;
      bytes[o + 3] = ab;
      const mx = rb | gb | bb | ab;
      if (mx > peakByte) peakByte = mx;
    }

    const waveActive = peakByte >= 6 ? 1.0 : 0.0;

    gl.useProgram(this.prog);
    if (waveActive > 0.5) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.waveTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WAVE_W, WAVE_H, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    }

    // 2. Upload arena walls ONLY when arena changes (dirty-flag cache!)
    if (this.lastArenaId !== params.arena.id) {
      this.lastArenaId = params.arena.id;
      const wCount = Math.min(MAX_WALLS, params.arena.walls.length);
      for (let i = 0; i < wCount; i++) {
        const w = params.arena.walls[i];
        this.wallBuf[i * 4] = w.x;
        this.wallBuf[i * 4 + 1] = w.y;
        this.wallBuf[i * 4 + 2] = w.x + w.w;
        this.wallBuf[i * 4 + 3] = w.y + w.h;
        this.glassBuf[i] = w.pierceable ? 1.0 : 0.0;
      }
      gl.uniform1i(this.loc.u_wallCount, wCount);
      gl.uniform4fv(this.loc.u_walls, this.wallBuf);
      gl.uniform1fv(this.loc.u_wallGlass, this.glassBuf);
    }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.loc.u_res, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.loc.u_camPos, params.camX, params.camY);
    gl.uniform2f(this.loc.u_camDir, Math.cos(params.camAngle), Math.sin(params.camAngle));
    gl.uniform1f(this.loc.u_time, params.timeSec);
    gl.uniform1f(this.loc.u_blackout, params.blackout ? 1.0 : 0.0);
    gl.uniform1f(this.loc.u_waveActive, waveActive);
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

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
}
