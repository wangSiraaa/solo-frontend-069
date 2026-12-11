// ---------------------------------------------------------------------------
// LAZY CHUNK — 招牌样式定制抽屉.
//
// This module is loaded only when the merchant opens the editor. It exposes a
// *declarative* picker: each token is a row of whitelisted swatch buttons.
// Nothing is a free-text CSS field. The live preview re-renders a sample sign
// using the exact same token-resolution + CSSOM path as the wall, inside its
// own isolated box, so the merchant sees precisely what will be committed.
//
// A small "leak rehearsal" panel shows how hostile draft content is neutralised
// (dropped keys / substituted values). This is diagnostics, not a CSS surface.
// ---------------------------------------------------------------------------

import './editor.css';
import {
  TOKEN_META,
  TOKEN_OPTIONS,
  DEFAULT_TOKENS,
  resolveTokens,
  type StyleTokens,
  type TokenKey
} from '../model/tokens';
import { getState, mutate } from '../state';
import { buildStallCard } from '../render/stallCard';
import { currentRecord, isGreenMarked, resolvedDraftTokens, markDetailFor } from '../model/fixtures';
import type { Stall } from '../model/types';

let activeStallId: string | null = null;
let draft: StyleTokens = {};
let onChange: (() => void) | null = null;

function findStall(id: string): Stall | undefined {
  return getState().stalls.find((s) => s.id === id);
}

function renderPreview(stall: Stall): HTMLElement {
  const state = getState();
  const tokens = resolveTokens(draft).tokens;
  const rec = currentRecord(state, stall.id);
  const green = isGreenMarked(state, stall.id);
  // Preview reuses the real card builder, so the official mark is the genuine
  // sealed shadow-root instance — the merchant cannot paint over it even here.
  return buildStallCard({
    stall,
    tokens,
    green,
    markDetail: markDetailFor(state, stall.id),
    batchNo: rec ? rec.batchNo : null
  });
}

function swatchLabel(key: TokenKey, value: string): string {
  switch (key) {
    case 'bg':
      return value;
    case 'fg':
      return value;
    case 'accent':
      return value === 'none' ? '无' : value.replace('rules-', '');
    case 'radius':
      return value;
    case 'fontWeight':
      return value;
    case 'letterSpacing':
      return value;
    case 'fontFamily':
      return value;
    default:
      return value;
  }
}

function buildEditor(stall: Stall, host: HTMLElement, onClose: () => void): () => void {
  activeStallId = stall.id;

  const backdrop = document.createElement('div');
  backdrop.className = 'drawer-backdrop';
  const drawer = document.createElement('aside');
  drawer.className = 'drawer';
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-label', `${stall.name} 招牌样式定制`);

  const head = document.createElement('div');
  head.className = 'drawer-head';
  const h3 = document.createElement('h3');
  h3.textContent = `${stall.no} · ${stall.name} — 招牌样式`;
  const spacer = document.createElement('div');
  spacer.style.flex = '1';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn';
  closeBtn.textContent = '关闭';
  closeBtn.addEventListener('click', onClose);
  head.append(h3, spacer, closeBtn);

  const body = document.createElement('div');
  body.className = 'drawer-body';

  // Preview pane.
  const previewWrap = document.createElement('div');
  previewWrap.className = 'preview-wrap';
  const previewLabel = document.createElement('p');
  previewLabel.className = 'preview-label';
  previewLabel.textContent = '实时预览（官方绿标为封样叠加，不可覆盖）';
  const previewBox = document.createElement('div');
  previewBox.className = 'preview-box';
  previewWrap.append(previewLabel, previewBox);

  // Token rows.
  const rows = document.createElement('div');
  rows.className = 'token-rows';

  for (const meta of TOKEN_META) {
    const row = document.createElement('div');
    row.className = 'token-row';
    row.setAttribute('data-token', meta.key);

    const label = document.createElement('label');
    label.className = 'token-label';
    label.textContent = meta.label;

    const opts = document.createElement('div');
    opts.className = 'token-opts';

    const legal = TOKEN_OPTIONS[meta.key] as readonly string[];
    for (const value of legal) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'token-opt';
      btn.setAttribute('data-value', value);
      const isSel = (draft[meta.key] ?? DEFAULT_TOKENS[meta.key]) === value;
      btn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
      btn.textContent = swatchLabel(meta.key, value);
      if (meta.key === 'bg' || meta.key === 'fg' || meta.key === 'accent') {
        // A tiny swatch hint; the actual colour comes from a fixed palette via
        // a CSS class, never from user input.
        btn.classList.add('opt-color', `sw-${value.replace('rules-', 'r-')}`);
      }
      btn.addEventListener('click', () => {
        draft[meta.key] = value;
        // Reflect selection state.
        opts.querySelectorAll<HTMLElement>('.token-opt').forEach((el) => {
          el.setAttribute('aria-pressed', el.getAttribute('data-value') === value ? 'true' : 'false');
        });
        refresh();
      });
      opts.appendChild(btn);
    }

    row.append(label, opts);
    rows.appendChild(row);
  }

  // Neutralisation diagnostics panel.
  const diag = document.createElement('div');
  diag.className = 'leak-diag';
  const diagTitle = document.createElement('p');
  diagTitle.className = 'leak-diag-title';
  diagTitle.textContent = '草稿净化核对（越界令牌会被拒绝或回退）';
  const diagBody = document.createElement('div');
  diagBody.className = 'leak-diag-body';
  diag.append(diagTitle, diagBody);

  const foot = document.createElement('div');
  foot.className = 'drawer-foot';
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'btn';
  resetBtn.textContent = '重置为默认';
  resetBtn.addEventListener('click', () => {
    draft = { ...DEFAULT_TOKENS };
    syncSelections();
    refresh();
  });
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn';
  cancelBtn.textContent = '取消';
  cancelBtn.addEventListener('click', onClose);
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn primary';
  saveBtn.id = 'editor-save';
  saveBtn.textContent = '保存并公示';
  saveBtn.addEventListener('click', () => {
    // Commit only resolved tokens; hostile keys never reach the store.
    const resolved = resolveTokens(draft).tokens;
    mutate((s) => {
      s.drafts[stall.id] = {
        stallId: stall.id,
        tokens: resolved,
        updatedAt: '2025-07-12T11:00:00+08:00'
      };
    });
    onChange?.();
    onClose();
  });
  foot.append(resetBtn, cancelBtn, saveBtn);

  body.append(previewWrap, rows, diag);
  drawer.append(head, body, foot);
  backdrop.appendChild(drawer);
  host.appendChild(backdrop);

  function syncSelections(): void {
    for (const meta of TOKEN_META) {
      const row = rows.querySelector<HTMLElement>(`[data-token="${meta.key}"]`);
      if (!row) continue;
      const sel = draft[meta.key] ?? DEFAULT_TOKENS[meta.key];
      row.querySelectorAll<HTMLElement>('.token-opt').forEach((el) => {
        el.setAttribute('aria-pressed', el.getAttribute('data-value') === sel ? 'true' : 'false');
      });
    }
  }

  function refresh(): void {
    // Rebuild preview with the real builder (sealed mark intact).
    previewBox.innerHTML = '';
    previewBox.appendChild(renderPreview(stall));

    // Diagnostics: show what resolveTokens dropped from the current draft.
    const res = resolveTokens(draft);
    diagBody.innerHTML = '';
    if (res.rejectedKeys.length === 0 && res.rejectedValues.length === 0) {
      diagBody.textContent = '当前草稿全部为合法视觉令牌。';
      diagBody.classList.remove('warn');
    } else {
      diagBody.classList.add('warn');
      if (res.rejectedKeys.length) {
        const p = document.createElement('p');
        p.textContent = `已拒绝越界键：${res.rejectedKeys.join('、')}`;
        diagBody.appendChild(p);
      }
      if (res.rejectedValues.length) {
        const p = document.createElement('p');
        p.textContent = `已回退非法值：${res.rejectedValues
          .map((v) => `${v.key}=${v.value}`)
          .join('；')}`;
        diagBody.appendChild(p);
      }
    }
  }

  // Close on backdrop click (not drawer clicks).
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) onClose();
  });

  const esc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
  };
  window.addEventListener('keydown', esc, { once: true });

  // Seed the local draft from the stall's current resolved tokens.
  draft = { ...resolvedDraftTokens(getState(), stall.id) };
  syncSelections();
  refresh();

  return () => {
    window.removeEventListener('keydown', esc);
    backdrop.remove();
  };
}

// Public entry called by the shell after dynamic import.
export function openEditor(host: HTMLElement, stallId: string | null): (opts?: { keepSelected?: boolean }) => void {
  // Clear any existing drawer.
  host.innerHTML = '';
  const state = getState();
  const stall = stallId ? findStall(stallId) : state.stalls[0];
  if (!stall) {
    host.textContent = '无可用摊位';
    return () => void 0;
  }

  let cleanup: () => void = () => void 0;
  const onClose = () => {
    cleanup();
    host.innerHTML = '';
    window.dispatchEvent(new CustomEvent('editor-closed'));
  };
  cleanup = buildEditor(stall, host, onClose);
  onChange = () => window.dispatchEvent(new CustomEvent('editor-saved', { detail: { stallId: stall.id } }));

  return (opts?: { keepSelected?: boolean }) => {
    cleanup();
    host.innerHTML = '';
    if (!opts?.keepSelected) {
      window.dispatchEvent(new CustomEvent('editor-closed'));
    }
  };
}

export function getActiveStall(): string | null {
  return activeStallId;
}
