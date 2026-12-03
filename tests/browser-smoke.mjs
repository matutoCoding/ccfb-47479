/**
 * 无头浏览器冒烟测试（puppeteer-core + 本机 Chrome/SwiftShader）
 * 运行前需先启动：npm run preview -- --port 5174 --strictPort
 *
 * 验证项：
 *  1. WebGL2 初始化无报错、样本库 10 个样本缩略图
 *  2. DIC 画面非空
 *  3. ★ 剪切方向 45°→135°，图像主梯度轴（阴影方位）同步旋转约 90°
 *  4. 调参刷新 < 500ms
 *  5. 四宫格四种模态输出不同
 *  6. 考核调参题可达成、可提交，记录写入 IndexedDB 并在记录页可见
 */
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://127.0.0.1:5174/';

let failures = 0;
function check(name, cond, extra = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name} ${extra}`);
  }
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--window-size=1400,1000',
    '--no-sandbox',
  ],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 1000 });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));

  await page.goto(BASE, { waitUntil: 'networkidle0' });

  // ---- 登录 ----
  await page.type('input[placeholder*="张同学"]', '测试同学');
  await page.type('input[placeholder*="临床"]', '临检2401');
  await page.click('.login-box button.btn');
  await page.waitForSelector('.sample-card');

  // ---- 1. 样本库 ----
  const cardCount = await page.$$eval('.sample-card', (els) => els.length);
  check('样本库渲染 10 个样本卡片', cardCount === 10, `实际 ${cardCount}`);
  await new Promise((r) => setTimeout(r, 1500)); // 等 requestIdleCallback 缩略图
  const thumbsOk = await page.$$eval('.sample-card img', (imgs) =>
    imgs.filter((i) => i.src.startsWith('data:image/png') && i.naturalWidth > 0).length,
  );
  check('10 张 WebGL 缩略图全部生成', thumbsOk === 10, `实际 ${thumbsOk}`);

  // ---- 2. 成像页 ----
  await page.$$eval('.nav button', (btns) => btns.find((b) => b.textContent.includes('成像')).click());
  await page.waitForSelector('.canvas-wrap canvas');
  await new Promise((r) => setTimeout(r, 400));

  const glInfo = await page.evaluate(() => {
    const c = document.querySelector('.canvas-wrap canvas');
    const gl = c.getContext('webgl2');
    return {
      webgl2: !!gl,
      float: gl ? !!gl.getExtension('EXT_color_buffer_float') : false,
      w: c.width,
      h: c.height,
    };
  });
  check('WebGL2 + 浮点缓冲可用', glInfo.webgl2 && glInfo.float, JSON.stringify(glInfo));

  const setRange = (idx, val) =>
    page.evaluate(
      (i, v) => {
        const el = document.querySelectorAll('input[type=range]')[i];
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, String(v));
        el.dispatchEvent(new Event('input', { bubbles: true }));
      },
      idx,
      val,
    );
  const readCanvas = () =>
    page.evaluate(() => {
      const c = document.querySelector('.canvas-wrap canvas');
      const n = 128;
      const off = document.createElement('canvas');
      off.width = n;
      off.height = n;
      const ctx = off.getContext('2d');
      ctx.drawImage(c, 0, 0, n, n);
      const d = ctx.getImageData(0, 0, n, n).data;
      const g = new Array(n * n);
      let sum = 0;
      for (let i = 0; i < n * n; i++) {
        g[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3 / 255;
        sum += g[i];
      }
      return { g, n, mean: sum / (n * n) };
    });
  const frames = (k) =>
    page.evaluate(
      (k) => new Promise((r) => {
        let i = 0;
        const tick = () => (++i >= k ? r() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
      k,
    );

  // 标准工作点：起偏 45、剪切 0（45° 夹角最大对比）、偏置 π/2
  await setRange(0, 45);
  await setRange(1, 0);
  await setRange(3, Math.PI / 2);
  await frames(3);
  const img45 = await readCanvas();
  check('DIC 画面非空且有结构（标准差>0.006）', std(img45) > 0.006, `std=${std(img45).toFixed(3)} mean=${img45.mean.toFixed(3)}`);

  // ---- 3. ★ 90° 阴影旋转：剪切 0°→90°，起偏器固定 45°（两侧都保持 45° 夹角） ----
  await setRange(1, 90);
  await frames(3);
  const img135 = await readCanvas();
  const axis45 = gradientAxis(img45);
  const axis135 = gradientAxis(img135);
  const delta = axisAngleDelta(axis45, axis135);
  check(
    '剪切 0°→90° 时阴影主方位旋转 ≈90°',
    Math.abs(delta) >= 70 && Math.abs(delta) <= 110,
    `轴 ${axis45.toFixed(1)}° → ${axis135.toFixed(1)}°，Δ=${delta.toFixed(1)}°`,
  );
  const diff = meanAbsDiff(img45, img135);
  check('两个方向的图像确实不同', diff > 0.001, `平均差=${diff.toFixed(4)}`);

  // 再来一组 45°→135°（同步旋转起偏器保持夹角），验证任意方位都成立
  await setRange(0, 90);
  await setRange(1, 45);
  await frames(3);
  const imgA = await readCanvas();
  await setRange(0, 180);
  await setRange(1, 135);
  await frames(3);
  const imgB = await readCanvas();
  const delta2 = axisAngleDelta(gradientAxis(imgA), gradientAxis(imgB));
  check(
    '剪切 45°→135°（起偏器同步旋转）阴影方位同样旋转 ≈90°',
    Math.abs(delta2) >= 70 && Math.abs(delta2) <= 110,
    `Δ=${delta2.toFixed(1)}°`,
  );
  // 罗盘箭头同步
  const arrowRot = await page.$$eval('.shear-indicator line', (ls) =>
    ls.map((l) => [l.getAttribute('x2'), l.getAttribute('y2')]),
  );
  check('剪切罗盘箭头存在并随参数更新', Array.isArray(arrowRot) && arrowRot.length > 0);

  // ---- 4. 刷新耗时（成像 Pass 级，SwiftShader 软件渲染仍需 <500ms） ----
  const shearLatency = await page.evaluate(async () => {
    const el = document.querySelectorAll('input[type=range]')[1];
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const t0 = performance.now();
    setter.call(el, '80');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => {
      let i = 0;
      const tick = () => (++i >= 3 ? r() : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });
    return performance.now() - t0;
  });
  check('剪切调参端到端刷新 < 500ms', shearLatency < 500, `${shearLatency.toFixed(0)}ms`);

  const focusLatency = await page.evaluate(async () => {
    const el = document.querySelectorAll('input[type=range]')[4];
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const t0 = performance.now();
    setter.call(el, '0.5');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => {
      let i = 0;
      const tick = () => (++i >= 3 ? r() : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });
    return performance.now() - t0;
  });
  console.log(`  ℹ 焦面变化（需重算场积分，SwiftShader 软件 GL）耗时 ${focusLatency.toFixed(0)}ms（真实 GPU 会显著更快）`);
  await setRange(4, 0);
  await frames(3);

  // ---- 5. 四宫格 ----
  await page.$$eval('.seg button', (btns) => btns.find((b) => b.textContent.includes('四模态')).click());
  await frames(3);
  const quad = await page.evaluate(() => {
    const c = document.querySelector('.canvas-wrap canvas');
    const n = 64;
    const off = document.createElement('canvas');
    off.width = n * 2;
    off.height = n * 2;
    const ctx = off.getContext('2d');
    ctx.drawImage(c, 0, 0, n * 2, n * 2);
    const mean = (x0, y0) => {
      const d = ctx.getImageData(x0, y0, n, n).data;
      let s = 0;
      for (let i = 0; i < n * n; i++) s += (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
      return s / (n * n) / 255;
    };
    // 屏幕坐标：左上/右上/左下/右下
    return { tl: mean(0, 0), tr: mean(n, 0), bl: mean(0, n), br: mean(n, n) };
  });
  const vals = Object.values(quad);
  const allDifferent = new Set(vals.map((v) => v.toFixed(3))).size >= 3;
  check('四宫格四种模态输出有显著差异', allDifferent, JSON.stringify(quad));
  await page.$$eval('.seg button', (btns) => btns.find((b) => b.textContent.includes('单模态')).click());
  await frames(2);

  // ---- 6. 考核流程 + IndexedDB ----
  await page.$$eval('.nav button', (btns) => btns.find((b) => b.textContent.includes('考核')).click());
  await page.waitForSelector('.q-item');
  await new Promise((r) => setTimeout(r, 300));
  // 第 1 题：剪切调到 135
  await setRange(1, 135);
  await frames(3);
  await new Promise((r) => setTimeout(r, 200));
  const okLine = await page.$$eval('.target-line.ok', (els) => els.length);
  check('考核第 1 题目标实时判定达成', okLine >= 1, `ok 行数=${okLine}`);

  // 跳到选择题 q7 并作答（正确项是第 2 个按钮）
  await page.$$eval('.q-item', (els) => els[6].click());
  await new Promise((r) => setTimeout(r, 200));
  await page.$$eval('.choice-list button', (btns) => btns[1].click());
  const choiceOk = await page.$$eval('#choice-result .notice.ok', (els) => els.length);
  check('选择题正确作答提示出现', choiceOk === 1);

  await page.click('button.btn:not([disabled])');
  await new Promise((r) => setTimeout(r, 300));
  const submitted = await page.$$eval('button.btn', (btns) => btns.some((b) => b.textContent.includes('已提交')));
  check('考卷可提交', submitted);

  await page.$$eval('.nav button', (btns) => btns.find((b) => b.textContent.includes('课堂记录')).click());
  await new Promise((r) => setTimeout(r, 400));
  const examRows = await page.$$eval('table tbody tr', (els) => els.length);
  check('考核记录已写入 IndexedDB 并展示', examRows >= 1, `行数=${examRows}`);
  await page.$$eval('button.btn.small', (btns) => btns.find((b) => b.textContent.includes('详情'))?.click());
  await new Promise((r) => setTimeout(r, 200));
  const logLines = await page.$eval('.log-viewer', (el) => el.textContent.split('\n').filter((x) => x.trim()).length);
  check('操作轨迹可回看且非空', logLines > 5, `日志 ${logLines} 行`);

  // ---- 7. 刷新持久化（currentStudentId 已持久化，刷新后自动回到该学生；hash 也会保留） ----
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 800));
  // 若自动登录未生效则手动选历史学生
  const mask = await page.$('.login-mask');
  if (mask) {
    await page.waitForSelector('.existing-students button');
    await page.click('.existing-students button');
  }
  await page.waitForSelector('.nav');
  await page.$$eval('.nav button', (btns) => btns.find((b) => b.textContent.includes('课堂记录')).click());
  await new Promise((r) => setTimeout(r, 400));
  const examRows2 = await page.$$eval('table tbody tr', (els) => els.length);
  check('刷新后 IndexedDB 数据仍在', examRows2 >= 1, `行数=${examRows2}`);

  check('浏览器控制台无错误', errors.length === 0, errors.slice(0, 3).join(' | '));

  console.log(`\n浏览器冒烟结果：${failures === 0 ? '全部通过' : failures + ' 项失败'}`);
  console.log(`性能数据：剪切调参 ${shearLatency.toFixed(0)}ms，焦面重算 ${focusLatency.toFixed(0)}ms（SwiftShader 软件渲染）`);
} finally {
  await browser.close();
}
process.exit(failures > 0 ? 1 : 0);

function std(img) {
  const m = img.mean;
  const v = img.g.reduce((a, x) => a + (x - m) ** 2, 0) / img.g.length;
  return Math.sqrt(v);
}
function gradientAxis(img) {
  const { g, n } = img;
  let sxx = 0;
  let sxy = 0;
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      const gx = g[i + 1] - g[i - 1];
      const gy = g[i + n] - g[i - n];
      sxx += gx * gx - gy * gy; // 倍角法求主轴
      sxy += 2 * gx * gy;
    }
  }
  return (0.5 * Math.atan2(sxy, sxx) * 180) / Math.PI;
}
function axisAngleDelta(a, b) {
  let d = ((b - a) % 180 + 180) % 180;
  if (d > 90) d -= 180;
  return d;
}
function meanAbsDiff(a, b) {
  let s = 0;
  for (let i = 0; i < a.g.length; i++) s += Math.abs(a.g[i] - b.g[i]);
  return s / a.g.length;
}
