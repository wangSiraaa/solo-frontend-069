// ---------------------------------------------------------------------------
// Types shared by the display wall, the (lazy) editor and the approval desk.
// ---------------------------------------------------------------------------

import type { StyleTokens } from './tokens';

export type StallCategory = 'vegetable' | 'aquatic' | 'meat' | 'fruit' | 'dry' | 'tofu' | 'seasoning';

export interface Stall {
  id: string;
  no: string;         // 摊位号, e.g. "A-03"
  name: string;       // 商户名 / 招牌名
  category: StallCategory;
  zone: string;       // 所在区, e.g. "蔬菜区"
}

export interface PestRecord {
  id: string;
  stallId: string;
  batchNo: string;        // 快检批次号, e.g. "SC-2025-0712-A"
  sampledAt: string;      // ISO date
  substance: string;      // 检测项目
  ppm: number;            // 检出值
  threshold: number;      // 限值
  inhibited: boolean;     // 是否抑制(合格) —— true = 合格
  labVerified: boolean;   // 实验室复核合格
  labCertNo?: string;
  labCertValid?: boolean; // 实验室合格证是否有效
}

export interface ClosureLock {
  active: boolean;
  reason: string;
  orderNo: string;
  since: string;
}

export type ApprovalStatus = 'approved' | 'rejected';

export type ApprovalCode =
  | 'eligible'
  | 'no-record'
  | 'not-inhibited'
  | 'lab-invalid'
  | 'lab-cert-missing'
  | 'closure-lock'
  | 'stale-batch';

export interface ApprovalDecision {
  ok: boolean;
  status: ApprovalStatus;
  code: ApprovalCode;
  reason: string;
}

// A frozen, issued public notice. It records the exact batch + style that was
// approved; later batch upgrades or revocations never mutate it.
export interface Notice {
  seq: number;            // monotonic issue sequence for the audit trail
  stallId: string;
  batchNo: string;
  styleTokens: Required<StyleTokens>;
  styleFp: string;
  certNo: string;
  issuedAt: string;
  approvedBy: string;
}

export interface StallDraft {
  stallId: string;
  tokens: StyleTokens;
  updatedAt: string;
}

export interface MarketState {
  stalls: Stall[];
  records: PestRecord[];
  closures: Record<string, ClosureLock>;
  drafts: Record<string, StallDraft>;
  notices: Notice[];
  /** incrementing clock for deterministic timestamps in tests */
  clock: number;
}
