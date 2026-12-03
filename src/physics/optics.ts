/**
 * DIC 光学物理（纯 TypeScript，可单元测试）
 *
 * 相干成像链：
 *   相位物体 → 复振幅透射率 t(x,y)=A·exp(iφ(x,y))
 *   沃拉斯顿棱镜把光分成两束正交偏振光，在物面产生横向剪切 d（方向角 α）
 *   两束光复振幅: E1 = t(x)，E2 = t(x + d·eα)
 *   补偿器引入偏置相位 Γ；检偏器（与起偏器正交）把两束光投影到同一方向发生干涉
 *
 * 琼斯推导（检偏器角度 = 起偏器角度 β + 90°）：
 *   I = sin²2(β−α) · A1·A2 · sin²( (φ(x) − φ(x+d) + Γ) / 2 )
 *
 *   - 小剪切时 φ(x) − φ(x+d) ≈ −d·∂φ/∂eα，即 DIC 显示的是沿剪切方向的相位梯度
 *   - sin²2(β−α)：起偏器与棱镜轴成 45° 时对比最大，平行/垂直时消光
 *   - Γ = 0 且无梯度处 I = 0（暗背景）；调 Γ 得到灰背景浮雕（典型教学工作点）
 *   - α 旋转 90°，梯度方向与阴影方向同步旋转 90° —— 本系统重点验证项
 */

/** 绿光波长（微米），显微镜最常用的照明波长 */
export const LAMBDA_UM = 0.55;

/** 2π/λ（微米^-1），光程差 → 相位 */
export const WAVE_K = (2 * Math.PI) / LAMBDA_UM;

/**
 * 由折射率场计算相位（光程差积分）
 * @param deltaNPath 沿光路积分的 ∫Δn dz（微米）
 * @returns 相位（弧度）
 */
export function phaseFromPath(deltaNPathUm: number): number {
  return WAVE_K * deltaNPathUm;
}

/**
 * DIC 干涉强度（标量形式，与 GLSL 成像着色器保持同一公式）
 * @returns 0..1 强度
 */
export function dicIntensity(args: {
  phi1: number;
  phi2: number;
  amp1: number;
  amp2: number;
  bias: number;
  polarizerDeg: number;
  shearDirDeg: number;
}): number {
  const { phi1, phi2, amp1, amp2, bias, polarizerDeg, shearDirDeg } = args;
  const d2r = Math.PI / 180;
  const polFactor = Math.sin(2 * ((polarizerDeg - shearDirDeg) * d2r)) ** 2;
  const delta = phi1 - phi2 + bias;
  // 0.015 底光：完全消光时保留微弱背景，避免纯黑掩盖结构
  return 0.015 + 0.985 * polFactor * amp1 * amp2 * Math.sin(delta / 2) ** 2;
}

/**
 * 明场强度：振幅物体直接显示，相位物体仅见极淡阴影（教学上提示"明场看不到相位"）
 */
export function brightfieldIntensity(amp: number, phi: number): number {
  const faintPhase = 0.06 * Math.abs(Math.sin(phi));
  return clamp01(amp * (1 - faintPhase));
}

/**
 * 相差（Zernike 简化模型）：
 * 相位板把零级相位移相 π/2，相位梯度信息转为强度变化。
 * φLow 为低通后的背景相位（均值场），相减后突出局部相位起伏。
 */
export function phaseContrastIntensity(amp: number, phi: number, phiLow: number): number {
  const dPhi = phi - phiLow;
  return clamp01(amp * (0.5 + 0.42 * dPhi));
}

/** 暗场：只显示高空间频率（梯度大）的区域，背景为黑 */
export function darkfieldIntensity(gradMag: number, amp: number): number {
  return clamp01(amp * Math.min(1, gradMag * 0.9));
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function degToRad(d: number): number {
  return (d * Math.PI) / 180;
}

export function radToDeg(r: number): number {
  return (r * 180) / Math.PI;
}

/** 角度归一化到 [0,360) */
export function normalizeDeg(d: number): number {
  return ((d % 360) + 360) % 360;
}

/**
 * 剪切方向改变 90° 时，阴影方位角的预期变化（用于考核与单元测试）。
 * DIC 浮雕阴影沿剪切轴分布，因此阴影方位角 = 剪切角（相差 180° 视为同一轴）。
 */
export function expectedShadowAzimuth(shearDirDeg: number): number {
  return normalizeDeg(shearDirDeg) % 180;
}
