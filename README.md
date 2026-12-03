# DIC 微分干涉显微成像仿真系统

面向医学院显微镜实验课的浏览器内 **DIC（Differential Interference Contrast）微分干涉显微成像仿真**。
无需任何后端、无需安装硬件驱动，打开浏览器即可让全班同时练习 DIC 调机。

- 技术栈：TypeScript + WebGL2（GLSL ES 3.00，浮点渲染缓冲）+ IndexedDB + Vite
- 纯前端：样本、成绩、操作记录全部存在浏览器本地 IndexedDB

## 启动

```bash
npm install
npm run dev        # 开发服务器 http://127.0.0.1:5173
npm run build      # 类型检查 + 生产构建（输出 dist/）
npm run preview    # 预览生产构建
npm test           # 纯逻辑单元测试（光学公式/评分/样本库，56 项）
node tests/browser-smoke.mjs   # 无头浏览器冒烟测试（需先 npm run preview -- --port 5174 --strictPort）
```

要求支持 WebGL2 与 `EXT_color_buffer_float` 的浏览器（近年的 Chrome / Edge / Firefox 均可）。

## 五个页面

| 页面 | 功能 |
| --- | --- |
| 样本库 | 10 个程序化三维折射率模型（细胞 4 / 硅藻 3 / 纤维 3），缩略图由同一 GL 管线渲染 |
| 光路 | 透射 DIC 光路 SVG 示意，起偏器/棱镜/补偿器角度与参数实时联动 |
| 成像 | 实时 DIC 成像，单模态或 DIC/明场/相差/暗场四宫格对比，带刷新耗时测量 |
| 考核 | 6 道"调到指定效果"操作题 + 2 道概念选择题，实时目标判定，提交入库 |
| 课堂记录 | 学生概览、考核成绩、练习会话、逐题判定与完整操作轨迹回看 |

## 成像原理与实现

样本用若干解析图元（椭球、圆柱、双凹圆盘、扭转扁带、横纹圆柱、带孔硅壳）描述三维折射率
增量场 Δn(x,y,z)，全部计算在 GPU 三段着色器管线中完成：

1. **场积分 Pass**：沿光轴 z 光线步进，积分光程差得到相位 φ(x,y) = (2π/λ)∫Δn dz，同时得到振幅 A(x,y)；
   焦面用三角权窗实现光学切片，离焦层权重下降。
2. **模糊 Pass**：可分离高斯模糊，半径随离焦量增大；另一组宽低通供相差模态扣除零级背景。
3. **成像 Pass**：同一相位/振幅场按四种模态分别成像。

DIC 强度（与 `src/physics/optics.ts` 中标量公式严格一致）：

```
I = 0.015 + 0.985·sin²2(β−α)·A₁A₂·sin²( (φ(x) − φ(x + d·eα) + Γ) / 2 )
```

- α：沃拉斯顿棱镜剪切方向；d：剪切量；β：起偏器角度；Γ：补偿器偏置
- 小剪切时 φ(x) − φ(x+d) ≈ −d·∂φ/∂eα，即 DIC 显示沿剪切方向的**相位一阶导数（浮雕）**
- **α 旋转 90°，微分方向与阴影方位同步旋转 90°**（本系统的核心验收项，见 `tests/browser-smoke.mjs` 两组角度对验证）
- β 与 α 成 45° 时对比最大，平行/垂直时消光；Γ=0 暗背景，Γ=π/2 灰背景浮雕

## 性能

分级刷新：调偏振/剪切/偏置只重跑成像 Pass（一次全屏着色器），焦面或样本变化才重算场积分。
冒烟测试实测（SwiftShader 软件渲染，真实 GPU 更快）：

- 剪切调参端到端 **≈60 ms**（要求 <500 ms ✓）
- 焦面变化重算场积分 ≈470 ms

## 目录结构

```
src/
  physics/optics.ts        光学标量公式（与 GLSL 同式，可单测）
  sample/samples.ts        10 个程序化样本定义
  render/shaders.ts        场积分 / 模糊 / 成像三段 GLSL
  render/DICRenderer.ts    WebGL2 管线、UBO、帧缓冲、缩略图
  exam/questions.ts        题库与评分（环形角度容差）
  db/indexeddb.ts          学生/考核/练习/设置 持久化
  pages/                   五个页面
  ui/                      通用组件（滑块、分段按钮、成像画布、参数面板）
tests/
  run-tests.ts             56 项单元测试
  browser-smoke.mjs        18 项无头浏览器端到端检查
```
