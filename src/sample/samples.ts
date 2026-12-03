import { Primitive, PrimitiveType, SampleDef } from '../types';

function prim(
  type: PrimitiveType,
  center: [number, number, number],
  halfSize: [number, number, number],
  deltaN: number,
  opts: Partial<Pick<Primitive, 'theta' | 'axis' | 'p0' | 'absorption'>> = {},
): Primitive {
  return {
    type,
    center,
    halfSize,
    deltaN,
    theta: opts.theta ?? 0,
    axis: opts.axis ?? [0, 0, 1],
    p0: opts.p0 ?? 0,
    absorption: opts.absorption ?? 0,
  };
}

const ELLIP = PrimitiveType.Ellipsoid;
const CYL = PrimitiveType.Cylinder;
const RBC = PrimitiveType.Biconcave;
const RIBBON = PrimitiveType.TwistedRibbon;
const STRIATED = PrimitiveType.StriatedCylinder;
const SHELL = PrimitiveType.PatternedShell;

/**
 * 十个程序化测试样本。
 * 坐标约定：视场 x,y ∈ [-1,1]，z ∈ [-1,1]（z 为光轴）；
 * Δn 为相对基质的折射率增量，典型细胞 0.03~0.12，硅质硅藻壳 ~0.15。
 */
export const SAMPLE_LIBRARY: SampleDef[] = [
  {
    id: 'cheek-cell',
    name: '人口腔上皮细胞',
    latinName: 'Buccal epithelial cell',
    category: '细胞',
    mediumN: 1.333,
    fovSizeUm: 80,
    thicknessUm: 8,
    description:
      '扁平不规则细胞体，内含高折射率细胞核与细小颗粒。DIC 下可见细胞边界与核的立体浮雕，是最经典的教学标本。',
    primitives: [
      prim(ELLIP, [0, 0, 0], [0.78, 0.55, 0.16], 0.045),
      prim(ELLIP, [-0.12, 0.05, 0.02], [0.2, 0.17, 0.12], 0.1),
      prim(ELLIP, [0.35, 0.25, 0.05], [0.05, 0.045, 0.04], 0.08),
      prim(ELLIP, [-0.4, -0.25, -0.03], [0.04, 0.05, 0.035], 0.075),
      prim(ELLIP, [0.15, -0.3, 0.04], [0.035, 0.04, 0.03], 0.07),
      prim(ELLIP, [0.5, -0.1, -0.02], [0.045, 0.035, 0.03], 0.07),
    ],
  },
  {
    id: 'rbc',
    name: '人血红细胞',
    latinName: 'Erythrocyte',
    category: '细胞',
    mediumN: 1.333,
    fovSizeUm: 30,
    thicknessUm: 2.5,
    description:
      '双凹圆盘状，中央凹陷处光程最短。DIC 下呈 characteristic 甜甜圈浮雕，转动剪切方向可观察阴影绕盘旋转。',
    primitives: [
      prim(RBC, [0, 0, 0], [0.62, 0.62, 0.2], 0.09),
      prim(RBC, [1.05, 0.55, 0.1], [0.4, 0.4, 0.14], 0.09),
      prim(RBC, [-1.0, -0.6, -0.05], [0.45, 0.45, 0.15], 0.09),
      prim(RBC, [0.85, -0.85, 0], [0.36, 0.36, 0.13], 0.09),
    ],
  },
  {
    id: 'neutrophil',
    name: '中性粒细胞',
    latinName: 'Neutrophil',
    category: '细胞',
    mediumN: 1.333,
    fovSizeUm: 25,
    thicknessUm: 6,
    description:
      '球形细胞体内含分叶核（3 叶）与大量溶酶体颗粒。颗粒密度高，DIC 浮雕纹理丰富，适合练习补偿器偏置。',
    primitives: [
      prim(ELLIP, [0, 0, 0], [0.72, 0.7, 0.34], 0.05),
      prim(ELLIP, [-0.22, 0.15, 0.08], [0.2, 0.16, 0.14], 0.11),
      prim(ELLIP, [0.05, 0.22, 0.05], [0.18, 0.15, 0.13], 0.11),
      prim(ELLIP, [0.24, 0.02, 0.1], [0.17, 0.14, 0.12], 0.11),
      ...granules(26, 0.55, 0.045, 0.085),
    ],
  },
  {
    id: 'plant-epidermis',
    name: '洋葱表皮细胞（拼接薄壁组织）',
    latinName: 'Allium cepa epidermis',
    category: '细胞',
    mediumN: 1.33,
    fovSizeUm: 120,
    thicknessUm: 10,
    description:
      '多边形细胞以细胞壁拼接，每个细胞内有细胞核与液泡。细胞壁折射率高，DIC 下蜂窝状轮廓极具立体感。',
    primitives: [
      ...plantGrid(),
      prim(ELLIP, [-0.5, 0.28, 0.03], [0.12, 0.1, 0.09], 0.09),
      prim(ELLIP, [0.35, -0.3, 0.02], [0.11, 0.09, 0.08], 0.09),
      prim(ELLIP, [0.55, 0.35, -0.02], [0.1, 0.085, 0.08], 0.09),
    ],
  },
  {
    id: 'pinnularia',
    name: '羽纹硅藻',
    latinName: 'Pinnularia sp.',
    category: '硅藻',
    mediumN: 1.333,
    fovSizeUm: 60,
    thicknessUm: 5,
    description:
      '船形硅质壳面，中央壳缝两侧排列羽状肋纹。硅壳 Δn 大、浮雕锐利，是检验 DIC 分辨力与剪切量设置的标准标本。',
    primitives: [
      prim(SHELL, [0, 0, 0], [0.85, 0.26, 0.1], 0.16, { p0: 1 }),
      prim(ELLIP, [0, 0, 0.02], [0.08, 0.06, 0.05], 0.1),
    ],
  },
  {
    id: 'cyclotella',
    name: '中心纲圆筛藻',
    latinName: 'Cyclotella sp.',
    category: '硅藻',
    mediumN: 1.333,
    fovSizeUm: 45,
    thicknessUm: 4,
    description:
      '圆盘形硅壳，孔纹呈同心环与放射状排列。旋转剪切方向 90°，可清楚看到径向纹理的明暗整体换向。',
    primitives: [prim(SHELL, [0, 0, 0], [0.72, 0.72, 0.09], 0.16, { p0: 0 })],
  },
  {
    id: 'fragilaria',
    name: '脆杆藻群体',
    latinName: 'Fragilaria sp.',
    category: '硅藻',
    mediumN: 1.333,
    fovSizeUm: 90,
    thicknessUm: 4,
    description:
      '多个长杆状硅壳连成扇形群体。杆体互相平行，适合观察剪切方向与样本结构平行/垂直时浮雕强弱的变化。',
    primitives: [
      prim(SHELL, [-0.55, -0.35, 0], [0.5, 0.09, 0.07], 0.15, { theta: 0.5, axis: [0, 0, 1], p0: 1 }),
      prim(SHELL, [-0.1, -0.12, 0.02], [0.52, 0.09, 0.07], 0.15, { theta: 0.5, axis: [0, 0, 1], p0: 1 }),
      prim(SHELL, [0.35, 0.12, -0.02], [0.48, 0.09, 0.07], 0.15, { theta: 0.5, axis: [0, 0, 1], p0: 1 }),
      prim(SHELL, [0.72, 0.42, 0.01], [0.42, 0.08, 0.06], 0.15, { theta: 0.5, axis: [0, 0, 1], p0: 1 }),
    ],
  },
  {
    id: 'collagen',
    name: '胶原纤维束',
    latinName: 'Collagen fibers',
    category: '纤维',
    mediumN: 1.335,
    fovSizeUm: 100,
    thicknessUm: 6,
    description:
      '数条周期性扭转的扁带相互交叠。扭转带来沿纤维轴向的周期明暗，DIC 下呈绳状浮雕，剪切方向决定哪一侧被打亮。',
    primitives: [
      prim(RIBBON, [0, 0.25, 0], [1.05, 0.07, 0.05], 0.07, { theta: 0.18, axis: [0, 0, 1] }),
      prim(RIBBON, [-0.1, -0.15, 0.03], [0.95, 0.07, 0.05], 0.07, { theta: -0.12, axis: [0, 0, 1] }),
      prim(RIBBON, [0.25, -0.45, -0.02], [0.8, 0.06, 0.045], 0.07, { theta: 0.32, axis: [0, 0, 1] }),
    ],
  },
  {
    id: 'skeletal-muscle',
    name: '骨骼肌纤维（横纹肌）',
    latinName: 'Skeletal muscle fiber',
    category: '纤维',
    mediumN: 1.335,
    fovSizeUm: 80,
    thicknessUm: 12,
    description:
      '粗大圆柱状肌纤维，表面有规则明暗横纹（肌节），内部含多个核。横纹周期与剪切量的匹配是 DIC 调节的典型练习。',
    primitives: [
      prim(STRIATED, [0, 0.18, 0], [1.1, 0.16, 0.14], 0.06, { p0: 0.16 }),
      prim(STRIATED, [0.1, -0.22, 0.02], [1.0, 0.14, 0.12], 0.06, { theta: 0.05, axis: [0, 0, 1], p0: 0.16 }),
      prim(ELLIP, [-0.4, 0.18, 0.08], [0.09, 0.07, 0.06], 0.1),
      prim(ELLIP, [0.3, 0.16, 0.07], [0.08, 0.065, 0.06], 0.1),
      prim(ELLIP, [0.55, -0.22, 0.09], [0.08, 0.06, 0.055], 0.1),
    ],
  },
  {
    id: 'plant-fiber',
    name: '植物导管纤维',
    latinName: 'Xylem vessel',
    category: '纤维',
    mediumN: 1.33,
    fovSizeUm: 110,
    thicknessUm: 9,
    description:
      '加厚木质化管壁的长管状纤维，壁面有螺旋纹理。高折射率厚壁在 DIC 下边缘极亮，适合演示明场与 DIC 的差异。',
    primitives: [
      prim(CYL, [0, 0.22, 0], [1.15, 0.1, 0.09], 0.1, { theta: 0.1, axis: [0, 0, 1] }),
      prim(CYL, [0.2, -0.2, 0.02], [1.0, 0.09, 0.08], 0.1, { theta: -0.16, axis: [0, 0, 1] }),
      prim(RIBBON, [0, 0.22, 0.02], [1.1, 0.045, 0.03], 0.05, { theta: 0.1, axis: [0, 0, 1], p0: 1 }),
      prim(RIBBON, [0.2, -0.2, 0.04], [0.95, 0.04, 0.028], 0.05, { theta: -0.16, axis: [0, 0, 1], p0: 1 }),
    ],
  },
];

/** 确定性伪随机（不需要 Math.random，保证每台机器样本一致） */
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function granules(count: number, spread: number, nMin: number, nMax: number): Primitive[] {
  const out: Primitive[] = [];
  for (let i = 0; i < count; i++) {
    const a = hash(i) * Math.PI * 2;
    const r = hash(i + 100) * spread;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r * 0.85;
    const z = (hash(i + 200) - 0.5) * 0.25;
    const s = 0.025 + hash(i + 300) * 0.03;
    out.push(prim(ELLIP, [x, y, z], [s, s, s * 0.8], nMin + hash(i + 400) * (nMax - nMin)));
  }
  return out;
}

/** 洋葱表皮：5×3 个多边形细胞，用压扁的椭球壳近似薄壁细胞室 */
function plantGrid(): Primitive[] {
  const out: Primitive[] = [];
  const cols = 5;
  const rows = 3;
  const cw = 0.42;
  const ch = 0.5;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = (c - (cols - 1) / 2) * (cw * 1.05) + (r % 2) * cw * 0.5;
      const y = (r - (rows - 1) / 2) * (ch * 1.05);
      const jx = (hash(r * 9 + c) - 0.5) * 0.05;
      const jy = (hash(r * 9 + c + 50) - 0.5) * 0.05;
      // 高折射率薄壁 + 低折射率细胞液主体（负 Δn 走着色器 min 覆盖分支）
      out.push(prim(ELLIP, [x + jx, y + jy, 0], [cw * 0.56, ch * 0.56, 0.13], 0.11));
      out.push(prim(ELLIP, [x + jx, y + jy, 0], [cw * 0.48, ch * 0.48, 0.1], -0.02));
    }
  }
  return out;
}

export function getSample(id: string): SampleDef {
  const s = SAMPLE_LIBRARY.find((x) => x.id === id);
  if (!s) throw new Error(`未知样本: ${id}`);
  return s;
}
