// ---------------------------------------------------------------------------
// Approval engine ("农残快检公示核准台").
//
// A public notice may be issued for a stall only when ALL of the following
// hold at the moment of issue:
//   1. a current rapid-test batch exists for the stall;
//   2. that current batch is inhibited (合格) — i.e. pass;
//   3. the batch carries a laboratory verification with a valid certificate;
//   4. the stall is NOT under an active closure lock ("停业整顿锁");
//   5. the request quotes the *current* batch number (guards against stale
//      reads racing a batch upgrade: "同一摊位随快检升级带新批号").
//
// The time/upgrade checks are what stop a caller that opened the desk before a
// batch upgrade from issuing against the old, now-superseded batch.
// ---------------------------------------------------------------------------

import type { ApprovalDecision, MarketState, Notice, PestRecord } from '../model/types';
import { currentRecord, recordsFor, resolvedDraftTokens, makeNotice } from '../model/fixtures';
import { styleFingerprint } from '../model/tokens';

export interface ApprovalRequest {
  stallId: string;
  /** batch number the operator saw when they loaded the form */
  batchNo: string;
  approvedBy: string;
}

export function evaluateApproval(state: MarketState, req: ApprovalRequest): ApprovalDecision {
  const stall = state.stalls.find((s) => s.id === req.stallId);
  if (!stall) {
    return { ok: false, status: 'rejected', code: 'no-record', reason: '摊位不存在' };
  }

  const lock = state.closures[stall.id];
  if (lock?.active) {
    return {
      ok: false,
      status: 'rejected',
      code: 'closure-lock',
      reason: `摊位停业整顿锁定（${lock.orderNo}），不予签发`
    };
  }

  const cur = currentRecord(state, stall.id);
  if (!cur) {
    return { ok: false, status: 'rejected', code: 'no-record', reason: '该摊位无快检批次记录' };
  }

  // Stale-read guard: the operator's quoted batch must equal the current one.
  if (req.batchNo !== cur.batchNo) {
    return {
      ok: false,
      status: 'rejected',
      code: 'stale-batch',
      reason: `批次已升级至 ${cur.batchNo}，所报 ${req.batchNo} 已失效，请重新读取`
    };
  }

  if (!cur.inhibited) {
    return {
      ok: false,
      status: 'rejected',
      code: 'not-inhibited',
      reason: `批次 ${cur.batchNo} 农残未抑制（检出 ${cur.ppm} > 限值 ${cur.threshold}）`
    };
  }

  if (!cur.labVerified || !cur.labCertNo) {
    return {
      ok: false,
      status: 'rejected',
      code: 'lab-cert-missing',
      reason: '批次缺少实验室复核合格证'
    };
  }
  if (cur.labCertValid === false) {
    return {
      ok: false,
      status: 'rejected',
      code: 'lab-invalid',
      reason: `实验室合格证 ${cur.labCertNo} 已失效，不予签发`
    };
  }

  return {
    ok: true,
    status: 'approved',
    code: 'eligible',
    reason: `批次 ${cur.batchNo} 农残合格、实验室证照有效、无整顿锁，准予公示`
  };
}

// Issue a notice by freezing the current batch + resolved style fingerprint.
// Returns the new Notice and appends it to the immutable ledger. The caller
// must have already passed evaluateApproval.
export function issueNotice(state: MarketState, req: ApprovalRequest): Notice {
  const decision = evaluateApproval(state, req);
  if (!decision.ok) throw new Error(`cannot issue: ${decision.reason}`);
  const cur = currentRecord(state, req.stallId);
  if (!cur) throw new Error('cannot issue: no current record');
  const notice = makeNotice(state, req.stallId, cur.batchNo, cur.labCertNo ?? '', req.approvedBy);
  state.notices.push(notice);
  return notice;
}

// "读取旧版" / "既往公示单不改": a previously issued notice is looked up by
// sequence and returned as the exact frozen object. We assert it still
// carries the batch + style fingerprint it was issued with, even if the
// stall's live batch or draft has since changed.
export function readIssuedNotice(state: MarketState, seq: number): Notice | undefined {
  return state.notices.find((n) => n.seq === seq);
}

// Revalidate a frozen notice against the *current* world, without mutating it.
// Used by the audit view to show "issued under batch X, now superseded by Y".
export function auditNotice(state: MarketState, notice: Notice): {
  stillCurrentBatch: boolean;
  styleStillMatches: boolean;
  liveBatchNo: string | null;
  integrityOk: boolean;
} {
  const cur = currentRecord(state, notice.stallId);
  const liveTokens = resolvedDraftTokens(state, notice.stallId);
  return {
    stillCurrentBatch: !!cur && cur.batchNo === notice.batchNo,
    styleStillMatches: styleFingerprint(liveTokens) === notice.styleFp,
    liveBatchNo: cur?.batchNo ?? null,
    integrityOk: notice.styleFp === styleFingerprint(notice.styleTokens)
  };
}

// Helper for the approval desk UI: recent batches for a stall (newest last).
export function batchTimeline(state: MarketState, stallId: string): PestRecord[] {
  return recordsFor(state, stallId);
}

// Batch upgrade simulation: append a newer passing batch for a stall. This is
// how tests exercise the "read old form -> batch upgraded -> stale rejected"
// path without touching the UI.
export function appendBatch(
  state: MarketState,
  stallId: string,
  opts: { batchNo?: string; inhibited?: boolean; labCertValid?: boolean; labVerified?: boolean } = {}
): PestRecord {
  const existing = recordsFor(state, stallId);
  const seqNo = existing.length + 1;
  const stall = state.stalls.find((s) => s.id === stallId);
  const rec: PestRecord = {
    id: `rec-${state.records.length + 1}`,
    stallId,
    batchNo: opts.batchNo ?? `SC-UPG-${stall?.no ?? stallId}-B${seqNo}`,
    sampledAt: '2025-07-13',
    substance: '有机磷类',
    ppm: 0.004,
    threshold: 0.02,
    inhibited: opts.inhibited ?? true,
    labVerified: opts.labVerified ?? true,
    labCertNo: `LAB-UPG-${state.records.length + 1}`,
    labCertValid: opts.labCertValid ?? true
  };
  state.records.push(rec);
  return rec;
}

// Set/clear a closure lock from the UI/tests.
export function setClosureLock(state: MarketState, stallId: string, active: boolean): void {
  if (active) {
    state.closures[stallId] = {
      active: true,
      reason: '停业整顿（市场监管临时锁）',
      orderNo: `CLOSE-2025-9${String(stallId.length)}`,
      since: '2025-07-13'
    };
  } else {
    delete state.closures[stallId];
  }
}
