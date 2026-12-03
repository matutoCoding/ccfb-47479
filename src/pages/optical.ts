import { store } from '../state';
import { el } from '../ui/components';
import { degToRad } from '../physics/optics';

/**
 * 光路页：DIC 透射光路示意（光源→起偏器→聚光镜+棱镜→样本→物镜+棱镜→检偏器→像面），
 * 元件角度与成像参数实时联动。
 */
export function renderOpticalPage(mount: HTMLElement): void {
  mount.replaceChildren();

  const svgWrap = el('div', { className: 'card' });
  const readout = el('div', { className: 'card', style: 'margin-top:18px' });
  mount.append(
    el('h2', { className: 'page-title' }, ['DIC 光路', el('small', {}, ['诺马斯基/沃拉斯顿微分干涉透射光路，元件可旋转联动'])]),
    el('div', { className: 'grid-2', style: 'grid-template-columns: 1fr 360px' }, [svgWrap, readout]),
  );

  function draw() {
    const p = store.get().params;
    const sample = store.get().sample;
    svgWrap.replaceChildren(buildSvg(p));
    const polEff = Math.sin(2 * degToRad(p.polarizerDeg - p.shearDirDeg)) ** 2;
    const contrastState =
      polEff > 0.9 ? '最大对比工作区 ✓' : polEff > 0.4 ? '对比中等' : '接近消光，图像很暗';
    readout.replaceChildren(
      el('h3', {}, ['实时光路参数']),
      ...kvRows([
        ['起偏器 β', `${p.polarizerDeg.toFixed(0)}°`],
        ['棱镜剪切轴 α', `${p.shearDirDeg.toFixed(0)}°`],
        ['β − α', `${(((p.polarizerDeg - p.shearDirDeg) % 180) + 180) % 180 | 0}°`],
        ['剪切量 d', `${p.shearAmountUm.toFixed(2)} µm`],
        ['补偿器偏置 Γ', `${p.biasRad.toFixed(2)} rad`],
        ['偏振效率', polEff.toFixed(3)],
        ['对比状态', contrastState],
        ['当前样本', `${sample.name}（${sample.fovSizeUm} µm 视场）`],
      ]),
      el('div', { className: 'notice info', style: 'margin-top:14px' }, [
        '光路要点：起偏器产生线偏振光，第一块沃拉斯顿棱镜把它分成两束正交偏振、在物面横向剪切 d 的光；穿过相位物体后两束光产生相位差，第二块棱镜合束，检偏器把它们投影到同一方向干涉成像。',
      ]),
    );
  }
  draw();
  const unsub = store.subscribe((st) => {
    if (st.page !== 'optical') {
      unsub();
      return;
    }
    draw();
  });
}

function kvRows(rows: [string, string][]): HTMLElement[] {
  return rows.flatMap(([k, v]) => [
    el('div', { className: 'target-line' }, [el('span', { className: 'muted' }, [k]), el('b', {}, [v])]),
  ]);
}

function polarizerIcon(x: number, y: number, angleDeg: number, label: string, sub: string): SVGGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const g = document.createElementNS(ns, 'g');
  const r = 34;
  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('cx', String(x)); circle.setAttribute('cy', String(y));
  circle.setAttribute('r', String(r)); circle.setAttribute('fill', '#e0f2f3');
  circle.setAttribute('stroke', '#0e7c86'); circle.setAttribute('stroke-width', '2.5');
  g.append(circle);
  const rad = degToRad(angleDeg);
  const dx = Math.sin(rad) * r * 0.8;
  const dy = -Math.cos(rad) * r * 0.8;
  const line = document.createElementNS(ns, 'line');
  line.setAttribute('x1', String(x - dx)); line.setAttribute('y1', String(y - dy));
  line.setAttribute('x2', String(x + dx)); line.setAttribute('y2', String(y + dy));
  line.setAttribute('stroke', '#0a5c63'); line.setAttribute('stroke-width', '3');
  g.append(line);
  const t = document.createElementNS(ns, 'text');
  t.setAttribute('x', String(x)); t.setAttribute('y', String(y + r + 18));
  t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', '13');
  t.setAttribute('fill', '#1d2b3a'); t.textContent = label;
  g.append(t);
  const t2 = document.createElementNS(ns, 'text');
  t2.setAttribute('x', String(x)); t2.setAttribute('y', String(y + r + 34));
  t2.setAttribute('text-anchor', 'middle'); t2.setAttribute('font-size', '11');
  t2.setAttribute('fill', '#5a6b7d'); t2.textContent = sub;
  g.append(t2);
  return g;
}

function lensIcon(x: number, y: number, label: string): SVGGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const g = document.createElementNS(ns, 'g');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute(
    'd',
    `M ${x} ${y - 30} Q ${x + 16} ${y} ${x} ${y + 30} Q ${x - 16} ${y} ${x} ${y - 30} Z`,
  );
  path.setAttribute('fill', 'rgba(47,84,235,0.14)');
  path.setAttribute('stroke', '#2f54eb');
  path.setAttribute('stroke-width', '2');
  g.append(path);
  const t = document.createElementNS(ns, 'text');
  t.setAttribute('x', String(x)); t.setAttribute('y', String(y + 48));
  t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', '12');
  t.setAttribute('fill', '#1d2b3a'); t.textContent = label;
  g.append(t);
  return g;
}

function buildSvg(p: { polarizerDeg: number; shearDirDeg: number; biasRad: number }): HTMLElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 760 420');
  svg.setAttribute('class', 'optical-svg');

  // 光轴（自下而上：光源在底，像面在顶）
  const axis = document.createElementNS(ns, 'line');
  axis.setAttribute('x1', '380'); axis.setAttribute('y1', '390');
  axis.setAttribute('x2', '380'); axis.setAttribute('y2', '30');
  axis.setAttribute('stroke', '#ffd666'); axis.setAttribute('stroke-width', '3');
  axis.setAttribute('stroke-dasharray', '8 6');
  svg.append(axis);

  // 光源
  const lamp = document.createElementNS(ns, 'g');
  const lampBody = document.createElementNS(ns, 'rect');
  lampBody.setAttribute('x', '350'); lampBody.setAttribute('y', '380');
  lampBody.setAttribute('width', '60'); lampBody.setAttribute('height', '22');
  lampBody.setAttribute('rx', '6'); lampBody.setAttribute('fill', '#faad14');
  lamp.append(lampBody);
  const lampText = document.createElementNS(ns, 'text');
  lampText.setAttribute('x', '380'); lampText.setAttribute('y', '416');
  lampText.setAttribute('text-anchor', 'middle'); lampText.setAttribute('font-size', '12');
  lampText.setAttribute('fill', '#1d2b3a'); lampText.textContent = '光源（绿光 λ=0.55µm）';
  lamp.append(lampText);
  svg.append(lamp);

  svg.append(polarizerIcon(380, 320, p.polarizerDeg, '起偏器', `β=${p.polarizerDeg.toFixed(0)}°`));
  svg.append(lensIcon(380, 252, '聚光镜'));
  svg.append(polarizerIcon(380, 190, p.shearDirDeg, '沃拉斯顿棱镜 I', `剪切轴 α=${p.shearDirDeg.toFixed(0)}°`));

  // 样本台
  const stage = document.createElementNS(ns, 'g');
  const slide = document.createElementNS(ns, 'rect');
  slide.setAttribute('x', '300'); slide.setAttribute('y', '138');
  slide.setAttribute('width', '160'); slide.setAttribute('height', '16');
  slide.setAttribute('rx', '4'); slide.setAttribute('fill', '#b7eb8f');
  slide.setAttribute('stroke', '#389e0d'); slide.setAttribute('stroke-width', '1.5');
  stage.append(slide);
  const st = document.createElementNS(ns, 'text');
  st.setAttribute('x', '380'); st.setAttribute('y', '132'); st.setAttribute('text-anchor', 'middle');
  st.setAttribute('font-size', '12'); st.setAttribute('fill', '#1d2b3a');
  st.textContent = '样本（相位物体）';
  stage.append(st);
  svg.append(stage);

  svg.append(lensIcon(380, 96, '物镜'));
  // 检偏器始终与起偏器正交
  svg.append(polarizerIcon(560, 190, p.shearDirDeg + 90, '沃拉斯顿棱镜 II / 检偏器', '合束 · 正交检偏'));

  // 补偿器
  const comp = document.createElementNS(ns, 'g');
  const plate = document.createElementNS(ns, 'rect');
  plate.setAttribute('x', '530'); plate.setAttribute('y', '86');
  plate.setAttribute('width', '60'); plate.setAttribute('height', '14');
  plate.setAttribute('rx', '4'); plate.setAttribute('fill', '#fff1b8');
  plate.setAttribute('stroke', '#d48806'); plate.setAttribute('stroke-width', '1.5');
  comp.append(plate);
  const ct = document.createElementNS(ns, 'text');
  ct.setAttribute('x', '560'); ct.setAttribute('y', '78'); ct.setAttribute('text-anchor', 'middle');
  ct.setAttribute('font-size', '12'); ct.setAttribute('fill', '#1d2b3a');
  ct.textContent = `补偿器 Γ=${p.biasRad.toFixed(2)}rad`;
  comp.append(ct);
  svg.append(comp);

  // 像面
  const imgPlane = document.createElementNS(ns, 'g');
  const ip = document.createElementNS(ns, 'rect');
  ip.setAttribute('x', '330'); ip.setAttribute('y', '12');
  ip.setAttribute('width', '100'); ip.setAttribute('height', '14');
  ip.setAttribute('rx', '3'); ip.setAttribute('fill', '#10161d');
  imgPlane.append(ip);
  const it = document.createElementNS(ns, 'text');
  it.setAttribute('x', '380'); it.setAttribute('y', '8'); it.setAttribute('text-anchor', 'middle');
  it.setAttribute('font-size', '11'); it.setAttribute('fill', '#5a6b7d');
  it.textContent = '像面（DIC 浮雕）';
  imgPlane.append(it);
  svg.append(imgPlane);

  // 两束剪切光示意（从棱镜 I 发散、棱镜 II 汇合）
  for (const off of [-14, 14]) {
    const beam = document.createElementNS(ns, 'line');
    beam.setAttribute('x1', '380'); beam.setAttribute('y1', '190');
    beam.setAttribute('x2', String(380 + off)); beam.setAttribute('y2', '146');
    beam.setAttribute('stroke', 'rgba(255,173,77,0.55)'); beam.setAttribute('stroke-width', '1.5');
    svg.append(beam);
  }

  return svg as unknown as HTMLElement;
}
