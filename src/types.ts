/**
 * 全局类型定义
 */

/** 图元类型 —— 三维折射率模型由若干图元叠加而成 */
export enum PrimitiveType {
  /** 椭球体（球、椭球细胞） */
  Ellipsoid = 0,
  /** 圆柱（纤维主轴） */
  Cylinder = 1,
  /** 双凹圆盘（红细胞） */
  Biconcave = 2,
  /** 扭转扁带（胶原纤维） */
  TwistedRibbon = 3,
  /** 带周期横纹的圆柱（骨骼肌） */
  StriatedCylinder = 4,
  /** 带孔花纹的壳（硅藻，p0: 0=中心辐射 1=羽状） */
  PatternedShell = 5,
}

/**
 * 图元描述（std140 UBO，每个图元 12 个 float）
 * data: [type, cx, cy, cz, sx, sy, sz, theta, axisX, axisY, axisZ, p0]
 *  - c: 归一化中心坐标（视场 x/y∈[-1,1]，z∈[-1,1]）
 *  - s: 半轴/半厚度
 *  - theta: 绕轴旋转角（弧度）
 *  - axis : 旋转轴
 *  - p0: 类型专用参数
 */
export interface Primitive {
  type: PrimitiveType;
  center: [number, number, number];
  halfSize: [number, number, number];
  theta: number;
  axis: [number, number, number];
  p0: number;
  /** 该图元带来的折射率增量 Δn（相对于基质） */
  deltaN: number;
  /** 吸收系数（0 为纯相位物体） */
  absorption: number;
}

/** 样本类别 */
export type SampleCategory = '细胞' | '硅藻' | '纤维';

/** 样本定义：程序化三维折射率模型 */
export interface SampleDef {
  id: string;
  name: string;
  latinName?: string;
  category: SampleCategory;
  /** 基质折射率 */
  mediumN: number;
  /** 物理横向视场边长（微米），决定相位尺度 */
  fovSizeUm: number;
  /** 样本厚度（微米） */
  thicknessUm: number;
  /** 教学说明 */
  description: string;
  primitives: Primitive[];
}

/** 成像参数（光路 + 成像页共用） */
export interface ImagingParams {
  /** 起偏器角度（度），相对于实验室 x 轴 */
  polarizerDeg: number;
  /** 沃拉斯顿棱镜剪切方向（度），双折射轴之一；浮雕阴影沿此方向 */
  shearDirDeg: number;
  /** 剪切量（微米） */
  shearAmountUm: number;
  /** 补偿器偏置相位 Γ（弧度） */
  biasRad: number;
  /** 焦面位置：-1..1，0 为样本中部 */
  focus: number;
  /** 观察模式 */
  mode: ImagingMode;
  /** 对比布局 */
  layout: 'dic-only' | 'quad';
}

export type ImagingMode = 'DIC' | '明场' | '相差' | '暗场';

export const ALL_MODES: ImagingMode[] = ['DIC', '明场', '相差', '暗场'];

/** 考核题目 */
export interface ExamQuestion {
  id: string;
  kind: 'tune' | 'choice';
  title: string;
  prompt: string;
  sampleId: string;
  /** 进入题目时的初始参数（在默认参数上覆盖，用于制造需要学生修正的工作状态） */
  initial?: Partial<ImagingParams>;
  /** tune: 目标参数区间（含容差） */
  targets?: TuneTarget[];
  /** choice: 选项与正确答案索引 */
  choices?: string[];
  correctIndex?: number;
  /** 教学解析 */
  explanation: string;
}

export interface TuneTarget {
  key: keyof ImagingParams;
  label: string;
  /** 目标值（角度为度，剪切为微米，偏置为弧度） */
  target: number;
  /** 容差 */
  tolerance: number;
}

/** 一次参数调节记录 */
export interface ActionLog {
  t: number;
  examId?: string;
  action: string;
  detail?: string;
}

/** 考核提交记录（IndexedDB 持久化） */
export interface ExamRecord {
  id: string;
  studentId: string;
  studentName: string;
  startedAt: number;
  submittedAt: number;
  durationSec: number;
  score: number;
  maxScore: number;
  perQuestion: {
    questionId: string;
    score: number;
    maxScore: number;
    detail: string;
  }[];
  logs: ActionLog[];
}

/** 自由练习会话（操作记录） */
export interface PracticeSession {
  id: string;
  studentId: string;
  studentName: string;
  startedAt: number;
  endedAt: number;
  sampleId: string;
  logs: ActionLog[];
}

export interface StudentProfile {
  id: string;
  name: string;
  className: string;
  createdAt: number;
}
