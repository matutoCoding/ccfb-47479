import { ExamQuestion, ImagingParams, TuneTarget } from '../types';
import { normalizeDeg } from '../physics/optics';

/**
 * 考核题库：以"调到指定效果"的操作题为主，辅以两道概念选择题。
 * 操作题直接对成像参数区间打分，可复现、可机器评分。
 */
export const EXAM_QUESTIONS: ExamQuestion[] = [
  {
    id: 'q1-shadow-rotate',
    kind: 'tune',
    title: '第 1 题 · 浮雕阴影换向',
    prompt:
      '当前剪切方向为 45°。请将沃拉斯顿棱镜剪切方向旋转 90°（目标 135°±8°），观察浮雕阴影方向是否同步旋转。',
    sampleId: 'pinnularia',
    initial: { shearDirDeg: 45, polarizerDeg: 90 },
    targets: [{ key: 'shearDirDeg', label: '剪切方向', target: 135, tolerance: 8 }],
    explanation:
      'DIC 显示沿剪切方向的相位微分，剪切轴旋转 90° 后梯度方向与阴影方位整体旋转 90°，这是 DIC 最核心的方向性特征。',
  },
  {
    id: 'q2-max-contrast',
    kind: 'tune',
    title: '第 2 题 · 起偏器最大对比角',
    prompt:
      '起偏器与棱镜剪切轴成 45° 时干涉对比最大。当前剪切方向为 0°，请把起偏器调到最大对比工作角（45°±6°）。',
    sampleId: 'cheek-cell',
    initial: { shearDirDeg: 0, polarizerDeg: 0 },
    targets: [{ key: 'polarizerDeg', label: '起偏器角度', target: 45, tolerance: 6 }],
    explanation:
      '强度公式中的 sin²2(β−α) 因子在 β−α = 45° 时取 1；起偏器与棱镜轴平行或垂直时两束光无法在检偏器中干涉，图像消光。',
  },
  {
    id: 'q3-gray-bias',
    kind: 'tune',
    title: '第 3 题 · 补偿器灰背景调置',
    prompt:
      '偏置 Γ=0 时背景全黑。请调节补偿器，把背景调到中等灰度浮雕（Γ 目标 π/2 ≈ 1.57 rad，容差 0.35）。',
    sampleId: 'rbc',
    initial: { biasRad: 0 },
    targets: [{ key: 'biasRad', label: '补偿器偏置 Γ', target: Math.PI / 2, tolerance: 0.35 }],
    explanation:
      'Γ=π/2 时 sin²(Δ/2+π/4) 工作在曲线最陡的线性区，正负相位梯度分别变亮、变暗，形成立体感最强的灰背景浮雕。',
  },
  {
    id: 'q4-shear-amount',
    kind: 'tune',
    title: '第 4 题 · 剪切量与分辨力',
    prompt:
      '剪切过大会产生重影，过小则浮雕微弱。请把剪切量调到 0.45 µm（容差 0.12 µm），在羽纹硅藻上取得锐利无重影的肋纹浮雕。',
    sampleId: 'pinnularia',
    initial: { shearAmountUm: 1.5 },
    targets: [{ key: 'shearAmountUm', label: '剪切量', target: 0.45, tolerance: 0.12 }],
    explanation:
      '剪切量应接近物镜分辨率。远大于细节尺寸时两点采样退化为重影；过小时相位差不足、对比微弱。',
  },
  {
    id: 'q5-combo',
    kind: 'tune',
    title: '第 5 题 · 综合调机',
    prompt:
      '在圆筛藻上完成一组标准 DIC 工作参数：剪切方向 90°±10°、起偏器 135°±8°（与剪切轴保持 45°）、偏置 1.57 rad±0.4。三项目标全部达成才得分。',
    sampleId: 'cyclotella',
    initial: { shearDirDeg: 0, polarizerDeg: 45, biasRad: 0.5 },
    targets: [
      { key: 'shearDirDeg', label: '剪切方向', target: 90, tolerance: 10 },
      { key: 'polarizerDeg', label: '起偏器角度', target: 135, tolerance: 8 },
      { key: 'biasRad', label: '补偿器偏置', target: Math.PI / 2, tolerance: 0.4 },
    ],
    explanation: '综合运用棱镜方位、起偏角与补偿器偏置三个调节要素，得到方向性正确、对比饱满的 DIC 图像。',
  },
  {
    id: 'q6-focus',
    kind: 'tune',
    title: '第 6 题 · 焦面复位',
    prompt: '样本经过上下调焦后，请把焦面重新移回样本中部（focus = 0 ± 0.12），观察离焦模糊消失。',
    sampleId: 'skeletal-muscle',
    initial: { focus: 0.6 },
    targets: [{ key: 'focus', label: '焦面位置', target: 0, tolerance: 0.12 }],
    explanation: 'DIC 是光学切片技术，离焦后光学切片窗移出目标层并伴随模糊，复位焦面后横纹恢复锐利。',
  },
  {
    id: 'q7-concept-direction',
    kind: 'choice',
    title: '第 7 题 · 概念：阴影方向',
    prompt: '把 DIC 棱镜剪切方向从 0° 旋转到 90°，浮雕的阴影方向如何变化？',
    sampleId: 'cyclotella',
    choices: [
      '阴影方向不变，只有亮度变化',
      '阴影方位同步旋转 90°',
      '阴影方向旋转 180°（明暗反转）',
      '阴影完全消失',
    ],
    correctIndex: 1,
    explanation: 'DIC 成像的是沿剪切轴的相位梯度，剪切轴转 90°，微分方向与阴影方位也转 90°。',
  },
  {
    id: 'q8-concept-phase',
    kind: 'choice',
    title: '第 8 题 · 概念：相位物体',
    prompt: '为什么未经染色的透明活细胞在明场下几乎看不见，却能在 DIC 下呈现清晰浮雕？',
    sampleId: 'cheek-cell',
    choices: [
      'DIC 给细胞染上了颜色',
      '细胞只吸收光、不折射光',
      '细胞各部分折射率不同产生相位差，DIC 把相位梯度转换为强度差',
      'DIC 提高了照明光的波长',
    ],
    correctIndex: 2,
    explanation: '活细胞是相位物体：振幅几乎不变，但折射率差异产生相位分布。DIC 通过剪切干涉把相位的一阶导数转为可观察的强度变化。',
  },
];

/** 角度类参数做环形距离比较 */
function angleDiff(a: number, b: number): number {
  const d = Math.abs(normalizeDeg(a - b));
  return d > 180 ? 360 - d : d;
}

function withinTarget(p: ImagingParams, t: TuneTarget): boolean {
  const v = p[t.key] as number;
  if (t.key === 'shearDirDeg' || t.key === 'polarizerDeg') {
    return angleDiff(v, t.target) <= t.tolerance;
  }
  return Math.abs(v - t.target) <= t.tolerance;
}

export interface TuneScore {
  passed: boolean;
  ratio: number;
  detail: string;
}

/** 操作题评分：每个目标等权，全部命中才算 passed（综合题按比例给部分分） */
export function scoreTuneQuestion(q: ExamQuestion, params: ImagingParams): TuneScore {
  if (!q.targets) return { passed: false, ratio: 0, detail: '题目配置错误' };
  const hits = q.targets.map((t) => ({ t, ok: withinTarget(params, t) }));
  const ratio = hits.filter((h) => h.ok).length / hits.length;
  const passed = ratio >= (q.targets.length > 1 ? 0.999 : 1);
  const detail = hits
    .map(({ t, ok }) => {
      const v = params[t.key] as number;
      return `${t.label} ${formatVal(t.key, v)} / 目标 ${formatVal(t.key, t.target)}±${formatVal(
        t.key,
        t.tolerance,
      )} ${ok ? '✓' : '✗'}`;
    })
    .join('；');
  return { passed, ratio, detail };
}

export function scoreChoiceQuestion(q: ExamQuestion, chosen: number): { correct: boolean; detail: string } {
  const correct = chosen === q.correctIndex;
  return {
    correct,
    detail: correct ? '选择正确' : `选择错误，正确答案为第 ${(q.correctIndex ?? -1) + 1} 项`,
  };
}

function formatVal(key: keyof ImagingParams, v: number): string {
  if (key === 'biasRad') return v.toFixed(2) + ' rad';
  if (key === 'shearAmountUm') return v.toFixed(2) + ' µm';
  if (key === 'focus') return v.toFixed(2);
  return v.toFixed(1) + '°';
}
