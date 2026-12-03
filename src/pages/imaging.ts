import { store } from '../state';
import { el, ImagingCanvas } from '../ui/components';
import { ParamPanel } from '../ui/ParamPanel';
import { db, localId, LogCollector } from '../db/indexeddb';

/**
 * 成像页：实时 DIC 成像与四模态对比，带刷新耗时测量（验收 <500ms）。
 */
export function renderImagingPage(mount: HTMLElement, sharedCanvas: ImagingCanvas): void {
  const s = store.get();
  mount.replaceChildren();

  const logger = new LogCollector();
  let sessionStarted = Date.now();
  const perfLine = el('span', { className: 'muted' }, ['刷新耗时：—']);

  const panel = new ParamPanel(
    s.params,
    s.sample,
    {
      onChange: (patch) => {
        const before = performance.now();
        const focusChanging = patch.focus !== undefined && patch.focus !== store.get().params.focus;
        store.patchParams(patch);
        for (const [k, v] of Object.entries(patch)) {
          logger.log(`调参:${k}`, String(v));
        }
        if (focusChanging) sharedCanvas.renderer.invalidateField();
        // rAF 内完成 GL 绘制后测量端到端耗时
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const cost = performance.now() - before;
            perfLine.textContent = `刷新耗时：${cost.toFixed(0)} ms${cost > 500 ? ' ⚠ 超过 500ms' : ' ✓'}`;
          });
        });
      },
      onReset: () => {
        store.resetParams();
        sharedCanvas.renderer.invalidateField();
        logger.event('恢复默认参数');
      },
    },
  );

  const saveSession = el('button', { className: 'btn ghost small', type: 'button' }, ['保存本次练习记录']);
  saveSession.addEventListener('click', async () => {
    const st = store.get();
    if (!st.student) return;
    await db.savePractice({
      id: localId('pra'),
      studentId: st.student.id,
      studentName: st.student.name,
      startedAt: sessionStarted,
      endedAt: Date.now(),
      sampleId: st.sample.id,
      logs: logger.snapshot(),
    });
    saveSession.textContent = '已保存 ✓';
    setTimeout(() => (saveSession.textContent = '保存本次练习记录'), 1500);
  });

  const rightCol = el('div', { className: 'stack' }, [
    el('div', { className: 'card' }, [
      el('h3', {}, [
        '实时成像',
        el('span', { className: 'tag' }, [s.sample.name]),
      ]),
      sharedCanvas.root,
      el('div', { className: 'row-actions', style: 'margin-top:10px;justify-content:space-between' }, [
        perfLine,
        saveSession,
      ]),
    ]),
    el('div', { className: 'notice info' }, [
      '操作提示：拖动「棱镜剪切方向」滑块，观察右下角罗盘箭头与画面浮雕阴影同步转动；切到「四模态对比」可同时比较 DIC、明场、相差、暗场。',
    ]),
  ]);

  mount.append(
    el('h2', { className: 'page-title' }, ['实时成像', el('small', {}, ['相位物体 · 剪切干涉全部在 WebGL2 着色器中计算'])]),
    el('div', { className: 'grid-2' }, [panel.root, rightCol]),
  );

  // 首次渲染
  sharedCanvas.renderer.setSample(s.sample);
  sharedCanvas.renderer.setParams(s.params);
  sharedCanvas.update(s.params);

  const unsub = store.subscribe((st) => {
    if (st.page !== 'imaging') {
      unsub();
      // 离开页面时持久化练习日志（未手动保存也留痕）
      if (st.student && logger.length > 0) {
        db.savePractice({
          id: localId('pra'),
          studentId: st.student.id,
          studentName: st.student.name,
          startedAt: sessionStarted,
          endedAt: Date.now(),
          sampleId: st.sample.id,
          logs: logger.snapshot(),
        });
      }
      return;
    }
    sharedCanvas.renderer.setSample(st.sample);
    sharedCanvas.renderer.setParams(st.params);
    sharedCanvas.update(st.params);
    panel.update(st.params, st.sample);
    store.persistParams();
  });
}
