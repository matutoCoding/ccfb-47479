import { DICRenderer } from '../render/DICRenderer';
import { ImagingParams } from '../types';

/** 极简 DOM 构造器 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) node.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return node;
}

export interface SliderOpts {
  min: number;
  max: number;
  step: number;
  value: number;
  format?: (v: number) => string;
  onInput: (v: number) => void;
  hint?: string;
}

export function makeSlider(labelText: string, opts: SliderOpts): {
  root: HTMLElement;
  set: (v: number) => void;
} {
  const val = el('span', { className: 'val' }, [opts.format ? opts.format(opts.value) : String(opts.value)]);
  const input = el('input', { type: 'range', min: String(opts.min), max: String(opts.max), step: String(opts.step) }) as HTMLInputElement;
  input.value = String(opts.value);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    val.textContent = opts.format ? opts.format(v) : String(v);
    opts.onInput(v);
  });
  const root = el('div', { className: 'control' }, [
    el('label', {}, [el('span', {}, [labelText]), val]),
    input,
    ...(opts.hint ? [el('div', { className: 'hint' }, [opts.hint])] : []),
  ]);
  return {
    root,
    set(v: number) {
      input.value = String(v);
      val.textContent = opts.format ? opts.format(v) : String(v);
    },
  };
}

export function makeSegmented<T extends string>(
  options: { value: T; label: string }[],
  current: T,
  onChange: (v: T) => void,
): { root: HTMLElement; set: (v: T) => void } {
  const btns = new Map<T, HTMLButtonElement>();
  const root = el('div', { className: 'seg' });
  for (const o of options) {
    const b = el('button', { type: 'button' }, [o.label]);
    if (o.value === current) b.classList.add('active');
    b.addEventListener('click', () => {
      btns.forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      onChange(o.value);
    });
    btns.set(o.value, b);
    root.append(b);
  }
  return { root, set: (v) => btns.forEach((b, k) => b.classList.toggle('active', k === v)) };
}

/**
 * 成像画布 + 剪切方向罗盘 + 四宫格标签。
 * 罗盘箭头随 shearDirDeg 旋转，直观呈现"剪切方向即阴影方位"。
 */
export class ImagingCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly root: HTMLElement;
  private arrow: SVGLineElement;
  private arrowHead: SVGPolygonElement;
  private labels: HTMLDivElement[] = [];
  readonly renderer: DICRenderer;

  constructor() {
    this.canvas = el('canvas');
    this.renderer = new DICRenderer(this.canvas);

    // 剪切方向罗盘
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    const ring = document.createElementNS(ns, 'circle');
    ring.setAttribute('cx', '50');
    ring.setAttribute('cy', '50');
    ring.setAttribute('r', '40');
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', '#7fd4dc');
    ring.setAttribute('stroke-width', '2');
    const cross1 = document.createElementNS(ns, 'line');
    cross1.setAttribute('x1', '50'); cross1.setAttribute('y1', '6'); cross1.setAttribute('x2', '50'); cross1.setAttribute('y2', '14');
    cross1.setAttribute('stroke', '#7fd4dc'); cross1.setAttribute('stroke-width', '2');
    const cross2 = document.createElementNS(ns, 'line');
    cross2.setAttribute('x1', '50'); cross2.setAttribute('y1', '86'); cross2.setAttribute('x2', '50'); cross2.setAttribute('y2', '94');
    cross2.setAttribute('stroke', '#7fd4dc'); cross2.setAttribute('stroke-width', '2');
    this.arrow = document.createElementNS(ns, 'line');
    this.arrow.setAttribute('x1', '50'); this.arrow.setAttribute('y1', '50');
    this.arrow.setAttribute('x2', '50'); this.arrow.setAttribute('y2', '16');
    this.arrow.setAttribute('stroke', '#ffd666'); this.arrow.setAttribute('stroke-width', '3');
    this.arrow.setAttribute('stroke-linecap', 'round');
    this.arrowHead = document.createElementNS(ns, 'polygon');
    this.arrowHead.setAttribute('points', '50,10 45,20 55,20');
    this.arrowHead.setAttribute('fill', '#ffd666');
    const cap = document.createElementNS(ns, 'text');
    cap.setAttribute('x', '50'); cap.setAttribute('y', '66');
    cap.setAttribute('text-anchor', 'middle'); cap.setAttribute('fill', '#cfeef2');
    cap.setAttribute('font-size', '9');
    cap.textContent = '剪切/阴影';
    svg.append(ring, cross1, cross2, this.arrow, this.arrowHead, cap);
    const indicator = el('div', { className: 'shear-indicator' }, [svg]);

    const labelDefs = [
      { cls: 'tl', text: 'DIC 微分干涉' },
      { cls: 'tr', text: '明场' },
      { cls: 'bl', text: '相差' },
      { cls: 'br', text: '暗场' },
    ];
    this.labels = labelDefs.map((d) => el('div', { className: `quad-label ${d.cls}`, hidden: '' }, [d.text]));

    this.root = el('div', { className: 'canvas-wrap' }, [this.canvas, ...this.labels, indicator]);
  }

  update(p: ImagingParams) {
    const quad = p.layout === 'quad';
    this.labels.forEach((l) => (l.hidden = !quad));
    // 罗盘：箭头方向 = 剪切方向 = 浮雕阴影方位
    const a = p.shearDirDeg;
    const rad = (a * Math.PI) / 180;
    const len = 34;
    const x2 = 50 + Math.sin(rad) * len;
    const y2 = 50 - Math.cos(rad) * len;
    this.arrow.setAttribute('x2', x2.toFixed(1));
    this.arrow.setAttribute('y2', y2.toFixed(1));
    const hx = 50 + Math.sin(rad) * (len + 6);
    const hy = 50 - Math.cos(rad) * (len + 6);
    const px = -Math.cos(rad) * 5;
    const py = -Math.sin(rad) * 5;
    const qx = Math.cos(rad) * 5;
    const qy = Math.sin(rad) * 5;
    this.arrowHead.setAttribute(
      'points',
      `${hx.toFixed(1)},${hy.toFixed(1)} ${(hx + px).toFixed(1)},${(hy + py).toFixed(1)} ${(hx + qx).toFixed(1)},${(hy + qy).toFixed(1)}`,
    );
  }
}
