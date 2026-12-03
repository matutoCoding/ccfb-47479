import './styles.css';
import { pageFromHash, store, PageId } from './state';
import { db, localId } from './db/indexeddb';
import { StudentProfile } from './types';
import { el, ImagingCanvas, isWebGL2AvailableShim } from './ui/shell';
import { renderSamplesPage } from './pages/samples';
import { renderOpticalPage } from './pages/optical';
import { renderImagingPage } from './pages/imaging';
import { renderExamPage } from './pages/exam';
import { renderRecordsPage } from './pages/records';

const NAV: { id: PageId; label: string }[] = [
  { id: 'samples', label: '样本库' },
  { id: 'optical', label: '光路' },
  { id: 'imaging', label: '成像' },
  { id: 'exam', label: '考核' },
  { id: 'records', label: '课堂记录' },
];

function boot(): void {
  const app = document.getElementById('app')!;
  if (!isWebGL2AvailableShim()) {
    app.append(
      el('div', { className: 'page' }, [
        el('div', { className: 'notice warn' }, [
          '当前浏览器或显卡不支持 WebGL2 浮点渲染。请使用最新版 Chrome / Edge / Firefox，并确认硬件加速已开启。',
        ]),
      ]),
    );
    return;
  }

  const header = el('header', { className: 'app-header' });
  const mount = el('main', { className: 'page', id: 'page-mount' });
  app.append(header, mount);

  // 共享一个 WebGL 画布（离屏挂载，各页面把它的 DOM 节点搬到自己的容器里）
  const sharedCanvas = new ImagingCanvas();

  async function renderChrome() {
    const st = store.get();
    header.replaceChildren(
      el('div', { className: 'logo' }, ['DIC 显微成像仿真', el('small', {}, ['微分干涉 · WebGL2 实时计算'])]),
      el(
        'nav',
        { className: 'nav' },
        NAV.map((n) => {
          const b = el('button', { type: 'button' }, [n.label]);
          if (n.id === st.page) b.classList.add('active');
          b.addEventListener('click', () => store.setPage(n.id));
          return b;
        }),
      ),
      el('div', { className: 'header-spacer' }),
      st.student
        ? el('div', { className: 'student-chip' }, [
            `👤 ${st.student.name}（${st.student.className}）`,
            (() => {
              const b = el('button', { type: 'button' }, ['切换']);
              b.addEventListener('click', () => {
                db.setSetting('currentStudentId', '');
                store.setStudent(null);
                renderChrome();
                showLogin();
              });
              return b;
            })(),
          ])
        : el('button', { className: 'btn small', type: 'button' }, ['学生登录']),
    );
    const loginBtn = header.querySelector('.header-spacer + button');
    loginBtn?.addEventListener('click', showLogin);
  }

  function route() {
    const st = store.get();
    if (!st.student) {
      showLogin();
      return;
    }
    switch (st.page) {
      case 'samples':
        renderSamplesPage(mount, sharedCanvas);
        break;
      case 'optical':
        renderOpticalPage(mount);
        break;
      case 'imaging':
        renderImagingPage(mount, sharedCanvas);
        break;
      case 'exam':
        renderExamPage(mount, sharedCanvas);
        break;
      case 'records':
        void renderRecordsPage(mount, () => route());
        break;
    }
  }

  function showLogin() {
    if (document.querySelector('.login-mask')) return;
    const mask = el('div', { className: 'login-mask' });
    const nameInput = el('input', { type: 'text', placeholder: '如：张同学' }) as HTMLInputElement;
    const classInput = el('input', { type: 'text', placeholder: '如：临床 2401 班' }) as HTMLInputElement;
    const idInput = el('input', { type: 'text', placeholder: '学号（可选，留空自动生成）' }) as HTMLInputElement;
    const existingSlot = el('div', { className: 'existing-students' });

    db.listStudents().then((list) => {
      existingSlot.replaceChildren(
        ...list.map((p) => {
          const b = el('button', { type: 'button' }, [`${p.name} · ${p.className} · ${p.id}`]);
          b.addEventListener('click', () => login(p));
          return b;
        }),
      );
    });

    function login(profile?: StudentProfile) {
      const name = profile?.name ?? nameInput.value.trim();
      const cls = profile?.className ?? classInput.value.trim();
      if (!name || !cls) {
        alert('请填写姓名和班级');
        return;
      }
      const student: StudentProfile =
        profile ??
        ({
          id: idInput.value.trim() || localId('stu'),
          name,
          className: cls,
          createdAt: Date.now(),
        });
      void db.saveStudent(student);
      db.setSetting('currentStudentId', student.id);
      store.setStudent(student);
      mask.remove();
      renderChrome();
      route();
    }

    const ok = el('button', { className: 'btn', type: 'button' }, ['进入系统']);
    ok.addEventListener('click', () => login());

    const box = el('div', { className: 'login-box' }, [
      el('h2', {}, ['学生登录']),
      el('div', { className: 'field' }, [el('label', {}, ['姓名']), nameInput]),
      el('div', { className: 'field' }, [el('label', {}, ['班级']), classInput]),
      el('div', { className: 'field' }, [el('label', {}, ['学号']), idInput]),
      existingSlot.childNodes.length ? el('div', { className: 'field' }, [el('label', {}, ['或选择历史学生']), existingSlot]) : existingSlot,
      ok,
    ]);
    mask.append(box);
    mask.addEventListener('click', (e) => {
      if (e.target === mask && store.get().student) mask.remove();
    });
    document.body.append(mask);
  }

  // 只在页面或学生身份变化时重路由；参数变化由各页面自己的订阅处理，避免拖动滑块时重建 DOM
  let lastPage: PageId | '' = '';
  let lastStudentId: string | null = null;
  store.subscribe(() => {
    renderChrome();
    const st = store.get();
    const sid = st.student?.id ?? null;
    if (st.page !== lastPage || sid !== lastStudentId) {
      lastPage = st.page;
      lastStudentId = sid;
      route();
    }
  });

  window.addEventListener('hashchange', () => {
    store.setPage(pageFromHash());
  });

  (async () => {
    await store.restoreSettings();
    store.setPage(pageFromHash());
    await renderChrome();
    route();
  })();
}

boot();
