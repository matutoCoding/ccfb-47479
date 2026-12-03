import { ImagingParams, Primitive, SampleDef } from '../types';
import { degToRad, LAMBDA_UM, WAVE_K } from '../physics/optics';
import { BLUR_FS, FIELD_FS, IMAGE_FS, QUAD_VS } from './shaders';

const MAX_PRIMS = 48;
const VEC4_PER_PRIM = 4;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('着色器编译失败: ' + log);
  }
  return sh;
}

function link(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('着色器链接失败: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

function makeTarget(
  gl: WebGL2RenderingContext,
  size: number,
  internal: number,
  format: number,
  type: number,
): { tex: WebGLTexture; fbo: WebGLFramebuffer } {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, size, size, 0, format, type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fbo };
}

export class DICRenderer {
  private gl: WebGL2RenderingContext;
  private fieldProg: WebGLProgram;
  private blurProg: WebGLProgram;
  private imageProg: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private ubo: WebGLBuffer;
  private fieldA: { tex: WebGLTexture; fbo: WebGLFramebuffer };
  private fieldB: { tex: WebGLTexture; fbo: WebGLFramebuffer };
  private lowpass: { tex: WebGLTexture; fbo: WebGLFramebuffer };
  private thumbTarget: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null = null;
  private thumbSize = 0;
  readonly simRes: number;
  private sample: SampleDef | null = null;
  private params: ImagingParams | null = null;
  private fieldDirty = true;
  private imageDirty = true;
  private rafHandle = 0;
  private quadMode = false;
  private thumbnailCache = new Map<string, string>();

  constructor(canvas: HTMLCanvasElement, simRes = 384) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('当前浏览器不支持 WebGL2，请使用新版 Chrome/Edge/Firefox');
    if (!gl.getExtension('EXT_color_buffer_float')) {
      throw new Error('显卡不支持浮点渲染缓冲（EXT_color_buffer_float）');
    }
    this.gl = gl;
    this.simRes = simRes;
    this.fieldProg = link(gl, QUAD_VS, FIELD_FS);
    this.blurProg = link(gl, QUAD_VS, BLUR_FS);
    this.imageProg = link(gl, QUAD_VS, IMAGE_FS);

    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.ubo = gl.createBuffer()!;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, MAX_PRIMS * VEC4_PER_PRIM * 16, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);

    this.fieldA = makeTarget(gl, simRes, gl.RGBA32F, gl.RGBA, gl.FLOAT);
    this.fieldB = makeTarget(gl, simRes, gl.RGBA32F, gl.RGBA, gl.FLOAT);
    this.lowpass = makeTarget(gl, simRes, gl.RGBA32F, gl.RGBA, gl.FLOAT);

    // 显卡驱动崩溃/休眠后上下文丢失：给出明确提示，避免静默黑屏
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.rafHandle);
      const tip = document.createElement('div');
      tip.className = 'notice warn';
      tip.style.cssText = 'position:absolute;inset:12px;z-index:5;display:flex;align-items:center;justify-content:center;text-align:center';
      tip.textContent = 'WebGL 上下文已丢失（显卡休眠或驱动重置），请刷新页面恢复仿真。';
      (canvas.parentElement ?? document.body).append(tip);
    });
  }

  setSample(sample: SampleDef) {
    if (this.sample?.id === sample.id) return;
    this.sample = sample;
    this.uploadPrimitives(sample.primitives);
    this.fieldDirty = true;
    this.scheduleDraw();
  }

  setParams(p: ImagingParams) {
    const layoutChanged = p.layout !== this.params?.layout;
    this.params = { ...p };
    this.quadMode = p.layout === 'quad';
    this.imageDirty = true;
    if (layoutChanged) this.imageDirty = true;
    this.scheduleDraw();
  }

  /** 焦面变化需要重算场积分；其余参数只重跑成像 */
  setFocusOnly(_focus: number) {
    this.fieldDirty = true;
    this.scheduleDraw();
  }

  invalidateField() {
    this.fieldDirty = true;
    this.scheduleDraw();
  }

  private uploadPrimitives(prims: Primitive[]) {
    const gl = this.gl;
    if (prims.length > MAX_PRIMS) throw new Error(`图元数量 ${prims.length} 超过上限 ${MAX_PRIMS}`);
    const data = new Float32Array(MAX_PRIMS * VEC4_PER_PRIM * 4);
    prims.forEach((p, i) => {
      const o = i * VEC4_PER_PRIM * 4;
      data.set([p.type, p.center[0], p.center[1], p.center[2]], o);
      data.set([p.halfSize[0], p.halfSize[1], p.halfSize[2], p.deltaN], o + 4);
      data.set([p.theta, p.axis[0], p.axis[1], p.axis[2]], o + 8);
      data.set([p.absorption, p.p0, 0, 0], o + 12);
    });
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data);
  }

  private scheduleDraw() {
    if (this.rafHandle) return;
    this.rafHandle = requestAnimationFrame(() => {
      this.rafHandle = 0;
      this.draw();
    });
  }

  /** 离焦半径（像素）：焦面越偏离样本中心越模糊 */
  private defocusRadius(): number {
    const f = Math.abs(this.params?.focus ?? 0);
    return Math.max(0, Math.min(12, Math.round((f - 0.12) * 13)));
  }

  private runField(target: { fbo: WebGLFramebuffer }, res: number, focus: number) {
    const gl = this.gl;
    const sample = this.sample!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, res, res);
    gl.useProgram(this.fieldProg);
    gl.uniform1i(gl.getUniformLocation(this.fieldProg, 'uPrimCount'), sample.primitives.length);
    gl.uniform1f(gl.getUniformLocation(this.fieldProg, 'uThickUm'), sample.thicknessUm);
    gl.uniform1f(gl.getUniformLocation(this.fieldProg, 'uWaveK'), WAVE_K);
    gl.uniform1f(gl.getUniformLocation(this.fieldProg, 'uFocus'), focus);
    gl.uniform1f(gl.getUniformLocation(this.fieldProg, 'uWindow'), 0.38);
    gl.uniform1i(gl.getUniformLocation(this.fieldProg, 'uZSteps'), 32);
    gl.uniform2f(gl.getUniformLocation(this.fieldProg, 'uTexel'), 1 / res, 1 / res);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private runBlur(
    src: WebGLTexture,
    dst: { fbo: WebGLFramebuffer },
    res: number,
    dir: [number, number],
    radius: number,
  ) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, res, res);
    gl.useProgram(this.blurProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(gl.getUniformLocation(this.blurProg, 'uSrc'), 0);
    gl.uniform2f(gl.getUniformLocation(this.blurProg, 'uTexel'), 1 / res, 1 / res);
    gl.uniform2f(gl.getUniformLocation(this.blurProg, 'uDir'), dir[0], dir[1]);
    gl.uniform1i(gl.getUniformLocation(this.blurProg, 'uRadius'), radius);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private runImage(
    src: WebGLTexture,
    lowTex: WebGLTexture,
    mode: number,
    res: number,
    viewport: [number, number, number, number],
    shearVec: [number, number],
  ) {
    const gl = this.gl;
    const p = this.params!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(...viewport);
    gl.useProgram(this.imageProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, lowTex);
    const u = (name: string) => gl.getUniformLocation(this.imageProg, name);
    gl.uniform1i(u('uField'), 0);
    gl.uniform1i(u('uBlur'), 1);
    gl.uniform2f(u('uTexel'), 1 / res, 1 / res);
    gl.uniform1i(u('uMode'), mode);
    gl.uniform2f(u('uShearVec'), shearVec[0], shearVec[1]);
    gl.uniform1f(u('uBias'), p.biasRad);
    const polFactor = Math.sin(2 * degToRad(p.polarizerDeg - p.shearDirDeg)) ** 2;
    gl.uniform1f(u('uPolFactor'), polFactor);
    gl.uniform1f(u('uShearScale'), res / 6);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** 当前参数下的剪切位移（UV 单位）与剪切角（弧度） */
  private shearVector(): [number, number] {
    const p = this.params!;
    const s = this.sample!;
    // 物理剪切量（微米）→ 归一化视场坐标 → UV
    const uvLen = p.shearAmountUm / s.fovSizeUm;
    const a = degToRad(p.shearDirDeg);
    return [uvLen * Math.cos(a), uvLen * Math.sin(a)];
  }

  private draw() {
    if (!this.sample || !this.params) return;
    const gl = this.gl;
    const res = this.simRes;
    gl.bindVertexArray(this.vao);

    if (this.fieldDirty) {
      // 1) 场积分 → fieldA
      this.runField(this.fieldA, res, this.params.focus);
      // 2) 离焦模糊（可分离两次，ping-pong）
      const rd = this.defocusRadius();
      if (rd >= 1) {
        this.runBlur(this.fieldA.tex, this.fieldB, res, [1, 0], rd);
        this.runBlur(this.fieldB.tex, this.fieldA, res, [0, 1], rd);
      }
      // 3) 相差用宽低通（固定半径 10）
      this.runBlur(this.fieldA.tex, this.fieldB, res, [1, 0], 10);
      this.runBlur(this.fieldB.tex, this.lowpass, res, [0, 1], 10);
      this.fieldDirty = false;
      this.imageDirty = true;
    }
    if (!this.imageDirty) return;

    const canvas = gl.canvas as HTMLCanvasElement;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cssW = canvas.clientWidth || res;
    const cssH = canvas.clientHeight || res;
    const w = Math.max(2, Math.round(cssW * dpr));
    const h = Math.max(2, Math.round(cssH * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.06, 0.07, 0.09, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const shear = this.shearVector();
    if (this.quadMode) {
      const hw = Math.floor(w / 2);
      const hh = Math.floor(h / 2);
      const quads: [number, number, number, number][] = [
        [0, hh, hw, h - hh],
        [hw, hh, w - hw, h - hh],
        [0, 0, hw, hh],
        [hw, 0, w - hw, hh],
      ];
      for (let m = 0; m < 4; m++) this.runImage(this.fieldA.tex, this.lowpass.tex, m, res, quads[m], shear);
    } else {
      const modeIdx = ['DIC', '明场', '相差', '暗场'].indexOf(this.params.mode);
      this.runImage(this.fieldA.tex, this.lowpass.tex, modeIdx, res, [0, 0, w, h], shear);
    }
    this.imageDirty = false;
  }

  /** 生成样本库缩略图（DIC 默认参数），返回 dataURL，结果内存缓存 */
  renderThumbnail(sample: SampleDef, size = 160): string {
    const cacheKey = `${sample.id}:${size}`;
    const cached = this.thumbnailCache.get(cacheKey);
    if (cached) return cached;

    const gl = this.gl;
    if (!this.thumbTarget || this.thumbSize !== size) {
      this.thumbTarget?.tex && gl.deleteTexture(this.thumbTarget.tex);
      this.thumbTarget?.fbo && gl.deleteFramebuffer(this.thumbTarget.fbo);
      this.thumbTarget = makeTarget(gl, size, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
      this.thumbSize = size;
    }
    const oldSample = this.sample;
    const oldParams = this.params;
    this.sample = sample;
    this.uploadPrimitives(sample.primitives);
    const thumbParams: ImagingParams = {
      polarizerDeg: 45,
      shearDirDeg: 45,
      shearAmountUm: Math.max(0.25, sample.fovSizeUm * 0.008),
      biasRad: Math.PI / 2,
      focus: 0,
      mode: 'DIC',
      layout: 'dic-only',
    };
    this.params = thumbParams;

    // 场积分（离屏浮点目标需要在 simRes 下做，再缩放到 RGBA8）
    this.runField(this.fieldA, this.simRes, 0);
    this.runBlur(this.fieldA.tex, this.fieldB, this.simRes, [1, 0], 10);
    this.runBlur(this.fieldB.tex, this.lowpass, this.simRes, [0, 1], 10);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.thumbTarget.fbo);
    gl.viewport(0, 0, size, size);
    gl.useProgram(this.imageProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldA.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lowpass.tex);
    const u = (name: string) => gl.getUniformLocation(this.imageProg, name);
    gl.uniform1i(u('uField'), 0);
    gl.uniform1i(u('uBlur'), 1);
    gl.uniform2f(u('uTexel'), 1 / this.simRes, 1 / this.simRes);
    gl.uniform1i(u('uMode'), 0);
    const a = degToRad(45);
    const uvLen = thumbParams.shearAmountUm / sample.fovSizeUm;
    gl.uniform2f(u('uShearVec'), uvLen * Math.cos(a), uvLen * Math.sin(a));
    gl.uniform1f(u('uBias'), thumbParams.biasRad);
    gl.uniform1f(u('uPolFactor'), 1);
    gl.uniform1f(u('uShearScale'), this.simRes / 6);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const pixels = new Uint8Array(size * size * 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

    // 恢复现场并刷新可见画面（缩略图改动了 UBO 与场纹理，必须强制重算）
    this.sample = oldSample;
    this.params = oldParams;
    if (oldSample) this.uploadPrimitives(oldSample.primitives);
    this.fieldDirty = true;
    this.scheduleDraw();

    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const srcRow = (size - 1 - y) * size * 4;
      img.data.set(pixels.subarray(srcRow, srcRow + size * 4), y * size * 4);
    }
    ctx.putImageData(img, 0, 0);
    const url = c.toDataURL('image/png');
    this.thumbnailCache.set(cacheKey, url);
    return url;
  }

  /** 读取当前 DIC 画面中心区域的平均强度（考核评分辅助） */
  sampleCenterIntensity(): number {
    const gl = this.gl;
    const n = 8;
    const buf = new Uint8Array(n * n * 4);
    const cx = Math.floor(gl.canvas.width / 2);
    const cy = Math.floor(gl.canvas.height / 2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(cx - n / 2, cy - n / 2, n, n, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    let sum = 0;
    for (let i = 0; i < n * n; i++) sum += buf[i * 4];
    return sum / (n * n * 255);
  }

  dispose() {
    cancelAnimationFrame(this.rafHandle);
    const gl = this.gl;
    [this.fieldA, this.fieldB, this.lowpass].forEach((t) => {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fbo);
    });
    gl.deleteBuffer(this.ubo);
    gl.deleteProgram(this.fieldProg);
    gl.deleteProgram(this.blurProg);
    gl.deleteProgram(this.imageProg);
  }
}

export function isWebGL2Available(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

export { LAMBDA_UM };
