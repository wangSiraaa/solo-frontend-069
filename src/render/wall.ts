// ---------------------------------------------------------------------------
// The lightweight public wall. This is everything that runs on first paint.
// The editor and the approval desk are separate dynamic-import chunks, so they
// never contribute to the first-screen bundle.
// ---------------------------------------------------------------------------

import { buildStallCard, patchCardTokens, type SignModel } from './stallCard';
import { currentRecord, isGreenMarked, resolvedDraftTokens, markDetailFor } from '../model/fixtures';
import { subscribe } from '../state';
import type { MarketState, Stall } from '../model/types';

let wallEl: HTMLElement;
let cardById = new Map<string, HTMLElement>();
let currentFilter: Stall['category'] | 'all' = 'all';
let selectedStallId: string | null = null;

const FILTERS: { key: Stall['category'] | 'all'; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'vegetable', label: '蔬菜' },
  { key: 'aquatic', label: '水产' },
  { key: 'meat', label: '肉禽' },
  { key: 'fruit', label: '水果' },
  { key: 'dry', label: '干货' },
  { key: 'tofu', label: '豆制品' },
  { key: 'seasoning', label: '调味' }
];

function modelFor(state: MarketState, stall: Stall): SignModel {
  const rec = currentRecord(state, stall.id);
  return {
    stall,
    tokens: resolvedDraftTokens(state, stall.id),
    green: isGreenMarked(state, stall.id),
    markDetail: markDetailFor(state, stall.id),
    batchNo: rec ? rec.batchNo : null
  };
}

function applyFilter(): void {
  for (const [, card] of cardById) {
    const cat = card.getAttribute('data-category');
    const show = currentFilter === 'all' || cat === currentFilter;
    card.style.display = show ? '' : 'none';
  }
}

export function setFilter(key: Stall['category'] | 'all'): void {
  currentFilter = key;
  document.querySelectorAll<HTMLElement>('.filter-chip').forEach((chip) => {
    chip.setAttribute('aria-pressed', chip.getAttribute('data-filter') === key ? 'true' : 'false');
  });
  applyFilter();
}

export function setSelectedStall(id: string | null): void {
  selectedStallId = id;
  for (const [cid, card] of cardById) {
    card.classList.toggle('is-selected', cid === id);
  }
}

export function getSelectedStall(): string | null {
  return selectedStallId;
}

export function mountWall(host: HTMLElement, state: MarketState): void {
  host.innerHTML = '';

  const tools = document.createElement('div');
  tools.className = 'wall-tools';
  for (const f of FILTERS) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'filter-chip';
    chip.setAttribute('data-filter', f.key);
    chip.setAttribute('aria-pressed', f.key === currentFilter ? 'true' : 'false');
    chip.textContent = f.label;
    chip.addEventListener('click', () => setFilter(f.key));
    tools.appendChild(chip);
  }
  const legend = document.createElement('div');
  legend.className = 'legend';
  legend.innerHTML =
    '<span class="dot ok"></span>当日农残合格' +
    '<span style="width:10px;display:inline-block"></span>' +
    '<span class="dot lock"></span>停业整顿/待检';
  tools.appendChild(legend);

  wallEl = document.createElement('main');
  wallEl.className = 'wall';
  wallEl.setAttribute('aria-label', '摊位公示墙');

  cardById = new Map();
  for (const stall of state.stalls) {
    const card = buildStallCard(modelFor(state, stall));
    card.addEventListener('click', () => {
      setSelectedStall(stall.id);
      // Opening the editor is delegated to the shell (lazy import).
      window.dispatchEvent(new CustomEvent('stall-open-editor', { detail: { stallId: stall.id } }));
    });
    cardById.set(stall.id, card);
    wallEl.appendChild(card);
  }

  host.append(tools, wallEl);
  applyFilter();
}

// Efficient incremental patch used after an edit or a state change.
export function refreshWall(state: MarketState): void {
  if (!wallEl) return;
  for (const stall of state.stalls) {
    const card = cardById.get(stall.id);
    if (!card) continue;
    const model = modelFor(state, stall);
    patchCardTokens(card, model.tokens);

    // Keep the batch label in sync (a batch upgrade changes the text even
    // when the green status stays true).
    const batchEl = card.querySelector<HTMLElement>('.sign-batch');
    if (batchEl) {
      const next = model.batchNo ? `批次 ${model.batchNo}` : '暂无批次';
      if (batchEl.textContent !== next) batchEl.textContent = next;
    }

    // Rebuild the sealed mark only when its validity or batch detail changes
    // (cheap, ~60 nodes) rather than the whole card.
    const prevGreen = card.getAttribute('data-green');
    const prevDetail = card.getAttribute('data-mark-detail');
    const greenChanged = prevGreen !== (model.green ? '1' : '0');
    const detailChanged = prevDetail !== model.markDetail;
    if (greenChanged || detailChanged) {
      card.setAttribute('data-green', model.green ? '1' : '0');
      card.setAttribute('data-mark-detail', model.markDetail);
      const oldMark = card.querySelector('.mark-area');
      if (oldMark) {
        const area = document.createElement('div');
        area.className = 'mark-area';
        area.appendChild(rebuildMark(model));
        oldMark.replaceWith(area);
      }
    }
  }
}

// Small helper kept here so refreshWall doesn't import the mark module twice.
import { createOfficialMark } from './officialMark';
function rebuildMark(model: SignModel): HTMLElement {
  const { host } = createOfficialMark({ valid: model.green, detail: model.markDetail });
  return host;
}

// Wire the store so the wall stays in sync with edits from lazy chunks.
export function connectStore(getState: () => MarketState): void {
  subscribe(() => refreshWall(getState()));
}

// Build all 60 cards into a detached host using the real card builder and
// return the elapsed milliseconds. Exposed for the performance red-line test;
// it exercises the same DOM construction path as the live wall.
export function measureFullRender(state: MarketState): number {
  const host = document.createElement('div');
  const t0 = performance.now();
  for (const stall of state.stalls) {
    host.appendChild(buildStallCard(modelFor(state, stall)));
  }
  const dt = performance.now() - t0;
  // Force layout to include the real cost of laying out 60 cards.
  host.offsetHeight;
  return dt;
}
