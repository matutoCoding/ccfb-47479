import { store, DEFAULT_PARAMS } from '../state';
import { el, ImagingCanvas } from '../ui/components';
import { ParamPanel } from '../ui/ParamPanel';
import { db, localId, LogCollector } from '../db/indexeddb';
import { ExamQuestion, ImagingParams } from '../types';
import { getSample } from '../sample/samples';
import { EXAM_QUESTIONS, scoreChoiceQuestion, scoreTuneQuestion } from '../exam/questions';

interface ExamRuntime {
  startedAt: number;
  currentIdx: number;
  logs: LogCollector;
  perQuestion: ExamRecord['perQuestion'];
  choicePicked: Map<string, number>;
  submitted: boolean;
}

type ExamRecord = import('../types').ExamRecord;

/**
 * 考核页：8 题（6 道调参操作题 + 2 道概念选择题），
 * 操作题实时显示目标达成情况，提交后总分与操作日志写入 IndexedDB。
 */
export function renderExamPage(mount: HTMLElement, sharedCanvas: ImagingCanvas): void {
  mount.replaceChildren();

  const runtime: ExamRuntime = {
    startedAt: Date.now(),
    currentIdx: 0,
    logs: new LogCollector(),
    perQuestion: EXAM_QUESTIONS.map((q) => ({ questionId: q.id, score: 0, maxScore: q.kind === 'tune' ? (q.targets?.length ?? 1) * 10 : 10, detail: '未作答' })),
    choicePicked: new Map(),
    submitted: false,
  };

  const timerEl = el('span', { className: 'timer' }, ['用时 00:00']);
  const timer = window.setInterval(() => {
    if (store.get().page !== 'exam' || runtime.submitted) {
      window.clearInterval(timer);
      return;
    }
    const sec = Math.floor((Date.now() - runtime.startedAt) / 1000);
    timerEl.textContent = `用时 ${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }, 1000);

  const qListEl = el('div', { className: 'q-list' });
  const workEl = el('div', { className: 'stack' });

  const headerCard = el('div', { className: 'card' }, [
    el('h3', {}, ['考核任务', el('span', { className: 'tag' }, ['8 题 · 满分 80'])]),
    el('div', { className: 'row-actions', style: 'justify-content:space-between' }, [
      timerEl,
      buildSubmitButton(),
    ]),
    el('div', { className: 'notice warn', style: 'margin-top:12px;margin-bottom:0' }, [
      '考核期间样本由题目指定、不可自行切换。每题操作都会记录，提交后可在「课堂记录」页查看得分与完整操作轨迹。',
    ]),
  ]);

  mount.append(
    el('h2', { className: 'page-title' }, ['实验考核', el('small', {}, ['把 DIC 调到题目指定的效果'])]),
    el('div', { className: 'grid-2' }, [
      el('div', { className: 'stack' }, [headerCard, el('div', { className: 'card' }, [el('h3', {}, ['题目列表']), qListEl])]),
      workEl,
    ]),
  );

  function buildSubmitButton(): HTMLElement {
    const b = el('button', { className: 'btn', type: 'button' }, ['提交考卷']);
    b.addEventListener('click', async () => {
      if (runtime.submitted) return;
      // 提交前对当前操作题做最后一次评分
      scoreCurrentTune(true);
      runtime.submitted = true;
      runtime.logs.event('提交考卷');
      const total = runtime.perQuestion.reduce((a, x) => a + x.score, 0);
      const max = runtime.perQuestion.reduce((a, x) => a + x.maxScore, 0);
      const st = store.get();
      if (st.student) {
        const rec: ExamRecord = {
          id: localId('exam'),
          studentId: st.student.id,
          studentName: st.student.name,
          startedAt: runtime.startedAt,
          submittedAt: Date.now(),
          durationSec: Math.floor((Date.now() - runtime.startedAt) / 1000),
          score: total,
          maxScore: max,
          perQuestion: runtime.perQuestion,
          logs: runtime.logs.snapshot(),
        };
        await db.saveExamRecord(rec);
      }
      store.lockExamSample(null);
      renderResult(workEl, total, max);
      b.setAttribute('disabled', '');
      b.textContent = '已提交';
    });
    return b;
  }

  function renderQList() {
    qListEl.replaceChildren();
    EXAM_QUESTIONS.forEach((q, i) => {
      const done =
        q.kind === 'choice'
          ? runtime.choicePicked.has(q.id)
          : runtime.perQuestion[i].score > 0;
      const item = el('div', { className: `q-item ${done ? 'done' : ''} ${i === runtime.currentIdx ? 'active' : ''}` }, [
        el('div', { className: 'q-title' }, [q.title]),
        el('div', { className: 'q-status' }, [
          q.kind === 'tune'
            ? `操作题 · 目标 ${q.targets?.length ?? 1} 项 · 当前得分 ${runtime.perQuestion[i].score}/${runtime.perQuestion[i].maxScore}`
            : `选择题 · ${runtime.choicePicked.has(q.id) ? '已作答' : '未作答'}`,
        ]),
      ]);
      item.addEventListener('click', () => {
        scoreCurrentTune(true);
        runtime.currentIdx = i;
        runtime.logs.event('切换题目', q.id);
        openQuestion();
      });
      qListEl.append(item);
    });
  }

  function openQuestion() {
    const q = EXAM_QUESTIONS[runtime.currentIdx];
    const sample = getSample(q.sampleId);
    store.lockExamSample(q.sampleId);
    runtime.logs.event('打开题目', `${q.id}@${q.sampleId}`);

    // 每题从题设初始参数开始（在标准默认值上覆盖），保证评分公平
    const startParams: ImagingParams = { ...DEFAULT_PARAMS, layout: 'dic-only', mode: 'DIC', ...q.initial };
    store.patchParams(startParams);
    sharedCanvas.renderer.setSample(sample);
    sharedCanvas.renderer.setParams(startParams);
    sharedCanvas.update(startParams);

    const panel = new ParamPanel(
      startParams,
      sample,
      {
        examMode: true,
        onChange: (patch) => {
          store.patchParams(patch);
          const merged = { ...store.get().params, ...patch };
          sharedCanvas.renderer.setParams(merged);
          sharedCanvas.update(merged);
          for (const [k, v] of Object.entries(patch)) runtime.logs.log(`调参:${k}`, String(v));
          if (patch.focus !== undefined) sharedCanvas.renderer.invalidateField();
          if (q.kind === 'tune') scoreCurrentTune(false);
        },
        onReset: () => {
          store.patchParams({ ...DEFAULT_PARAMS });
          runtime.logs.event('重置参数', q.id);
        },
      },
    );

    workEl.replaceChildren();
    workEl.append(buildQuestionCard(q, panel));
    renderQList();
  }

  function buildQuestionCard(q: ExamQuestion, panel: ParamPanel): HTMLElement {
    const card = el('div', { className: 'stack' }, [
      el('div', { className: 'card' }, [
        el('h3', {}, [q.title, el('span', { className: 'tag' }, [q.kind === 'tune' ? '操作题' : '选择题'])]),
        el('p', { style: 'line-height:1.65;margin:0 0 8px' }, [q.prompt]),
        el('div', { className: 'notice info', style: 'margin-bottom:0' }, [
          `指定样本：${getSample(q.sampleId).name}（样本已锁定）`,
        ]),
      ]),
      panel.root,
      el('div', { className: 'card' }, [el('h3', {}, ['仿真画面']), sharedCanvas.root]),
      q.kind === 'tune' ? buildTuneStatusCard() : buildChoiceCard(q),
    ]);
    return card;
  }

  function buildTuneStatusCard(): HTMLElement {
    const status = el('div', { className: 'card' }, [
      el('h3', {}, ['目标达成情况', el('span', { className: 'tag' }, ['实时判定'])]),
      el('div', { id: 'target-box', className: 'stack' }, []),
      el('div', { id: 'tune-score', className: 'notice info', style: 'margin:12px 0 0' }, ['调节参数后自动判定…']),
    ]);
    queueMicrotask(() => scoreCurrentTune(false));
    return status;
  }

  function buildChoiceCard(q: ExamQuestion): HTMLElement {
    const list = el('div', { className: 'choice-list' });
    (q.choices ?? []).forEach((c, i) => {
      const b = el('button', { type: 'button' }, [String.fromCharCode(65 + i) + '. ' + c]);
      if (runtime.choicePicked.get(q.id) === i) b.classList.add('picked');
      b.addEventListener('click', () => {
        runtime.choicePicked.set(q.id, i);
        runtime.logs.event('作答选择', `${q.id}:${i}`);
        const r = scoreChoiceQuestion(q, i);
        const idx = runtime.currentIdx;
        runtime.perQuestion[idx] = {
          questionId: q.id,
          score: r.correct ? 10 : 0,
          maxScore: 10,
          detail: r.detail,
        };
        list.querySelectorAll('button').forEach((x) => x.classList.remove('picked'));
        b.classList.add('picked');
        showChoiceResult(q, i);
        renderQList();
      });
      list.append(b);
    });
    const result = el('div', { id: 'choice-result' });
    return el('div', { className: 'card' }, [el('h3', {}, ['作答']), list, result]);
  }

  function showChoiceResult(q: ExamQuestion, picked: number) {
    const box = workEl.querySelector('#choice-result');
    if (!box) return;
    const correct = picked === q.correctIndex;
    box.replaceChildren(
      el('div', { className: `notice ${correct ? 'ok' : 'warn'}` }, [
        correct ? '回答正确 ✓' : `回答错误。${q.explanation}`,
      ]),
    );
  }

  function scoreCurrentTune(persist: boolean) {
    const q = EXAM_QUESTIONS[runtime.currentIdx];
    if (q.kind !== 'tune') return;
    const box = workEl.querySelector('#target-box');
    const scoreBox = workEl.querySelector('#tune-score');
    if (!box || !scoreBox) return;
    const result = scoreTuneQuestion(q, store.get().params);
    box.replaceChildren(
      ...(q.targets ?? []).map((t) => {
        const v = store.get().params[t.key] as number;
        const ok = result.detail.includes(`${t.label} `) && isTargetHit(q, t);
        return el('div', { className: `target-line ${ok ? 'ok' : 'bad'}` }, [
          el('span', {}, [t.label]),
          el('b', {}, [
            `当前 ${fmt(t.key, v)} / 目标 ${fmt(t.key, t.target)}±${fmt(t.key, t.tolerance)} ${ok ? '✓' : '✗'}`,
          ]),
        ]);
      }),
    );
    const max = runtime.perQuestion[runtime.currentIdx].maxScore;
    const score = Math.round(result.ratio * max);
    scoreBox.className = `notice ${result.passed ? 'ok' : 'info'}`;
    scoreBox.textContent = result.passed
      ? `全部目标达成 ✓ 本题 ${score}/${max} 分`
      : `已达成 ${Math.round(result.ratio * 100)}% —— ${q.explanation}`;
    if (persist || result.passed) {
      runtime.perQuestion[runtime.currentIdx] = {
        questionId: q.id,
        score,
        maxScore: max,
        detail: result.detail,
      };
      renderQList();
    }
  }

  function isTargetHit(q: ExamQuestion, t: NonNullable<ExamQuestion['targets']>[number]): boolean {
    return scoreTuneQuestion(q, store.get().params).detail.split('；').some((d) => d.startsWith(t.label) && d.includes('✓'));
  }

  function renderResult(host: HTMLElement, total: number, max: number) {
    const pct = total / max;
    const pill = pct >= 0.85 ? 'good' : pct >= 0.6 ? 'mid' : 'low';
    host.replaceChildren(
      el('div', { className: 'card' }, [
        el('h3', {}, ['考核结果']),
        el('p', {}, [el('span', { className: `pill ${pill}`, style: 'font-size:1rem;padding:6px 16px' }, [`${total} / ${max} 分（${Math.round(pct * 100)}%）`])]),
        el('div', { className: 'table-scroll' }, [
          el('table', {}, [
            el('thead', {}, [el('tr', {}, [el('th', {}, ['题目']), el('th', {}, ['得分']), el('th', {}, ['判定详情'])])]),
            el('tbody', {},
              runtime.perQuestion.map((r, i) =>
                el('tr', {}, [
                  el('td', {}, [EXAM_QUESTIONS[i].title]),
                  el('td', {}, [`${r.score}/${r.maxScore}`]),
                  el('td', { className: 'muted' }, [r.detail]),
                ]),
              ),
            ),
          ]),
        ]),
        el('div', { className: 'notice info', style: 'margin-top:12px' }, [
          '完整操作轨迹已保存，请到「课堂记录」页回看。关闭本页可重新进入考核（将生成新的记录）。',
        ]),
      ]),
    );
  }

  openQuestion();
}

function fmt(key: keyof ImagingParams, v: number): string {
  if (key === 'biasRad') return v.toFixed(2) + 'rad';
  if (key === 'shearAmountUm') return v.toFixed(2) + 'µm';
  if (key === 'focus') return v.toFixed(2);
  return v.toFixed(0) + '°';
}
