import { ActionLog, ExamRecord, PracticeSession, StudentProfile } from '../types';

const DB_NAME = 'dic-sim-db';
const DB_VERSION = 1;
const STORES = {
  students: 'students',
  examRecords: 'examRecords',
  practice: 'practice',
  settings: 'settings',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.students)) {
        db.createObjectStore(STORES.students, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.examRecords)) {
        const s = db.createObjectStore(STORES.examRecords, { keyPath: 'id' });
        s.createIndex('studentId', 'studentId', { unique: false });
        s.createIndex('submittedAt', 'submittedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.practice)) {
        const s = db.createObjectStore(STORES.practice, { keyPath: 'id' });
        s.createIndex('studentId', 'studentId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.settings)) {
        db.createObjectStore(STORES.settings, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const db = {
  // ---- 学生 ----
  async saveStudent(p: StudentProfile): Promise<void> {
    await tx(STORES.students, 'readwrite', (s) => s.put(p));
  },

  async listStudents(): Promise<StudentProfile[]> {
    return tx(STORES.students, 'readonly', (s) => s.getAll() as IDBRequest<StudentProfile[]>);
  },

  async getStudent(id: string): Promise<StudentProfile | undefined> {
    return tx(STORES.students, 'readonly', (s) => s.get(id) as IDBRequest<StudentProfile | undefined>);
  },

  // ---- 考核记录 ----
  async saveExamRecord(r: ExamRecord): Promise<void> {
    await tx(STORES.examRecords, 'readwrite', (s) => s.put(r));
  },

  async listExamRecords(studentId?: string): Promise<ExamRecord[]> {
    const all = await tx(
      STORES.examRecords,
      'readonly',
      (s) => s.getAll() as IDBRequest<ExamRecord[]>,
    );
    const rows = all.sort((a, b) => b.submittedAt - a.submittedAt);
    return studentId ? rows.filter((r) => r.studentId === studentId) : rows;
  },

  async deleteExamRecord(id: string): Promise<void> {
    await tx(STORES.examRecords, 'readwrite', (s) => s.delete(id));
  },

  // ---- 练习会话 ----
  async savePractice(p: PracticeSession): Promise<void> {
    await tx(STORES.practice, 'readwrite', (s) => s.put(p));
  },

  async listPractice(studentId?: string): Promise<PracticeSession[]> {
    const all = await tx(
      STORES.practice,
      'readonly',
      (s) => s.getAll() as IDBRequest<PracticeSession[]>,
    );
    const rows = all.sort((a, b) => b.startedAt - a.startedAt);
    return studentId ? rows.filter((r) => r.studentId === studentId) : rows;
  },

  // ---- 通用设置 ----
  async setSetting(key: string, value: unknown): Promise<void> {
    await tx(STORES.settings, 'readwrite', (s) => s.put({ key, value }));
  },

  async getSetting<T>(key: string): Promise<T | undefined> {
    const row = await tx(
      STORES.settings,
      'readonly',
      (s) => s.get(key) as IDBRequest<{ key: string; value: T } | undefined>,
    );
    return row?.value;
  },
};

/** 生成带时间戳的本地 ID（不依赖 crypto.randomUUID 的旧环境兜底） */
export function localId(prefix: string): string {
  const rand = Math.floor(Math.random() * 1e6).toString(36);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/** 节流日志收集器：参数拖动时最多每 400ms 落一条，避免日志爆炸 */
export class LogCollector {
  private logs: ActionLog[] = [];
  private lastAt = new Map<string, number>();
  private throttleMs = 400;

  constructor(private examId?: string) {}

  log(action: string, detail?: string, force = false): void {
    const now = Date.now();
    const prev = this.lastAt.get(action) ?? 0;
    if (!force && now - prev < this.throttleMs) return;
    this.lastAt.set(action, now);
    this.logs.push({ t: now, examId: this.examId, action, detail });
  }

  /** 关键事件（切题、提交）强制记录 */
  event(action: string, detail?: string): void {
    this.log(action, detail, true);
  }

  snapshot(): ActionLog[] {
    return [...this.logs];
  }

  get length(): number {
    return this.logs.length;
  }
}
