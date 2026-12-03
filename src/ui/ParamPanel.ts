import { ALL_MODES, ImagingMode, ImagingParams, SampleDef } from '../types';
import { degToRad, radToDeg } from '../physics/optics';
import { el, makeSegmented, makeSlider } from './components';

export interface PanelCallbacks {
  onChange: (patch: Partial<ImagingParams>) => void;
  onReset?: () => void;
  /** 考核模式：隐藏模态/布局切换，只保留光路调节 */
  examMode?: boolean;
}

/**
 * 成像参数控制面板。所有调节通过 onChange 回传，由页面统一写入 store。
 */
export class ParamPanel {
  readonly root: HTMLElement;
  private sliders: ReturnType<typeof makeSlider>[] = [];
  private modeSeg?: ReturnType<typeof makeSegmented<ImagingMode>>;
  private layoutSeg?: ReturnType<typeof makeSegmented<ImagingParams['layout']>>;
  private sampleInfo: HTMLElement;

  constructor(private params: ImagingParams, private sample: SampleDef, private cb: PanelCallbacks) {
    this.sampleInfo = el('div', { className: 'opt-readout' });
    this.root = el('div', { className: 'stack' }, [this.buildSampleCard(), this.buildOpticsCard(), ...(cb.examMode ? [] : [this.buildDisplayCard()])]);
    this.syncReadout();
  }

  private buildSampleCard(): HTMLElement {
    return el('div', { className: 'card' }, [el('h3', {}, ['当前样本', el('span', { className: 'tag' }, [this.sample.category])]), this.sampleInfo]);
  }

  private buildOpticsCard(): HTMLElement {
    const p = this.params;
    const maxShear = Math.min(2, this.sample.fovSizeUm * 0.03);

    const pol = makeSlider('起偏器角度 β', {
      min: 0, max: 180, step: 1, value: p.polarizerDeg,
      format: (v) => `${v.toFixed(0)}°`,
      hint: '与剪切轴成 45° 时对比最大；0°/90° 对齐时消光',
      onInput: (v) => this.cb.onChange({ polarizerDeg: v }),
    });
    const dir = makeSlider('棱镜剪切方向 α', {
      min: 0, max: 360, step: 1, value: p.shearDirDeg,
      format: (v) => `${v.toFixed(0)}°`,
      hint: '★ 重点：旋转剪切方向，浮雕阴影方位同步旋转',
      onInput: (v) => this.cb.onChange({ shearDirDeg: v }),
    });
    const amt = makeSlider('剪切量 d', {
      min: 0.05, max: maxShear, step: 0.01, value: Math.min(p.shearAmountUm, maxShear),
      format: (v) => `${v.toFixed(2)} µm`,
      hint: '过小浮雕微弱，过大出现重影',
      onInput: (v) => this.cb.onChange({ shearAmountUm: v }),
    });
    const bias = makeSlider('补偿器偏置 Γ', {
      min: 0, max: Math.PI, step: 0.01, value: p.biasRad,
      format: (v) => `${v.toFixed(2)} rad`,
      hint: '0 暗背景；π/2 ≈ 1.57 灰背景、立体感最强；π 亮背景',
      onInput: (v) => this.cb.onChange({ biasRad: v }),
    });
    const focus = makeSlider('焦面位置 z', {
      min: -1, max: 1, step: 0.01, value: p.focus,
      format: (v) => (v === 0 ? '0（样本中部）' : `${v.toFixed(2)}`),
      hint: '上下移动观察不同光学切片，离焦伴随模糊',
      onInput: (v) => this.cb.onChange({ focus: v }),
    });
    this.sliders = [pol, dir, amt, bias, focus];

    const quickAngles = el('div', { className: 'row-actions', style: 'margin:4px 0 12px' }, [
      this.quickBtn('α=0°', () => this.cb.onChange({ shearDirDeg: 0 })),
      this.quickBtn('α=90°', () => this.cb.onChange({ shearDirDeg: 90 })),
      this.quickBtn('α=135°', () => this.cb.onChange({ shearDirDeg: 135 })),
      this.quickBtn('β=α+45°', () => this.cb.onChange({ polarizerDeg: (this.params.shearDirDeg + 45) % 180 })),
      this.quickBtn('Γ=π/2', () => this.cb.onChange({ biasRad: Math.PI / 2 })),
    ]);

    const reset = el('button', { className: 'btn ghost small', type: 'button' }, ['恢复默认参数']);
    reset.addEventListener('click', () => this.cb.onReset?.());

    return el('div', { className: 'card' }, [
      el('h3', {}, ['光路调节', el('span', { className: 'tag' }, ['实时仿真'])]),
      ...this.sliders.map((s) => s.root),
      quickAngles,
      reset,
    ]);
  }

  private quickBtn(text: string, fn: () => void): HTMLElement {
    const b = el('button', { className: 'btn ghost small', type: 'button' }, [text]);
    b.addEventListener('click', fn);
    return b;
  }

  private buildDisplayCard(): HTMLElement {
    this.modeSeg = makeSegmented<ImagingMode>(
      ALL_MODES.map((m) => ({ value: m, label: m })),
      this.params.mode,
      (v) => this.cb.onChange({ mode: v }),
    );
    this.layoutSeg = makeSegmented<ImagingParams['layout']>(
      [
        { value: 'dic-only', label: '单模态' },
        { value: 'quad', label: '四模态对比' },
      ],
      this.params.layout,
      (v) => this.cb.onChange({ layout: v }),
    );
    return el('div', { className: 'card' }, [
      el('h3', {}, ['显示模式']),
      el('div', { className: 'control' }, [el('label', {}, ['成像模态']), this.modeSeg.root]),
      el('div', { className: 'control' }, [el('label', {}, ['对比布局']), this.layoutSeg.root]),
    ]);
  }

  /** store 变化后回写控件（如考核切题、恢复默认） */
  update(params: ImagingParams, sample: SampleDef) {
    this.params = params;
    this.sample = sample;
    const vals: number[] = [
      params.polarizerDeg,
      params.shearDirDeg,
      Math.min(params.shearAmountUm, Math.min(2, sample.fovSizeUm * 0.03)),
      params.biasRad,
      params.focus,
    ];
    this.sliders.forEach((s, i) => s.set(vals[i]));
    this.modeSeg?.set(params.mode);
    this.layoutSeg?.set(params.layout);
    this.syncReadout();
  }

  private syncReadout() {
    const p = this.params;
    const polFactor = Math.sin(2 * degToRad(p.polarizerDeg - p.shearDirDeg)) ** 2;
    const rel = ((p.polarizerDeg - p.shearDirDeg) % 180 + 180) % 180;
    const cells: [string, string][] = [
      ['视场边长', `${this.sample.fovSizeUm} µm`],
      ['样本厚度', `${this.sample.thicknessUm} µm`],
      ['β − α 夹角', `${rel.toFixed(0)}°`],
      ['偏振效率 sin²2Δ', polFactor.toFixed(3)],
      ['剪切角 α', `${p.shearDirDeg.toFixed(0)}°（阴影同轴）`],
      ['偏置 Γ', `${radToDeg(p.biasRad).toFixed(0)}° 相位`],
    ];
    this.sampleInfo.replaceChildren(
      ...cells.flatMap(([k, v]) => [el('div', { className: 'cell' }, [k, el('b', {}, [v])])]),
    );
  }
}
