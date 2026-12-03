import { db } from '../db/indexeddb';
import { ExamRecord, PracticeSession } from '../types';
import { getSample } from '../sample/samples';
import { el } from '../ui/components';
import { EXAM_QUESTIONS } from '../exam/questions';

/**
 * 课堂记录页：考核成绩表 + 练习会话表，可展开每题判定与完整操作日志。
 */
export async function renderRecordsPage(mount: HTMLElement, refresh: () => void): Promise<void> {
  mount.replaceChildren();

  const state = await loadData();

  mount.append(
    el('h2', { className: 'page-title' }, ['课堂记录', el('small', {}, ['IndexedDB 本地持久化 · 考核得分与操作轨迹'])]),
    renderStats(state),
    el('div', { className: 'grid-records' }, [
      el('div', { className: 'card' }, [
        el('h3', {}, ['考核成绩', el('span', { className: 'tag' }, [`${state.exams.length} 条`])]),
        renderExamTable(state.exams, refresh),
      ]),
      el('div', { className: 'card' }, [
        el('h3', {}, ['练习操作记录', el('span', { className: 'tag' }, [`${state.practice.length} 条`])]),
        renderPracticeTable(state.practice),
      ]),
    ]),
    el('div', { id: 'detail-slot', className: 'stack', style: 'margin-top:18px' }),
  );
}

async function loadData() {
  const [exams, practice] = await Promise.all([db.listExamRecords(), db.listPractice()]);
  return { exams, practice };
}

function renderStats({ exams, practice }: { exams: ExamRecord[]; practice: PracticeSession[] }): HTMLElement {
  const students = new Map<string, { name: string; exams: number; best: number; practice: number }>();
  for (const e of exams) {
    const row = students.get(e.studentId) ?? { name: e.studentName, exams: 0, best: 0, practice: 0 };
    row.exams += 1;
    row.best = Math.max(row.best, Math.round((e.score / e.maxScore) * 100));
    students.set(e.studentId, row);
  }
  for (const p of practice) {
    const row = students.get(p.studentId) ?? { name: p.studentName, exams: 0, best: 0, practice: 0 };
    row.practice += 1;
    students.set(p.studentId, row);
  }
  const rows = [...students.entries()];
  return el('div', { className: 'card', style: 'margin-bottom:18px' }, [
    el('h3', {}, ['学生概览', el('span', { className: 'tag' }, [`${rows.length} 人`])]),
    rows.length === 0
      ? el('p', { className: 'muted' }, ['暂无数据。学生完成考核或练习后会在此汇总。'])
      : el('div', { className: 'table-scroll' }, [
          el('table', {}, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', {}, ['学号']),
                el('th', {}, ['姓名']),
                el('th', {}, ['考核次数']),
                el('th', {}, ['最佳成绩']),
                el('th', {}, ['练习会话']),
              ]),
            ]),
            el('tbody', {},
              rows.map(([id, r]) =>
                el('tr', {}, [
                  el('td', { className: 'muted' }, [id]),
                  el('td', {}, [r.name]),
                  el('td', {}, [String(r.exams)]),
                  el('td', {}, [r.best ? `${r.best}%` : '—']),
                  el('td', {}, [String(r.practice)]),
                ]),
              ),
            ),
          ]),
        ]),
  ]);
}

function renderExamTable(exams: ExamRecord[], refresh: () => void): HTMLElement {
  if (exams.length === 0) return el('p', { className: 'muted' }, ['暂无考核记录']);
  const slot = el('div');
  const table = el('div', { className: 'table-scroll' }, [
    el('table', {}, [
      el('thead', {}, [el('tr', {}, [el('th', {}, ['学生']), el('th', {}, ['提交时间']), el('th', {}, ['用时']), el('th', {}, ['成绩']), el('th', {}, ['操作'])])]),
      el('tbody', {}, exams.map((rec) => {
        const pct = rec.score / rec.maxScore;
        const cls = pct >= 0.85 ? 'good' : pct >= 0.6 ? 'mid' : 'low';
        return el('tr', {}, [
          el('td', {}, [rec.studentName]),
          el('td', { className: 'muted' }, [new Date(rec.submittedAt).toLocaleString('zh-CN')]),
          el('td', {}, [formatDuration(rec.durationSec)]),
          el('td', {}, [el('span', { className: `pill ${cls}` }, [`${rec.score}/${rec.maxScore}`])]),
          el('td', {}, [rowActionButtons(rec.id, () => showExamDetail(rec, slot), refresh)]),
        ]);
      })),
    ]),
  ]);
  return el('div', {}, [table, slot]);
}

function renderPracticeTable(practice: PracticeSession[]): HTMLElement {
  if (practice.length === 0) return el('p', { className: 'muted' }, ['暂无练习记录']);
  const slot = el('div');
  return el('div', {}, [
    el('div', { className: 'table-scroll' }, [
      el('table', {}, [
        el('thead', {}, [el('tr', {}, [el('th', {}, ['学生']), el('th', {}, ['开始时间']), el('th', {}, ['样本']), el('th', {}, ['操作数']), el('th', {}, ['操作'])])]),
        el('tbody', {}, practice.map((p) =>
          el('tr', {}, [
            el('td', {}, [p.studentName]),
            el('td', { className: 'muted' }, [new Date(p.startedAt).toLocaleString('zh-CN')]),
            el('td', {}, [safeSampleName(p.sampleId)]),
            el('td', {}, [String(p.logs.length)]),
            el('td', {}, [rowActionButtons(p.id, () => showPracticeDetail(p, slot), undefined)]),
          ]),
        )),
      ]),
    ]),
    slot,
  ]);
}

function rowActionButtons(id: string, onView: () => void, onDelete?: () => void): HTMLElement {
  const view = el('button', { className: 'btn ghost small', type: 'button' }, ['详情']);
  view.addEventListener('click', onView);
  const children: HTMLElement[] = [view];
  if (onDelete) {
    const del = el('button', { className: 'btn danger small', type: 'button' }, ['删除']);
    del.addEventListener('click', async () => {
      if (!confirm(`确认删除记录 ${id}？此操作不可恢复。`)) return;
      await db.deleteExamRecord(id);
      onDelete();
    });
    children.push(del);
  }
  return el('div', { className: 'row-actions' }, children);
}

function showExamDetail(rec: ExamRecord, slot: HTMLElement) {
  slot.replaceChildren(
    el('div', { className: 'card', style: 'margin-top:12px' }, [
      el('h3', {}, ['考核详情 · ', el('span', { className: 'muted' }, [rec.id])]),
      el('div', { className: 'table-scroll' }, [
        el('table', {}, [
          el('thead', {}, [el('tr', {}, [el('th', {}, ['题目']), el('th', {}, ['得分']), el('th', {}, ['判定详情'])])]),
          el('tbody', {}, rec.perQuestion.map((r, i) =>
            el('tr', {}, [
              el('td', {}, [EXAM_QUESTIONS[i]?.title ?? r.questionId]),
              el('td', {}, [`${r.score}/${r.maxScore}`]),
              el('td', { className: 'muted' }, [r.detail]),
            ]),
          )),
        ]),
      ]),
      el('h3', { style: 'margin-top:16px' }, ['完整操作轨迹']),
      el('div', { className: 'log-viewer' }, [formatLogs(rec.logs)]),
    ]),
  );
}

function showPracticeDetail(p: PracticeSession, slot: HTMLElement) {
  slot.replaceChildren(
    el('div', { className: 'card', style: 'margin-top:12px' }, [
      el('h3', {}, ['练习会话 · ', el('span', { className: 'muted' }, [safeSampleName(p.sampleId)])]),
      el('p', { className: 'muted' }, [
        `${new Date(p.startedAt).toLocaleString('zh-CN')} → ${new Date(p.endedAt).toLocaleString('zh-CN')} · 时长 ${formatDuration(
          Math.floor((p.endedAt - p.startedAt) / 1000),
        )}`,
      ]),
      el('div', { className: 'log-viewer' }, [formatLogs(p.logs)]),
    ]),
  );
}

function formatLogs(logs: { t: number; action: string; detail?: string }[]): string {
  if (logs.length === 0) return '（无操作记录）';
  return logs
    .map((l) => `${new Date(l.t).toLocaleTimeString('zh-CN', { hour12: false })}  ${l.action}${l.detail ? '  ' + l.detail : ''}`)
    .join('\n');
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return m > 0 ? `${m}分${r}秒` : `${r}秒`;
}

function safeSampleName(id: string): string {
  try {
    return getSample(id).name;
  } catch {
    return id;
  }
}
