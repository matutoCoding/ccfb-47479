/**
 * GLSL ES 3.00 着色器源码
 * 管线：场积分 Pass（折射率体积 → 相位/振幅纹理）
 *       模糊 Pass（模拟离焦 + 相差低通）
 *       成像 Pass（DIC / 明场 / 相差 / 暗场）
 */

export const QUAD_VS = /* glsl */ `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main(){
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/**
 * 场积分：对三维折射率模型沿光轴 z 做光线步进（Riemann 积分）。
 * 输出 R=相位 φ，G=振幅 A，B=局部折射率峰值（调试/记录用）。
 * 焦面用三角权窗模拟光学切片：离焦层权重降低，配合后续模糊形成分层效果。
 */
export const FIELD_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

layout(std140) uniform PrimBlock {
  vec4 prims[192]; // 每个图元 4 个 vec4（16 float），最多 48 个图元
};
uniform int uPrimCount;
uniform float uThickUm;   // 样本物理厚度（微米）
uniform float uWaveK;     // 2π/λ
uniform float uFocus;     // 焦面 -1..1
uniform float uWindow;    // 光学切片半宽（归一化 z）
uniform int uZSteps;
uniform vec2 uTexel;

vec3 rotateAxis(vec3 p, vec3 axis, float t) {
  float c = cos(t), s = sin(t);
  return p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
}

// 返回该图元在点 p 的折射率增量（0 表示在图元外）；dn<0 表示内部覆盖（低折射率细胞液）
float primDN(int idx, vec3 p, out float absorb) {
  vec4 a = prims[idx*4];
  vec4 b = prims[idx*4+1];
  vec4 c = prims[idx*4+2];
  vec4 d = prims[idx*4+3];
  absorb = abs(d.y);
  int type = int(a.x + 0.5);
  vec3 cen = a.yzw;
  vec3 s = b.xyz;
  float dn = b.w;
  float theta = c.x;
  vec3 axis = c.yzw;
  float p0 = d.x;

  vec3 q = rotateAxis(p - cen, axis, -theta);

  if (type == 0) {
    // 椭球
    vec3 k = q / max(s, vec3(1e-4));
    return dot(k, k) <= 1.0 ? dn : 0.0;
  }
  if (type == 1) {
    // 圆柱（默认沿 x 轴）
    float r2 = q.y*q.y + q.z*q.z;
    if (abs(q.x) <= s.x && r2 <= s.y*s.y) return dn;
    return 0.0;
  }
  if (type == 2) {
    // 双凹圆盘（轴沿 z）：中央薄、边缘厚
    float R = s.x;
    float r = length(q.xy) / R;
    if (r > 1.0) return 0.0;
    float zmax = s.z * clamp(0.32 + 0.68 * r * r, 0.0, 1.0);
    return abs(q.z) <= zmax ? dn : 0.0;
  }
  if (type == 3) {
    // 扭转扁带（沿 x）：横截面随 x 周期扭转
    float twist = (q.x / max(s.x, 1e-4)) * 6.2831853 * max(p0, 1.0);
    float cy = cos(twist), sy = sin(twist);
    vec2 yz = mat2(cy, -sy, sy, cy) * q.yz;
    if (abs(q.x) <= s.x && abs(yz.x) <= s.y && abs(yz.y) <= s.z) return dn;
    return 0.0;
  }
  if (type == 4) {
    // 横纹圆柱：dn 随 x 周期调制（肌节）
    float r2 = q.y*q.y + q.z*q.z;
    if (abs(q.x) <= s.x && r2 <= s.y*s.y) {
      float modu = 1.0 + 0.38 * sin(6.2831853 * q.x / max(p0, 1e-3));
      return dn * modu;
    }
    return 0.0;
  }
  // type == 5 带孔花纹硅壳（压扁椭球区域内做周期孔纹）
  vec3 k = q / max(s, vec3(1e-4));
  if (dot(k, k) > 1.0) return 0.0;
  float rn = length(q.xy) / max(s.x, 1e-4);
  float pore = 0.0;
  if (p0 < 0.5) {
    // 中心纲：同心环 + 放射孔纹
    float ringCoord = rn * 7.0;
    float ringR = fract(ringCoord);
    int ringIdx = int(floor(ringCoord));
    float angFreq = float(5 + ringIdx * 4);
    float ang = atan(q.y, q.x);
    float angGate = abs(sin(ang * angFreq * 0.5));
    if (ringR > 0.28 && ringR < 0.58 && angGate < 0.28) pore = 1.0;
  } else {
    // 羽纹纲：沿中缝两侧的周期性肋孔
    float gx = fract((q.x / max(s.x, 1e-4) + 1.0) * 9.0);
    float gy = fract(abs(q.y) / max(s.y, 1e-4) * 5.0);
    if (gx > 0.42 && gx < 0.68 && gy > 0.35 && gy < 0.72) pore = 1.0;
  }
  return pore > 0.5 ? 0.0 : dn;
}

void main() {
  vec3 p = vec3(vUv * 2.0 - 1.0, 0.0);
  float dz = 2.0 / float(uZSteps);
  float dzUm = uThickUm / float(uZSteps);
  float phi = 0.0;
  float amp = 1.0;
  float dnPeak = 0.0;

  for (int i = 0; i < 64; i++) {
    if (i >= uZSteps) break;
    float z = -1.0 + (float(i) + 0.5) * dz;
    p.z = z;
    float dnT = 0.0;
    bool covered = false;
    for (int j = 0; j < 48; j++) {
      if (j >= uPrimCount) break;
      float absorb = 0.0;
      float v = primDN(j, p, absorb);
      // v<0 表示低折射率覆盖体（如细胞液），取 min；普通图元取 max
      if (v != 0.0) {
        if (!covered) { dnT = abs(v); covered = true; }
        else dnT = v >= 0.0 ? max(dnT, v) : min(dnT, -v);
      }
      if (absorb > 0.0) amp *= exp(-absorb * dzUm);
      dnPeak = max(dnPeak, abs(v));
    }
    // 光学切片三角权窗
    float w = max(0.0, 1.0 - abs(z - uFocus) / max(uWindow, 1e-3));
    phi += uWaveK * dnT * dzUm * w;
  }
  outColor = vec4(phi, amp, dnPeak, 1.0);
}`;

/** 可分离高斯模糊（水平/垂直由 uDir 控制） */
export const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform vec2 uDir;
uniform int uRadius;

void main() {
  vec4 sum = texture(uSrc, vUv) * 0.227027;
  float wSum = 0.227027;
  float w1 = 0.1945946, w2 = 0.1216216, w3 = 0.054054, w4 = 0.016216;
  // 半径较小时按比例收缩权重，保证能量守恒
  for (int r = 1; r <= 4; r++) {
    if (r > uRadius) break;
    float w = r==1?w1 : r==2?w2 : r==3?w3 : w4;
    vec2 off = uDir * uTexel * float(r);
    sum += (texture(uSrc, vUv + off) + texture(uSrc, vUv - off)) * w;
    wSum += 2.0 * w;
  }
  outColor = sum / wSum;
}`;

/**
 * 成像 Pass：同一相位/振幅场，四种显微模态各自成像。
 * DIC 公式与 physics/optics.ts 中 dicIntensity 严格一致。
 */
export const IMAGE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uField;
uniform sampler2D uBlur;
uniform vec2 uTexel;
uniform int uMode;       // 0=DIC 1=明场 2=相差 3=暗场
uniform vec2 uShearVec;  // 剪切位移（UV 单位，方向已含角度）
uniform float uBias;     // 补偿器偏置 Γ
uniform float uPolFactor;// sin²2(β-α)
uniform float uShearScale; // 有限差分 fallback 时的梯度尺度

// 教学显示增益：弱相位活细胞的原生对比很柔和，放大相位差让浮雕更醒目
// （等价于选用更厚 / Δn 更大的教学标本，不改变干涉公式形式）
const float PHASE_GAIN = 2.2;

vec3 toneMap(float I) {
  I = clamp(I, 0.0, 1.0);
  // gamma 1.55 + 显微镜目镜常见的轻微冷色调
  float g = pow(I, 1.0 / 1.55);
  return vec3(g * 0.96, g * 0.99, min(1.0, g * 1.06 + 0.01));
}

void main() {
  vec4 f = texture(uField, vUv);
  float phi = f.r;
  float amp = f.g;
  float I = 0.0;

  if (uMode == 0) {
    // DIC：两点复振幅经检偏器干涉
    vec4 f2 = texture(uField, vUv + uShearVec);
    float delta = (phi - f2.r) * PHASE_GAIN + uBias;
    I = 0.015 + 0.985 * uPolFactor * amp * f2.g * sin(delta * 0.5) * sin(delta * 0.5);
  } else if (uMode == 1) {
    // 明场：相位物体几乎不可见，仅极淡相位阴影
    I = amp * (1.0 - 0.06 * abs(sin(phi)));
  } else if (uMode == 2) {
    // 相差（Zernike 简化）：减去低通背景相位，零级相移 π/2 后转为强度
    float phiLow = texture(uBlur, vUv).r;
    I = clamp(amp * (0.5 + 0.42 * (phi - phiLow)), 0.0, 1.0);
  } else {
    // 暗场：只保留高空间频率（相位梯度）能量
    float gx = texture(uField, vUv + vec2(uTexel.x, 0.0)).r
             - texture(uField, vUv - vec2(uTexel.x, 0.0)).r;
    float gy = texture(uField, vUv + vec2(0.0, uTexel.y)).r
             - texture(uField, vUv - vec2(0.0, uTexel.y)).r;
    float grad = length(vec2(gx, gy)) * uShearScale;
    I = clamp(amp * min(1.0, grad * 0.9), 0.0, 1.0);
  }
  outColor = vec4(toneMap(I), 1.0);
}`;
