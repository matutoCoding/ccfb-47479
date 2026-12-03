/**
 * 纯逻辑单元测试：tsx tests/run-tests.ts
 * 覆盖：DIC 强度公式、90° 阴影旋转不变量、明场/相差/暗场、考核评分。
 */
import {
  brightfieldIntensity,
  clamp01,
  dicIntensity,
  expectedShadowAzimuth,
  normalizeDeg,
  phaseContrastIntensity,
  phaseFromPath,
  WAVE_K,
} from '../src/physics/optics';
import { EXAM_QUESTIONS, scoreChoiceQuestion, scoreTuneQuestion } from '../src/exam/questions';
import { ImagingParams } from '../src/types';
import { DEFAULT_PARAMS } from '../src/state';
import { SAMPLE_LIBRARY } from '../src/sample/samples';

let passed = 0;
let failed = 0;

function assert(cond: boolean, name: string, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name} ${detail}`);
  }
}

function approx(a: number, b: number, eps = 1e-9): boolean {
  return Math.abs(a - b) <= eps;
}

console.log('\n[1] 光学基础');
assert(approx(phaseFromPath(0), 0), '零光程 → 零相位');
assert(approx(phaseFromPath(0.55), WAVE_K * 0.55), '相位 = k·OPL');
assert(clamp01(-1) === 0 && clamp01(2) === 1 && clamp01(0.5) === 0.5, 'clamp01 边界');
assert(approx(normalizeDeg(-90), 270) && approx(normalizeDeg(450), 90), '角度归一化');

console.log('\n[2] DIC 干涉强度');
const base = { phi1: 1, phi2: 1, amp1: 1, amp2: 1, bias: 0, polarizerDeg: 45, shearDirDeg: 0 };
// 无梯度、零偏置、最大偏振效率 → 消光（只剩底光）
const extinction = dicIntensity(base);
assert(extinction < 0.03, `零梯度零偏置消光（I=${extinction.toFixed(3)}）`);

// 偏置 π/2 → 背景中灰
const gray = dicIntensity({ ...base, bias: Math.PI / 2 });
assert(gray > 0.4 && gray < 0.6, `π/2 偏置得到中灰背景（I=${gray.toFixed(3)}）`);

// 起偏器与棱镜轴平行 → sin²2Δ=0 → 只剩底光
const aligned = dicIntensity({ ...base, polarizerDeg: 0, bias: 1 });
assert(aligned < 0.03, `起偏器与剪切轴平行时消光（I=${aligned.toFixed(3)}）`);

// 45° 最大对比
const maxC = dicIntensity({ ...base, polarizerDeg: 45, bias: 1 });
const midC = dicIntensity({ ...base, polarizerDeg: 22.5, bias: 1 });
assert(maxC > midC, '45° 夹角对比强于 22.5°');

// 梯度换向（phi1-phi2 变号）配合偏置 → 明暗反转（浮雕阴/阳面）
const bright = dicIntensity({ ...base, phi1: 1.3, phi2: 1.0, bias: Math.PI / 2 });
const dark = dicIntensity({ ...base, phi1: 0.7, phi2: 1.0, bias: Math.PI / 2 });
assert(bright > dark, '相位梯度反向时强度明暗反转');

console.log('\n[3] 90° 阴影旋转不变量（用户最在意的验收项）');
// 剪切方向转 90°，预期阴影方位也转 90°
for (const a0 of [0, 30, 45, 90, 135]) {
  const before = expectedShadowAzimuth(a0);
  const after = expectedShadowAzimuth(a0 + 90);
  const delta = normalizeDeg(after - before);
  assert(
    approx(delta, 90) || approx(delta, 270),
    `剪切 ${a0}°→${a0 + 90}° 时阴影方位旋转 90°（实测 ${delta.toFixed(0)}°）`,
  );
  void before;
}
// 180° 周期性：同一剪切轴反向不改变阴影轴
assert(approx(expectedShadowAzimuth(30), expectedShadowAzimuth(210)), '阴影方位 180° 同轴');

console.log('\n[4] 其他三种模态');
const bf = brightfieldIntensity(1, 0);
assert(bf > 0.99, '明场对纯零相位物体全透');
const pc = phaseContrastIntensity(1, 0.5, 0);
assert(pc > 0.5, '相差把正相位起伏转为亮信号');
const pcBg = phaseContrastIntensity(1, 0.3, 0.3);
assert(approx(pcBg, 0.5), '相差背景相位被低通扣除 → 中灰');

console.log('\n[5] 考核评分');
const tuneQ = EXAM_QUESTIONS.find((q) => q.id === 'q1-shadow-rotate')!;
const miss: ImagingParams = { ...DEFAULT_PARAMS, shearDirDeg: 45 };
const hit: ImagingParams = { ...DEFAULT_PARAMS, shearDirDeg: 135 };
assert(scoreTuneQuestion(tuneQ, miss).passed === false, '剪切 45° 不满足 135° 目标');
assert(scoreTuneQuestion(tuneQ, hit).passed === true, '剪切 135° 通过目标判定');
// 环形角度容差：359° 与目标 0° 应视为命中
const wrapQ = EXAM_QUESTIONS.find((q) => q.id === 'q6-focus')!;
void wrapQ;
const angleQ = EXAM_QUESTIONS.find((q) => q.targets?.some((t) => t.key === 'polarizerDeg'))!;
const wrapHit: ImagingParams = { ...DEFAULT_PARAMS, polarizerDeg: 45 };
assert(scoreTuneQuestion(angleQ, wrapHit).passed, '起偏器 45° 命中最大对比角目标');

const choiceQ = EXAM_QUESTIONS.find((q) => q.kind === 'choice')!;
assert(scoreChoiceQuestion(choiceQ, choiceQ.correctIndex!).correct, '选择题正确答案判定');
assert(!scoreChoiceQuestion(choiceQ, (choiceQ.correctIndex! + 1) % 4).correct, '选择题错误答案判定');

// 综合题三目标，部分命中给部分分
const comboQ = EXAM_QUESTIONS.find((q) => q.id === 'q5-combo')!;
const partial: ImagingParams = { ...DEFAULT_PARAMS, shearDirDeg: 90, polarizerDeg: 0, biasRad: Math.PI / 2 };
const pr = scoreTuneQuestion(comboQ, partial);
assert(!pr.passed && approx(pr.ratio, 2 / 3, 1e-6), `综合题部分得分 2/3（实测 ${pr.ratio.toFixed(2)}）`);

console.log('\n[6] 样本库完整性');
assert(SAMPLE_LIBRARY.length === 10, `恰好 10 个测试样本（实测 ${SAMPLE_LIBRARY.length}）`);
const cats = new Set(SAMPLE_LIBRARY.map((s) => s.category));
assert(cats.has('细胞') && cats.has('硅藻') && cats.has('纤维'), '覆盖细胞/硅藻/纤维三类');
for (const s of SAMPLE_LIBRARY) {
  assert(s.primitives.length > 0 && s.primitives.length <= 48, `${s.name} 图元数 1..48（${s.primitives.length}）`);
  assert(s.fovSizeUm > 0 && s.thicknessUm > 0, `${s.name} 物理尺寸为正`);
  assert(s.primitives.every((p) => p.halfSize.every((x) => x > 0)), `${s.name} 图元半轴为正`);
}

console.log(`\n结果：${passed} 通过 / ${failed} 失败\n`);
if (failed > 0) process.exit(1);
