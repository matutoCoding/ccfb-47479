import { SAMPLE_LIBRARY } from '../sample/samples';
import { SampleDef } from '../types';
import { store } from '../state';
import { el, ImagingCanvas } from '../ui/components';

/**
 * 样本库页：10 个程序化三维折射率样本，缩略图由同一 WebGL 管线离线渲染。
 */
export function renderSamplesPage(mount: HTMLElement, sharedCanvas: ImagingCanvas): void {
  const s = store.get();
  mount.replaceChildren();

  const intro = el('div', { className: 'notice info' }, [
    '每个样本都是程序化构建的三维折射率模型 n(x,y,z)，沿光轴积分得到相位场。点击卡片选择样本，再到「成像」页调节 DIC 光路。',
  ]);

  const grid = el('div', { className: 'sample-grid' });
  const cards = new Map<string, HTMLElement>();

  for (const sample of SAMPLE_LIBRARY) {
    const img = el('img', { className: 'thumb', alt: sample.name }) as HTMLImageElement;
    img.src =
      'data:image/svg+xml,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#10161d"/><text x="80" y="84" fill="#5a7a88" font-size="12" text-anchor="middle">渲染中…</text></svg>`,
      );
    const card = el('div', { className: 'sample-card' + (sample.id === s.sample.id ? ' selected' : '') }, [
      img,
      el('div', { className: 'meta' }, [
        el('span', { className: 'cat' }, [sample.category]),
        el('div', { className: 'name' }, [sample.name]),
        ...(sample.latinName ? [el('div', { className: 'latin' }, [sample.latinName])] : []),
        el('div', { className: 'desc' }, [sample.description]),
      ]),
    ]);
    card.addEventListener('click', () => {
      store.setSample(sample);
      cards.forEach((c, id) => c.classList.toggle('selected', id === sample.id));
    });
    cards.set(sample.id, card);
    grid.append(card);

    // 延迟到浏览器空闲时生成缩略图，避免一次卡主线程
    queueMicrotask(() => {
      requestIdleCallback(() => {
        try {
          img.src = sharedCanvas.renderer.renderThumbnail(sample, 160);
        } catch (err) {
          img.replaceChildren();
          img.after(el('div', { className: 'desc' }, [`缩略图失败: ${(err as Error).message}`]));
        }
      });
    });
  }

  const detail = renderDetail(s.sample);
  mount.append(
    el('h2', { className: 'page-title' }, ['样本库', el('small', {}, [`共 ${SAMPLE_LIBRARY.length} 个测试样本 · 细胞 / 硅藻 / 纤维`])]),
    intro,
    grid,
    detail,
  );

  const unsub = store.subscribe((st) => {
    if (st.page !== 'samples') {
      unsub();
      return;
    }
    cards.forEach((c, id) => c.classList.toggle('selected', id === st.sample.id));
    detail.replaceChildren(...renderDetail(st.sample).childNodes);
  });
}

function renderDetail(sample: SampleDef): HTMLElement {
  const rows: [string, string][] = [
    ['样本编号', sample.id],
    ['类别', sample.category],
    ['基质折射率 n₀', sample.mediumN.toFixed(3)],
    ['物理视场', `${sample.fovSizeUm} µm`],
    ['样本厚度', `${sample.thicknessUm} µm`],
    ['图元数量', `${sample.primitives.length} 个折射率体`],
    ['Δn 范围', `${Math.min(...sample.primitives.map((p) => Math.abs(p.deltaN))).toFixed(3)} ~ ${Math.max(...sample.primitives.map((p) => Math.abs(p.deltaN))).toFixed(3)}`],
  ];
  return el('div', { className: 'card', style: 'margin-top:18px' }, [
    el('h3', {}, [sample.name, el('span', { className: 'tag' }, ['三维折射率模型参数'])]),
    el(
      'div',
      { className: 'kv' },
      rows.flatMap(([k, v]) => [el('span', { className: 'k' }, [k]), el('span', {}, [v])]),
    ),
    el('p', { className: 'muted', style: 'margin:12px 0 0;line-height:1.6;font-size:0.88rem' }, [sample.description]),
  ]);
}
