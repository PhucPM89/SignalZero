import { ARENA_HEIGHT, ARENA_WIDTH, type ArenaDef } from "./arena";

export const GPU_WAVE_W = 320;
export const GPU_WAVE_H = 192;
export const GPU_CELL_COUNT = GPU_WAVE_W * GPU_WAVE_H; // 61,440 PDE cells (6.55x CPU 125x75!)
export const GPU_CFL_C2 = 0.22; // Strictly <= 0.50 for 2D 5-point stencil CFL stability!

const VERT_SRC = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const STEP_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uPrev;
uniform sampler2D uCurr;
uniform sampler2D uMat;
uniform vec2 uTexel;
uniform vec4 uImpulse; // xy = uv, z = amp, w = owner (0 or 1)
uniform vec4 uEnemyBody; // xy = uv, z = radiusUv, w = alive (0 or 1) — real Neumann acoustic back-scatter!
out vec4 outColor;

void main() {
  float mat = texture(uMat, vUv).r;
  // Rigid concrete wall (Neumann zero-transmission reflector)
  if (mat > 0.75) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Real physical acoustic back-scatter off silent hidden enemy silhouette (zero coordinate rendering!)
  if (uEnemyBody.w > 0.5) {
    vec2 ed = (vUv - uEnemyBody.xy) * vec2(1.6667, 1.0);
    if (dot(ed, ed) < uEnemyBody.z * uEnemyBody.z) {
      vec2 cBody = texture(uCurr, vUv).rg;
      // Reflect incoming player Channel-0 wave back out as acoustic back-scatter without leaking position when quiet!
      outColor = vec4(-cBody.r * 0.45, cBody.g * 0.85, 0.0, 1.0);
      return;
    }
  }

  vec2 c = texture(uCurr, vUv).rg;
  vec2 p = texture(uPrev, vUv).rg;
  vec2 nL = texture(uCurr, vUv - vec2(uTexel.x, 0.0)).rg;
  vec2 nR = texture(uCurr, vUv + vec2(uTexel.x, 0.0)).rg;
  vec2 nD = texture(uCurr, vUv - vec2(0.0, uTexel.y)).rg;
  vec2 nU = texture(uCurr, vUv + vec2(0.0, uTexel.y)).rg;

  vec2 lap = (nL + nR + nD + nU) - 4.0 * c;
  // Frosted acoustic glass slows wave speed (Snell refraction c_glass = 0.55x) & damps energy
  float isGlass = step(0.25, mat);
  float c2 = mix(${GPU_CFL_C2.toFixed(3)}, 0.085, isGlass);
  float damp = mix(0.986, 0.945, isGlass);

  vec2 nxt = ((2.0 * c - p) + c2 * lap) * damp;

  // Smooth Gaussian acoustic source injection
  if (uImpulse.z > 0.001) {
    vec2 d = (vUv - uImpulse.xy) * vec2(1.6667, 1.0);
    float g = exp(-dot(d, d) * 1400.0) * uImpulse.z;
    if (uImpulse.w < 0.5) nxt.r += g;
    else nxt.g += g;
  }

  // Absorbing sponge boundary (prevents edge aliasing)
  float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  nxt *= smoothstep(0.0, 0.035, edge);
  nxt = clamp(nxt, vec2(-2.2), vec2(2.2));
  outColor = vec4(nxt, abs(nxt.r) * abs(nxt.g), 1.0);
}`;

const RENDER_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uCurr;
uniform float uBoost;
out vec4 fragColor;

void main() {
  vec3 s = texture(uCurr, vec2(vUv.x, 1.0 - vUv.y)).rgb;
  float e0 = pow(clamp(abs(s.r) * 1.45, 0.0, 1.0), 1.25);
  float e1 = pow(clamp(abs(s.g) * 1.45, 0.0, 1.0), 1.25);
  float inter = clamp(pow(s.b * 4.5, 1.15), 0.0, 1.0);

  // Liquid-Neon Cloud9 Sky-Blue/Lime (P0) vs Thermal Crimson (P1) + Golden Caustic Interference
  vec3 col0 = vec3(0.08, 0.78, 0.98) * e0 + vec3(0.72, 1.0, 0.17) * (e0 * e0 * 0.65);
  vec3 col1 = vec3(1.0, 0.16, 0.37) * e1 + vec3(1.0, 0.45, 0.2) * (e1 * e1 * 0.45);
  vec3 colGold = vec3(1.0, 0.88, 0.32) * inter;

  vec3 rgb = col0 + col1 + colGold;
  float alpha = clamp((e0 + e1) * uBoost + inter * 0.65, 0.0, 0.92);
  if (alpha < 0.025) discard;
  fragColor = vec4(rgb, alpha);
}`;

/**
 * Rasterizes arena walls into an RGBA8 material mask for the 320x192 GPU PDE shader.
 * R = 0 (Air), R = 128 (Frosted Acoustic Glass), R = 255 (Rigid Concrete).
 */
export function buildObstacleMaskBytes(
  arena: ArenaDef,
  shatteredWallIndices: number[] = []
): Uint8Array {
  const bytes = new Uint8Array(GPU_WAVE_W * GPU_WAVE_H * 4);
  const shattered = new Set(shatteredWallIndices);
  const cellW = ARENA_WIDTH / GPU_WAVE_W;
  const cellH = ARENA_HEIGHT / GPU_WAVE_H;

  for (let idx = 0; idx < arena.walls.length; idx++) {
    if (shattered.has(idx)) continue;
    const w = arena.walls[idx];
    const val = w.pierceable ? 128 : 255;
    const x0 = Math.max(0, Math.floor(w.x / cellW));
    const x1 = Math.min(GPU_WAVE_W - 1, Math.ceil((w.x + w.w) / cellW));
    const y0 = Math.max(0, Math.floor(w.y / cellH));
    const y1 = Math.min(GPU_WAVE_H - 1, Math.ceil((w.y + w.h) / cellH));
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        const o = (gy * GPU_WAVE_W + gx) * 4;
        bytes[o] = val;
        bytes[o + 3] = 255;
      }
    }
  }
  return bytes;
}

export class WebGL2WavePdeSolver {
  public readonly canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private stepProg: WebGLProgram | null = null;
  private renderProg: WebGLProgram | null = null;
  private quadVao: WebGLVertexArrayObject | null = null;
  private texs: WebGLTexture[] = [];
  private fbos: WebGLFramebuffer[] = [];
  private matTex: WebGLTexture | null = null;
  private ringIdx = 0;
  private ready = false;
  private slowFrames = 0;

  constructor() {
    if (typeof document === "undefined") return;
    try {
      const c = document.createElement("canvas");
      c.width = GPU_WAVE_W;
      c.height = GPU_WAVE_H;
      const gl = c.getContext("webgl2", { premultipliedAlpha: false, alpha: true, antialias: false });
      if (!gl) return;
      // Shift-left hardware guard: detect CPU-emulated software WebGL (SwiftShader/llvmpipe)
      // where RGBA16F ping-pong readback stalls main thread (~220ms/frame); use fast CPU path there!
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      if (dbg) {
        const unmasked = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "");
        if (/swiftshader|llvmpipe|software|basic render/i.test(unmasked)) return;
      }
      const extFloat = gl.getExtension("EXT_color_buffer_float");
      if (!extFloat) return;

      this.canvas = c;
      this.gl = gl;
      this.stepProg = this.link(gl, VERT_SRC, STEP_FRAG_SRC);
      this.renderProg = this.link(gl, VERT_SRC, RENDER_FRAG_SRC);
      if (!this.stepProg || !this.renderProg) return;

      const vao = gl.createVertexArray();
      const buf = gl.createBuffer();
      if (!vao || !buf) return;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.quadVao = vao;

      for (let i = 0; i < 3; i++) {
        const t = gl.createTexture();
        const fb = gl.createFramebuffer();
        if (!t || !fb) return;
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, GPU_WAVE_W, GPU_WAVE_H, 0, gl.RGBA, gl.HALF_FLOAT, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return;
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.texs.push(t);
        this.fbos.push(fb);
      }

      const mt = gl.createTexture();
      if (!mt) return;
      gl.bindTexture(gl.TEXTURE_2D, mt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, GPU_WAVE_W, GPU_WAVE_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(GPU_WAVE_W * GPU_WAVE_H * 4));
      this.matTex = mt;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.ready = true;
    } catch {
      this.ready = false;
    }
  }

  private link(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null;
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    if (!prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, "aPos");
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    return prog;
  }

  public isReady(): boolean {
    return this.ready && Boolean(this.gl && this.canvas);
  }

  public uploadArenaMask(arena: ArenaDef, shatteredWallIndices: number[] = []): void {
    if (!this.ready || !this.gl || !this.matTex) return;
    const bytes = buildObstacleMaskBytes(arena, shatteredWallIndices);
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.matTex);
    this.gl.texSubImage2D(this.gl.TEXTURE_2D, 0, 0, 0, GPU_WAVE_W, GPU_WAVE_H, this.gl.RGBA, this.gl.UNSIGNED_BYTE, bytes);
  }

  public stepAndRender(
    impulses: Array<{ x: number; y: number; amp: number; owner: 0 | 1 }>,
    substeps = 2,
    boost = 0.85,
    enemyBody?: { x: number; y: number; alive: boolean }
  ): HTMLCanvasElement | null {
    if (!this.ready || !this.gl || !this.stepProg || !this.renderProg || !this.quadVao || !this.canvas) return null;
    const tStart = typeof performance !== "undefined" ? performance.now() : 0;
    const gl = this.gl;
    gl.bindVertexArray(this.quadVao);
    gl.viewport(0, 0, GPU_WAVE_W, GPU_WAVE_H);
    gl.useProgram(this.stepProg);
    gl.uniform2f(gl.getUniformLocation(this.stepProg, "uTexel"), 1 / GPU_WAVE_W, 1 / GPU_WAVE_H);
    if (enemyBody && enemyBody.alive) {
      gl.uniform4f(
        gl.getUniformLocation(this.stepProg, "uEnemyBody"),
        enemyBody.x / ARENA_WIDTH,
        enemyBody.y / ARENA_HEIGHT,
        0.026,
        1.0
      );
    } else {
      gl.uniform4f(gl.getUniformLocation(this.stepProg, "uEnemyBody"), 0, 0, 0, 0);
    }

    const totalSteps = Math.max(substeps, impulses.length);
    for (let s = 0; s < totalSteps; s++) {
      const prevIdx = this.ringIdx % 3;
      const currIdx = (this.ringIdx + 1) % 3;
      const nextIdx = (this.ringIdx + 2) % 3;

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos[nextIdx]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texs[prevIdx]);
      gl.uniform1i(gl.getUniformLocation(this.stepProg, "uPrev"), 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.texs[currIdx]);
      gl.uniform1i(gl.getUniformLocation(this.stepProg, "uCurr"), 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.matTex);
      gl.uniform1i(gl.getUniformLocation(this.stepProg, "uMat"), 2);

      const imp = impulses[s];
      if (imp) {
        gl.uniform4f(
          gl.getUniformLocation(this.stepProg, "uImpulse"),
          imp.x / ARENA_WIDTH,
          imp.y / ARENA_HEIGHT,
          imp.amp,
          imp.owner
        );
      } else {
        gl.uniform4f(gl.getUniformLocation(this.stepProg, "uImpulse"), 0, 0, 0, 0);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      this.ringIdx = (this.ringIdx + 1) % 3;
    }

    // Render colored liquid-neon caustics to offscreen WebGL canvas
    const latestIdx = (this.ringIdx + 1) % 3;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.renderProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texs[latestIdx]);
    gl.uniform1i(gl.getUniformLocation(this.renderProg, "uCurr"), 0);
    gl.uniform1f(gl.getUniformLocation(this.renderProg, "uBoost"), boost);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Self-profiling thermal guard: if GPU step stalls >10ms for 4 consecutive frames, degrade gracefully to fast CPU PDE
    if (tStart > 0 && performance.now() - tStart > 10) {
      this.slowFrames += 1;
      if (this.slowFrames >= 4) this.ready = false;
    } else {
      this.slowFrames = 0;
    }

    return this.canvas;
  }
}
