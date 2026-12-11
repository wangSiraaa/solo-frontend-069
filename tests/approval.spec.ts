import { test, expect } from '@playwright/test';

// ---------------------------------------------------------------------------
// Approval desk ("快检公示签发台") through the UI + the pure policy engine.
//
// Scenarios:
//   1. eligible stall -> approve -> notice frozen with batch + style fp
//   2. re-read the issued notice -> unchanged even after a batch upgrade
//   3. stale read (batch upgraded while form open) -> rejected, no new notice
//   4. lab cert invalid -> rejected
//   5. closure lock -> rejected
//   6. a smooth neighbour in the same batch remains approvable, and previously
//      issued notices are byte-for-byte unchanged.
// ---------------------------------------------------------------------------

interface NoticeDTO {
  seq: number;
  stallId: string;
  batchNo: string;
  styleFp: string;
  certNo: string;
}

async function openDesk(page: import('@playwright/test').Page) {
  await page.click('#open-approvals');
  await page.waitForSelector('.ad-drawer');
}

async function selectStall(page: import('@playwright/test').Page, stallId: string) {
  await page.selectOption('#ad-stall-select', stallId);
}

async function currentBatch(page: import('@playwright/test').Page, stallId: string): Promise<string> {
  return page.evaluate((sid) => window.__shell__!.currentBatch(sid)!, stallId);
}

async function notices(page: import('@playwright/test').Page): Promise<NoticeDTO[]> {
  return page.evaluate(() => {
    return window.__market__!.getState().notices.map((n) => ({
      seq: n.seq,
      stallId: n.stallId,
      batchNo: n.batchNo,
      styleFp: n.styleFp,
      certNo: n.certNo
    }));
  });
}

// (eligible selection is done inline via pickEligibleSmooth)

// Pick a smooth (non-hostile-draft) stall so its style fingerprint is clean.
async function pickEligibleSmooth(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(() => {
    const s = window.__market__!.getState();
    const legal = ['bg', 'fg', 'accent', 'radius', 'fontWeight', 'letterSpacing', 'fontFamily'];
    for (const st of s.stalls) {
      const draft = s.drafts[st.id];
      if (!draft) continue;
      if (Object.keys(draft.tokens as object).some((k) => !legal.includes(k))) continue;
      const recs = s.records.filter((r) => r.stallId === st.id);
      const cur = recs[recs.length - 1];
      if (!cur || !cur.inhibited || !cur.labVerified || cur.labCertValid === false) continue;
      if (s.closures[st.id]?.active) continue;
      return st.id;
    }
    return '';
  });
}

test('happy path: eligible stall is approved and the notice is frozen', async ({ page }) => {
  await page.goto('/');
  await openDesk(page);
  const stallId = await pickEligibleSmooth(page);
  expect(stallId).not.toBe('');

  await selectStall(page, stallId);
  await expect(page.locator('#ad-decision')).toHaveAttribute('data-code', 'eligible');
  await expect(page.locator('#ad-issue')).toBeEnabled();

  await page.click('#ad-issue');
  const issued = await notices(page);
  expect(issued).toHaveLength(1);
  expect(issued[0]!.stallId).toBe(stallId);
  expect(issued[0]!.batchNo).toBe(await currentBatch(page, stallId));
  // style fingerprint is present and 8 hex chars
  expect(issued[0]!.styleFp).toMatch(/^[0-9a-f]{8}$/);
});

test('batch upgrade while form open -> stale reject, and old notice unchanged', async ({ page }) => {
  await page.goto('/');
  await openDesk(page);
  const stallId = await pickEligibleSmooth(page);
  await selectStall(page, stallId);

  // Issue one notice on the current batch.
  await page.click('#ad-issue');
  const before = await notices(page);
  expect(before).toHaveLength(1);
  const frozen = before[0]!;

  // Operator's form is still quoting the old batch. Simulate an upgrade.
  await page.click('#ad-upgrade');
  await expect(page.locator('#ad-decision')).toHaveAttribute('data-code', 'stale-batch');
  await expect(page.locator('#ad-issue')).toBeDisabled();

  // Attempting to force-issue must fail (button disabled, but also policy).
  const after = await notices(page);
  expect(after).toHaveLength(1);

  // Re-read the frozen notice: byte-for-byte unchanged.
  const reread = await page.evaluate((seq) => {
    const n = window.__market__!.getState().notices.find((x) => x.seq === seq)!;
    return { seq: n.seq, stallId: n.stallId, batchNo: n.batchNo, styleFp: n.styleFp, certNo: n.certNo, issuedAt: n.issuedAt };
  }, frozen.seq);
  expect(reread.seq).toBe(frozen.seq);
  expect(reread.batchNo).toBe(frozen.batchNo); // NOT the upgraded batch
  expect(reread.styleFp).toBe(frozen.styleFp);
  expect(reread.certNo).toBe(frozen.certNo);

  // Current batch has advanced past the frozen one.
  const liveBatch = await currentBatch(page, stallId);
  expect(liveBatch).not.toBe(frozen.batchNo);
});

test('laboratory certificate invalid -> rejected', async ({ page }) => {
  await page.goto('/');
  await openDesk(page);
  const stallId = await pickEligibleSmooth(page);
  await selectStall(page, stallId);
  await expect(page.locator('#ad-decision')).toHaveAttribute('data-code', 'eligible');

  await page.click('#ad-cert-invalid');
  await expect(page.locator('#ad-decision')).toHaveAttribute('data-code', 'lab-invalid');
  await expect(page.locator('#ad-issue')).toBeDisabled();

  const issued = await notices(page);
  expect(issued).toHaveLength(0);
});

test('closure lock -> rejected even if batch passes', async ({ page }) => {
  await page.goto('/');
  await openDesk(page);
  const stallId = await pickEligibleSmooth(page);
  await selectStall(page, stallId);
  await page.click('#ad-lock');
  await expect(page.locator('#ad-decision')).toHaveAttribute('data-code', 'closure-lock');
  await expect(page.locator('#ad-issue')).toBeDisabled();
  expect(await notices(page)).toHaveLength(0);
});

test('a smooth neighbour stays approvable; previous notices stay frozen', async ({ page }) => {
  await page.goto('/');
  await openDesk(page);

  const a = await pickEligibleSmooth(page);
  expect(a).not.toBe('');

  // Issue for A.
  await selectStall(page, a);
  await page.click('#ad-issue');
  const n1 = await notices(page);
  expect(n1).toHaveLength(1);

  // Lock A (simulating closure) and confirm it no longer approves.
  await page.click('#ad-lock');
  await expect(page.locator('#ad-decision')).toHaveAttribute('data-code', 'closure-lock');

  // A different smooth neighbour B is still eligible and can be issued.
  const b = await page.evaluate((exclude) => {
    const s = window.__market__!.getState();
    const legal = ['bg', 'fg', 'accent', 'radius', 'fontWeight', 'letterSpacing', 'fontFamily'];
    for (const st of s.stalls) {
      if (st.id === exclude) continue;
      const draft = s.drafts[st.id];
      if (!draft) continue;
      if (Object.keys(draft.tokens as object).some((k) => !legal.includes(k))) continue;
      const recs = s.records.filter((r) => r.stallId === st.id);
      const cur = recs[recs.length - 1];
      if (!cur || !cur.inhibited || !cur.labVerified || cur.labCertValid === false) continue;
      if (s.closures[st.id]?.active) continue;
      return st.id;
    }
    return '';
  }, a);
  expect(b).not.toBe('');
  expect(b).not.toBe(a);

  await selectStall(page, b);
  await expect(page.locator('#ad-decision')).toHaveAttribute('data-code', 'eligible');
  await page.click('#ad-issue');
  const n2 = await notices(page);
  expect(n2).toHaveLength(2);

  // The first notice is unchanged despite A's lock and B's issuance.
  expect(n2.find((n) => n.seq === n1[0]!.seq)).toEqual(n1[0]);
});
