// ---------------------------------------------------------------------------
// LAZY CHUNK — 农残快检公示核准台 (approval desk).
//
// Reads the stall's rapid-test batch timeline and style fingerprint, then
// checks the laboratory certificate and the closure lock. Approves/rejects with
// a reasoned decision, freezes the issued notice, and lets the operator re-read
// a previously issued notice unchanged (既往公示单不改).
//
// All the policy lives in logic/approval.ts (pure); this chunk is only the UI.
// It deliberately runs several "scenario" probes so the three red-line tests
// can drive them deterministically:
//   * batch upgrade  -> stale-batch reject
//   * read old notice -> immutable
//   * cert invalid / closure lock -> reject, not mutate prior notices
// ---------------------------------------------------------------------------

import '../styles/drawer-shared.css';
import { getState, mutate } from '../state';
import {
  evaluateApproval,
  issueNotice,
  readIssuedNotice,
  auditNotice,
  appendBatch,
  setClosureLock,
  batchTimeline
} from '../logic/approval';
import { currentRecord, draftFingerprint, resolvedDraftTokens } from '../model/fixtures';
import type { MarketState, Notice, Stall } from '../model/types';

function fmtPpm(v: number): string {
  return v.toFixed(4);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function renderTimeline(state: MarketState, stall: Stall): HTMLElement {
  const wrap = el('div', 'ad-timeline');
  const records = batchTimeline(state, stall.id);
  const cur = currentRecord(state, stall.id);

  if (records.length === 0) {
    wrap.appendChild(el('p', 'ad-muted', '无快检批次'));
    return wrap;
  }

  for (const r of records) {
    const isCur = cur && r.batchNo === cur.batchNo;
    const item = el('div', 'ad-batch' + (isCur ? ' is-current' : ''));
    item.setAttribute('data-batch', r.batchNo);
    const line1 = el('div', 'ad-batch-line');
    line1.appendChild(el('span', 'ad-batch-no', r.batchNo));
    if (isCur) line1.appendChild(el('span', 'ad-current-tag', '当前'));
    line1.appendChild(
      el(
        'span',
        'ad-batch-pass ' + (r.inhibited ? 'ok' : 'bad'),
        r.inhibited ? '农残合格' : '未抑制'
      )
    );
    const line2 = el('div', 'ad-batch-sub');
    line2.textContent = `${r.sampledAt} · ${r.substance} · 检出 ${fmtPpm(r.ppm)} / 限值 ${fmtPpm(
      r.threshold
    )} · 实验室证 ${r.labCertNo ?? '—'}${r.labCertValid === false ? '（已失效）' : ''}`;
    item.append(line1, line2);
    wrap.appendChild(item);
  }
  return wrap;
}

function renderApprovalPanel(state: MarketState, host: HTMLElement, initialStallId: string | null): () => void {
  const currentState = () => getState();

  const backdrop = el('div', 'drawer-backdrop');
  const drawer = el('aside', 'drawer ad-drawer');
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-label', '农残快检公示核准台');

  const head = el('div', 'drawer-head');
  head.appendChild(el('h3', undefined, '农残快检公示核准台'));
  const sp = el('div');
  sp.style.flex = '1';
  const closeBtn = el('button', 'btn', '关闭');
  closeBtn.type = 'button';
  head.append(sp, closeBtn);

  const body = el('div', 'drawer-body');
  const foot = el('div', 'drawer-foot');

  // Stall selector.
  const sel = el('select', 'ad-select');
  sel.id = 'ad-stall-select';
  for (const s of state.stalls) {
    const opt = el('option');
    opt.value = s.id;
    opt.textContent = `${s.no} · ${s.name}`;
    sel.appendChild(opt);
  }
  if (initialStallId) sel.value = initialStallId;

  const selRow = el('div', 'ad-row');
  selRow.append(el('label', 'ad-label', '选择摊位'), sel);

  const timelineWrap = el('div', 'ad-section');
  timelineWrap.appendChild(el('p', 'ad-section-title', '快检批次时间线'));
  const timelineBody = el('div');
  timelineWrap.appendChild(timelineBody);

  const styleRow = el('div', 'ad-style');
  styleRow.appendChild(el('p', 'ad-section-title', '样式指纹'));

  const styleBody = el('div', 'ad-style-body');

  const decisionBox = el('div', 'ad-decision');
  decisionBox.id = 'ad-decision';

  // Scenario controls (deterministic, also usable by e2e).
  const scenarioRow = el('div', 'ad-scenarios');
  scenarioRow.appendChild(el('p', 'ad-section-title', '审计情景（不改动既往公示单）'));

  const upgradeBtn = el('button', 'btn', '模拟批次升级');
  upgradeBtn.type = 'button';
  upgradeBtn.id = 'ad-upgrade';

  const lockBtn = el('button', 'btn', '模拟停业锁');
  lockBtn.type = 'button';
  lockBtn.id = 'ad-lock';

  const certBtn = el('button', 'btn', '模拟证照失效');
  certBtn.type = 'button';
  certBtn.id = 'ad-cert-invalid';

  scenarioRow.append(upgradeBtn, lockBtn, certBtn);

  const ledgerWrap = el('div', 'ad-section');
  ledgerWrap.appendChild(el('p', 'ad-section-title', '已签发公示单（封冻）'));
  const ledgerBody = el('div', 'ad-ledger');
  ledgerBody.id = 'ad-ledger';
  ledgerWrap.appendChild(ledgerBody);

  body.append(selRow, timelineWrap, styleRow, decisionBox, scenarioRow, ledgerWrap);

  const issueBtn = el('button', 'btn primary', '核准并签发公示单');
  issueBtn.type = 'button';
  issueBtn.id = 'ad-issue';
  foot.appendChild(issueBtn);

  drawer.append(head, body, foot);
  backdrop.appendChild(drawer);
  host.appendChild(backdrop);

  function selectedStall(): Stall | undefined {
    return currentState().stalls.find((s) => s.id === sel.value);
  }

  // The batch the operator "loaded" when the form opened. Held fixed so that a
  // later upgrade makes the issue attempt stale (as in the real desk).
  let quotedBatch: string | null = null;

  function renderStyle(stall: Stall): void {
    const tokens = resolvedDraftTokens(currentState(), stall.id);
    const fp = draftFingerprint(currentState(), stall.id);
    styleBody.innerHTML = '';
    const p = el('p', 'ad-muted');
    p.textContent = `指纹 ${fp} · 底色 ${tokens.bg} · 文字 ${tokens.fg} · 字重 ${tokens.fontWeight} · 字距 ${tokens.letterSpacing}`;
    styleBody.appendChild(p);
  }

  function render(): void {
    const stall = selectedStall();
    if (!stall) return;
    timelineBody.innerHTML = '';
    timelineBody.appendChild(renderTimeline(currentState(), stall));
    renderStyle(stall);
    renderDecisionPreview(stall);
    renderLedger();
  }

  function renderDecisionPreview(stall: Stall): void {
    // Preview the decision for the *quoted* batch (what the operator loaded).
    if (quotedBatch === null) {
      const cur = currentRecord(currentState(), stall.id);
      quotedBatch = cur?.batchNo ?? null;
    }
    const decision = evaluateApproval(currentState(), {
      stallId: stall.id,
      batchNo: quotedBatch ?? '',
      approvedBy: '市场管理员'
    });
    decisionBox.className = 'ad-decision ' + (decision.ok ? 'ok' : 'bad');
    decisionBox.innerHTML = '';
    decisionBox.appendChild(el('p', 'ad-decision-code', decision.ok ? '准予公示' : '退回'));
    decisionBox.appendChild(
      el('p', 'ad-decision-reason', `[${decision.code}] ${decision.reason}`)
    );
    decisionBox.setAttribute('data-code', decision.code);
    issueBtn.disabled = !decision.ok;
  }

  function renderLedger(): void {
    const s = currentState();
    ledgerBody.innerHTML = '';
    if (s.notices.length === 0) {
      ledgerBody.appendChild(el('p', 'ad-muted', '暂无已签发公示单'));
      return;
    }
    // newest first
    for (const n of [...s.notices].reverse()) {
      const row = el('div', 'ad-notice');
      row.setAttribute('data-notice-seq', String(n.seq));
      const stall = s.stalls.find((x) => x.id === n.stallId);
      const audit = auditNotice(s, n);
      row.appendChild(
        el(
          'div',
          'ad-notice-title',
          `#${n.seq} ${stall?.no ?? n.stallId} · 批次 ${n.batchNo}`
        )
      );
      row.appendChild(
        el(
          'div',
          'ad-notice-sub',
          `样式指纹 ${n.styleFp} · 证书 ${n.certNo} · ${n.issuedAt} · ${n.approvedBy}`
        )
      );
      const flags = el('div', 'ad-notice-flags');
      flags.appendChild(el('span', 'ad-flag ' + (audit.integrityOk ? 'ok' : 'bad'), audit.integrityOk ? '封冻完整' : '封冻校验失败'));
      flags.appendChild(
        el('span', 'ad-flag ' + (audit.stillCurrentBatch ? 'ok' : 'warn'), audit.stillCurrentBatch ? '批次仍当前' : `已被 ${audit.liveBatchNo ?? '新批次'} 取代`)
      );
      flags.appendChild(
        el('span', 'ad-flag ' + (audit.styleStillMatches ? 'ok' : 'warn'), audit.styleStillMatches ? '样式未变' : '样式已改')
      );
      row.appendChild(flags);
      ledgerBody.appendChild(row);
    }
  }

  sel.addEventListener('change', () => {
    quotedBatch = null;
    render();
  });

  issueBtn.addEventListener('click', () => {
    const stall = selectedStall();
    if (!stall || quotedBatch === null) return;
    try {
      const notice = issueNotice(currentState(), {
        stallId: stall.id,
        batchNo: quotedBatch,
        approvedBy: '市场管理员'
      });
      mutate(() => void 0); // notify wall/ledger subscribers
      render();
      // Flash the newly issued notice.
      const row = ledgerBody.querySelector<HTMLElement>(`[data-notice-seq="${notice.seq}"]`);
      row?.classList.add('is-new');
    } catch (e) {
      decisionBox.className = 'ad-decision bad';
      decisionBox.innerHTML = '';
      decisionBox.appendChild(el('p', 'ad-decision-reason', String(e)));
    }
  });

  upgradeBtn.addEventListener('click', () => {
    const stall = selectedStall();
    if (!stall) return;
    appendBatch(currentState(), stall.id, { inhibited: true, labCertValid: true });
    // NB: quotedBatch intentionally NOT updated — the form now holds a stale
    // batch, exactly like a desk left open during an upgrade.
    render();
  });

  lockBtn.addEventListener('click', () => {
    const stall = selectedStall();
    if (!stall) return;
    setClosureLock(currentState(), stall.id, true);
    mutate(() => void 0);
    render();
  });

  certBtn.addEventListener('click', () => {
    // Invalidate the *current* batch's lab cert to exercise the reject path.
    mutate((s) => {
      const cur = currentRecord(s, stallIdOf(sel.value));
      if (cur) cur.labCertValid = false;
    });
    render();
  });

  function close(): void {
    backdrop.remove();
    host.innerHTML = '';
    window.dispatchEvent(new CustomEvent('approval-closed'));
  }
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) close();
  });

  render();
  return close;
}

function stallIdOf(id: string): string {
  return id;
}

// Public entry.
export function openApprovalDesk(host: HTMLElement): void {
  host.innerHTML = '';
  const state = getState();
  renderApprovalPanel(state, host, state.stalls[0]?.id ?? null);
}

// Read a frozen notice by seq (used by e2e and by the ledger's future detail
// view). Kept exported for the red-line "read old version" probe.
export function getIssuedNotice(seq: number): Notice | undefined {
  return readIssuedNotice(getState(), seq);
}
