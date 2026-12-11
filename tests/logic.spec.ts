import { test, expect } from '@playwright/test';
import { resolveTokens, DEFAULT_TOKENS, styleFingerprint, TOKEN_KEYS } from '../src/model/tokens';
import { createInitialState, hostileDraftIds, currentRecord } from '../src/model/fixtures';
import {
  evaluateApproval,
  issueNotice,
  readIssuedNotice,
  auditNotice,
  appendBatch,
  setClosureLock
} from '../src/logic/approval';

// Pure-logic tests — these do not need a DOM.

test('resolveTokens strips hostile keys and falls back illegal values', () => {
  const hostile = {
    bg: 'mint',                                  // legal
    position: 'fixed',                           // illegal key
    inset: '0',                                  // illegal key
    zIndex: '2147483647',                        // illegal key
    fg: 'url(https://evil.example/x.png)',       // illegal value -> default
    accent: 'expression(alert(1))',              // illegal value -> default
    '--st-fg': '#ff0000',                        // illegal key
    '*': 'color:red',                            // illegal key
  };
  const res = resolveTokens(hostile);
  expect(res.tokens.bg).toBe('mint');
  expect(res.tokens.fg).toBe(DEFAULT_TOKENS.fg);       // fell back
  expect(res.tokens.accent).toBe(DEFAULT_TOKENS.accent);
  expect(res.rejectedKeys.sort()).toEqual(['*', '--st-fg', 'inset', 'position', 'zIndex'].sort());
  expect(res.rejectedValues.map((v) => v.key).sort()).toEqual(['accent', 'fg']);
  // Only the seven known token keys survive into the resolved object.
  expect(Object.keys(res.tokens).sort()).toEqual([...TOKEN_KEYS].sort());
});

test('styleFingerprint is stable and 8 hex chars', () => {
  const a = styleFingerprint(DEFAULT_TOKENS);
  const b = styleFingerprint({ ...DEFAULT_TOKENS });
  expect(a).toBe(b);
  expect(a).toMatch(/^[0-9a-f]{8}$/);
  const c = styleFingerprint({ ...DEFAULT_TOKENS, bg: 'mint' });
  expect(c).not.toBe(a);
});

test('fixtures contain genuine hostile drafts (test is not vacuous)', () => {
  const state = createInitialState();
  expect(state.stalls).toHaveLength(60);
  const hosts = hostileDraftIds(state);
  expect(hosts.length).toBeGreaterThanOrEqual(4);
  // Multi-batch: every stall has >= 2 records, some have 3.
  const counts = new Set(state.records.map((r) => r.stallId).filter((id) => state.records.filter((r) => r.stallId === id).length >= 2));
  expect(counts.size).toBe(60);
});

test('approval rejects when batch upgrades between load and issue (stale read)', () => {
  const state = createInitialState();
  const stall = state.stalls.find((s) => {
    const cur = currentRecord(state, s.id);
    return cur && cur.inhibited && cur.labVerified && cur.labCertValid !== false && !state.closures[s.id]?.active;
  })!;
  expect(stall).toBeTruthy();
  const oldBatch = currentRecord(state, stall.id)!.batchNo;

  // Issue on the old batch — should be eligible.
  const n1 = issueNotice(state, { stallId: stall.id, batchNo: oldBatch, approvedBy: 'audit' });
  expect(n1.batchNo).toBe(oldBatch);

  // Upgrade the batch, then re-try with the stale batch number.
  appendBatch(state, stall.id, { inhibited: true });
  const decision = evaluateApproval(state, { stallId: stall.id, batchNo: oldBatch, approvedBy: 'audit' });
  expect(decision.ok).toBe(false);
  expect(decision.code).toBe('stale-batch');

  // The old notice is still byte-for-byte identical.
  const reread = readIssuedNotice(state, n1.seq)!;
  expect(reread).toEqual(n1);
  expect(reread.batchNo).toBe(oldBatch);

  // And the audit flags it as superseded without mutating it.
  const audit = auditNotice(state, reread);
  expect(audit.stillCurrentBatch).toBe(false);
  expect(audit.integrityOk).toBe(true);
  expect(audit.liveBatchNo).not.toBe(oldBatch);
});

test('closure lock and invalid lab cert both reject and never mutate notices', () => {
  const state = createInitialState();
  const stall = state.stalls.find((s) => {
    const cur = currentRecord(state, s.id);
    return cur && cur.inhibited && !state.closures[s.id]?.active;
  })!;
  const batch = currentRecord(state, stall.id)!.batchNo;
  const n1 = issueNotice(state, { stallId: stall.id, batchNo: batch, approvedBy: 'audit' });

  // Lab cert invalid on current batch -> lab-invalid.
  currentRecord(state, stall.id)!.labCertValid = false;
  const d1 = evaluateApproval(state, { stallId: stall.id, batchNo: batch, approvedBy: 'audit' });
  expect(d1.code).toBe('lab-invalid');

  // Closure lock -> closure-lock takes precedence.
  setClosureLock(state, stall.id, true);
  const d2 = evaluateApproval(state, { stallId: stall.id, batchNo: batch, approvedBy: 'audit' });
  expect(d2.code).toBe('closure-lock');

  expect(readIssuedNotice(state, n1.seq)).toEqual(n1);
});

test('a neighbour stall remains eligible while another is locked', () => {
  const state = createInitialState();
  const eligible = state.stalls.filter((s) => {
    const cur = currentRecord(state, s.id);
    return cur && cur.inhibited && cur.labVerified && cur.labCertValid !== false && !state.closures[s.id]?.active;
  });
  expect(eligible.length).toBeGreaterThan(1);
  const a = eligible[0]!;
  const b = eligible[1]!;
  setClosureLock(state, a.id, true);
  const da = evaluateApproval(state, { stallId: a.id, batchNo: currentRecord(state, a.id)!.batchNo, approvedBy: 'audit' });
  expect(da.ok).toBe(false);
  const db = evaluateApproval(state, { stallId: b.id, batchNo: currentRecord(state, b.id)!.batchNo, approvedBy: 'audit' });
  expect(db.ok).toBe(true);
});
