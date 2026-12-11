// ---------------------------------------------------------------------------
// App shell (first-screen bundle). Mounts the wall immediately, then lazily
// pulls in the editor and approval desk on demand. Those live in separate
// chunks, so the cold-start payload stays within the 132 KiB first-screen cap.
// ---------------------------------------------------------------------------

import './styles/base.css';
import { getState, subscribe } from './state';
import { mountWall, connectStore, setSelectedStall, measureFullRender } from './render/wall';
import { currentRecord } from './model/fixtures';

type EditorModule = typeof import('./editor/editor');
type ApprovalModule = typeof import('./approval/approvalDesk');

let editorPromise: Promise<EditorModule> | null = null;
let approvalPromise: Promise<ApprovalModule> | null = null;
let editorCleanup: ((opts?: { keepSelected?: boolean }) => void) | null = null;

function lazyEditor(): Promise<EditorModule> {
  if (!editorPromise) editorPromise = import('./editor/editor');
  return editorPromise;
}
function lazyApproval(): Promise<ApprovalModule> {
  if (!approvalPromise) approvalPromise = import('./approval/approvalDesk');
  return approvalPromise;
}

// The editor and approval desk are loaded strictly on demand: the cold entry
// shows only the lightweight wall. No prefetch, so opening the editor is the
// first time its chunk is requested.

function buildShell(): { app: HTMLElement; wallHost: HTMLElement; drawerHost: HTMLElement } {
  const app = document.createElement('div');
  app.className = 'app-shell';

  const top = document.createElement('header');
  top.className = 'topbar';
  const title = document.createElement('h1');
  title.textContent = '农贸快检大厅 · 当日公示屏';
  const subtitle = document.createElement('span');
  subtitle.className = 'subtitle';
  subtitle.textContent = '官方绿标已封样 · 商户仅可调招牌视觉令牌';

  const spacer = document.createElement('div');
  spacer.className = 'spacer';

  const approvalsBtn = document.createElement('button');
  approvalsBtn.type = 'button';
  approvalsBtn.className = 'btn';
  approvalsBtn.id = 'open-approvals';
  approvalsBtn.textContent = '快检公示核准台';

  const editorBtn = document.createElement('button');
  editorBtn.type = 'button';
  editorBtn.className = 'btn primary';
  editorBtn.id = 'open-editor';
  editorBtn.textContent = '定制招牌样式';

  const clock = document.createElement('div');
  clock.className = 'clock';
  clock.id = 'wall-clock';

  top.append(title, subtitle, spacer, clock, approvalsBtn, editorBtn);

  const wallHost = document.createElement('div');
  wallHost.className = 'wall-host';

  const foot = document.createElement('footer');
  foot.className = 'wall-foot';
  foot.innerHTML =
    '<div class="rule"></div>' +
    '本屏仅展示当日农残快检结果。绿色「当日农残合格」标识由市场方封样，' +
    '任何摊位招牌样式均不可覆盖、染色或挪动该标识。商户可自定义的范围限于' +
    '底色、文字色、饰线色、圆角、字重、字距与字体令牌。' +
    '停业整顿摊位不显示合格标识。';

  const drawerHost = document.createElement('div');
  drawerHost.id = 'drawer-host';

  app.append(top, wallHost, foot, drawerHost);
  return { app, wallHost, drawerHost };
}

function fmtClock(): string {
  // Deterministic-ish display clock; purely cosmetic.
  const d = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

function mount(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('missing #app');
  const { app, wallHost, drawerHost } = buildShell();
  root.appendChild(app);

  const state = getState();
  mountWall(wallHost, state);
  connectStore(getState);

  const clockEl = document.getElementById('wall-clock');
  if (clockEl) clockEl.textContent = fmtClock();

  // Editor open: dynamic import, then open the drawer for the selected stall.
  const openEditor = async (stallId?: string) => {
    const mod = await lazyEditor();
    editorCleanup = mod.openEditor(drawerHost, stallId ?? null);
  };

  document.getElementById('open-editor')!.addEventListener('click', () => {
    void openEditor();
  });

  // A click on a stall card opens the editor for that stall (lazy).
  window.addEventListener('stall-open-editor', (ev) => {
    const id = (ev as CustomEvent<{ stallId: string }>).detail?.stallId;
    if (id) void openEditor(id);
  });

  document.getElementById('open-approvals')!.addEventListener('click', async () => {
    const mod = await lazyApproval();
    mod.openApprovalDesk(drawerHost);
  });

  const closeEditor = () => {
    editorCleanup?.();
    editorCleanup = null;
    setSelectedStall(null);
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeEditor();
  });

  // Keep a banner in sync when batches / closure locks change.
  subscribe(() => {
    // no-op hook; wall refresh is wired separately. Reserved for shell chrome.
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, { once: true });
} else {
  mount();
}

// Expose a tiny debug surface for e2e (selection + current record readout).
declare global {
  interface Window {
    __shell__?: {
      openEditor: (stallId?: string) => Promise<void>;
      currentBatch: (stallId: string) => string | null;
      measureFullRender: () => number;
    };
  }
}
window.__shell__ = {
  openEditor: async (stallId?: string) => {
    const mod = await lazyEditor();
    editorCleanup = mod.openEditor(document.getElementById('drawer-host')!, stallId ?? null);
  },
  currentBatch: (stallId: string) => currentRecord(getState(), stallId)?.batchNo ?? null,
  measureFullRender: () => measureFullRender(getState())
};
