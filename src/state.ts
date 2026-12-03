import { ImagingParams, SampleDef, StudentProfile } from './types';
import { SAMPLE_LIBRARY } from './sample/samples';
import { db } from './db/indexeddb';

export type PageId = 'samples' | 'optical' | 'imaging' | 'exam' | 'records';

export const DEFAULT_PARAMS: ImagingParams = {
  // 起偏器与剪切轴保持 45° 夹角 → sin²2(β−α)=1，默认即最大对比工作点
  polarizerDeg: 45,
  shearDirDeg: 0,
  shearAmountUm: 0.45,
  biasRad: Math.PI / 2,
  focus: 0,
  mode: 'DIC',
  layout: 'dic-only',
};

interface AppState {
  page: PageId;
  student: StudentProfile | null;
  sample: SampleDef;
  params: ImagingParams;
  /** 考核模式下锁定的样本（由题目指定） */
  examLockedSampleId: string | null;
}

type Listener = (s: AppState) => void;

class Store {
  private state: AppState = {
    page: 'samples',
    student: null,
    sample: SAMPLE_LIBRARY[0],
    params: { ...DEFAULT_PARAMS },
    examLockedSampleId: null,
  };
  private listeners = new Set<Listener>();

  get(): AppState {
    return this.state;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn(this.state));
  }

  setPage(page: PageId) {
    this.state = { ...this.state, page };
    location.hash = page;
    this.emit();
  }

  setStudent(student: StudentProfile | null) {
    this.state = { ...this.state, student };
    this.emit();
  }

  setSample(sample: SampleDef) {
    if (this.state.examLockedSampleId && sample.id !== this.state.examLockedSampleId) return;
    this.state = { ...this.state, sample };
    db.setSetting('lastSampleId', sample.id);
    this.emit();
  }

  patchParams(patch: Partial<ImagingParams>) {
    this.state = { ...this.state, params: { ...this.state.params, ...patch } };
    this.emit();
  }

  resetParams() {
    this.state = { ...this.state, params: { ...DEFAULT_PARAMS } };
    this.emit();
  }

  lockExamSample(sampleId: string | null) {
    const patch: Partial<AppState> = { examLockedSampleId: sampleId };
    if (sampleId) {
      const s = SAMPLE_LIBRARY.find((x) => x.id === sampleId);
      if (s) patch.sample = s;
    }
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  async restoreSettings() {
    const studentId = await db.getSetting<string>('currentStudentId');
    if (studentId) {
      const s = await db.getStudent(studentId);
      if (s) this.state = { ...this.state, student: s };
    }
    const lastSampleId = await db.getSetting<string>('lastSampleId');
    const s = SAMPLE_LIBRARY.find((x) => x.id === lastSampleId);
    if (s) this.state = { ...this.state, sample: s };
    const savedParams = await db.getSetting<ImagingParams>('imagingParams');
    if (savedParams) this.state = { ...this.state, params: { ...DEFAULT_PARAMS, ...savedParams } };
    this.emit();
  }

  persistParams() {
    db.setSetting('imagingParams', this.state.params);
  }
}

export const store = new Store();

export function pageFromHash(): PageId {
  const h = location.hash.replace('#', '') as PageId;
  return (['samples', 'optical', 'imaging', 'exam', 'records'] as PageId[]).includes(h) ? h : 'samples';
}
