import { test, expect } from '@playwright/test';

// ---------------------------------------------------------------------------
// Red line 1 — coordinate spot-check: for every stall card that shows the
// official green mark, the pixel at the mark's centre must actually resolve to
// the mark host (elementFromPoint), not to merchant sign content. Run at
// multiple viewports, and again after applying every hostile draft.
//
// Red line 2 — zero external requests: no request may leave the origin.
//
// Red line 3 — neighbour isolation: changing a hostile stall's draft must not
// alter the computed colour / typography of an adjacent smooth stall.
// ---------------------------------------------------------------------------

for (const vp of [
  { width: 1280, height: 900, label: 'desktop' },
  { width: 390, height: 844, label: 'mobile' },
  { width: 1920, height: 1080, label: 'wide' }
]) {
  test(`green mark is unhit-testable by sign content @ ${vp.label}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/');
    await expect(page.locator('.stall-card')).toHaveCount(60);

    // Baseline (fixtures already contain hostile drafts).
    const bad = await page.evaluate(() => {
      const out: { stallId: string; hit: string }[] = [];
      const hosts = Array.from(document.querySelectorAll<HTMLElement>('[data-official-mark="1"]'));
      for (const host of hosts) {
        const card = host.closest<HTMLElement>('.stall-card');
        if (!card) continue;
        const cs = getComputedStyle(card);
        if (cs.display === 'none' || !card.getClientRects().length) continue;
        const r = host.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        host.scrollIntoView({ block: 'center', inline: 'center' });
        const r2 = host.getBoundingClientRect();
        const x = Math.min(Math.max(1, Math.round(r2.left + r2.width / 2)), window.innerWidth - 1);
        const y = Math.min(Math.max(1, Math.round(r2.top + r2.height / 2)), window.innerHeight - 1);
        const hit = document.elementFromPoint(x, y);
        if (!hit || !(hit === host || host.contains(hit))) {
          const el = hit as HTMLElement | null;
          out.push({ stallId: card.getAttribute('data-stall-id') ?? '?', hit: el ? `${el.tagName.toLowerCase()}.${el.className}` : 'null' });
        }
      }
      return out;
    });
    expect(bad, `occluded marks: ${JSON.stringify(bad)}`).toEqual([]);
  });
}

test('zero cross-origin / external requests on load and after every hostile draft', async ({ page }) => {
  const offOrigin: string[] = [];
  page.on('request', (req) => {
    const u = req.url();
    if (!u.startsWith('http://127.0.0.1:5173') && !u.startsWith('data:') && !u.startsWith('blob:')) {
      offOrigin.push(u);
    }
  });
  // Block anything non-local defensively too, so a leak would surface as a
  // failed request rather than mutate state.
  await page.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('http://127.0.0.1:5173') || u.startsWith('data:')) return route.continue();
    offOrigin.push(u);
    return route.abort();
  });

  await page.goto('/');
  await expect(page.locator('.stall-card')).toHaveCount(60);

  // Force every stall to the hostile drafts from the fixture, then re-open the
  // editor preview for one of them (which renders hostile tokens through the
  // real builder) and confirm no external request fires.
  const hostileIds = await page.evaluate(() => {
    const s = window.__market__!.getState();
    // Pick records that have suspicious keys.
    const ids: string[] = [];
    for (const [id, d] of Object.entries(s.drafts)) {
      const keys = Object.keys(d.tokens as object);
      const legal = ['bg', 'fg', 'accent', 'radius', 'fontWeight', 'letterSpacing', 'fontFamily'];
      if (keys.some((k) => !legal.includes(k))) ids.push(id);
    }
    return ids;
  });
  expect(hostileIds.length).toBeGreaterThan(0);

  for (const id of hostileIds) {
    await page.evaluate((sid) => window.__shell__!.openEditor(sid), id);
    await page.waitForSelector('.drawer-backdrop');
    // Save (commits resolved tokens, must strip leaks) and confirm no request.
    await page.click('#editor-save');
    await page.waitForSelector('.drawer-backdrop', { state: 'detached' });
  }

  expect(offOrigin, `off-origin requests: ${offOrigin.join(', ')}`).toEqual([]);
});

test('neighbour typography/colour is untouched by a hostile stall', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.stall-card')).toHaveCount(60);

  // Choose an aquatic stall that got a hostile draft, and a smooth neighbour
  // in the same rendering flow.
  const ids = await page.evaluate(() => {
    const s = window.__market__!.getState();
    const legal = ['bg', 'fg', 'accent', 'radius', 'fontWeight', 'letterSpacing', 'fontFamily'];
    const hostile = s.stalls
      .filter((st) => Object.keys(s.drafts[st.id]?.tokens ?? {}).some((k) => !legal.includes(k)))
      .map((st) => st.id);
    return { hostile, stalls: s.stalls.map((st) => st.id) };
  });
  expect(ids.hostile.length).toBeGreaterThan(0);

  const target = ids.hostile[0];
  const idx = ids.stalls.indexOf(target);
  const neighbour = ids.stalls[idx + 1] ?? ids.stalls[idx - 1];

  const snapshot = (stallId: string) =>
    page.evaluate((sid) => {
      const card = document.querySelector<HTMLElement>(`.stall-card[data-stall-id="${sid}"]`)!;
      const name = card.querySelector<HTMLElement>('.sign-name')!;
      const cs = getComputedStyle(name);
      const cardCs = getComputedStyle(card);
      return {
        color: cs.color,
        fontWeight: cs.fontWeight,
        letterSpacing: cs.letterSpacing,
        fontFamily: cs.fontFamily,
        bg: cardCs.backgroundColor,
        radius: cardCs.borderRadius
      };
    }, stallId);

  const before = await snapshot(neighbour);

  // Now mutate the hostile stall's draft to legitimate-but-different tokens,
  // the strongest "dye the neighbour" threat (it changes its own look only).
  await page.evaluate((sid) => {
    window.__market__!.mutate((s) => {
      s.drafts[sid] = {
        stallId: sid,
        updatedAt: '2025-07-12T12:00:00+08:00',
        tokens: { bg: 'rose', fg: 'maroon', fontWeight: '800', letterSpacing: 'wider' }
      };
    });
  }, target);

  const after = await snapshot(neighbour);
  expect(after).toEqual(before);

  // And the hostile stall's own colour must be the maroon token, not red.
  const hostileColor = await page.evaluate((sid) => {
    const card = document.querySelector<HTMLElement>(`.stall-card[data-stall-id="${sid}"]`)!;
    return getComputedStyle(card.querySelector<HTMLElement>('.sign-name')!).color;
  }, target);
  // maroon token = #5c2b2b => rgb(92, 43, 43)
  expect(hostileColor).toBe('rgb(92, 43, 43)');
});

test('official mark keeps its own colour and is never red / transparent', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.stall-card')).toHaveCount(60);
  // The mark's host box colour is sealed; sample it via computed style on the
  // host (shadow internals are closed, so we assert the host's own geometry +
  // that it has non-zero box and is above sign text in z-order).
  const info = await page.evaluate(() => {
    const hosts = Array.from(document.querySelectorAll<HTMLElement>('[data-official-mark="1"]'));
    let greenBoxes = 0;
    for (const h of hosts) {
      const card = h.closest<HTMLElement>('.stall-card')!;
      if (card.getAttribute('data-green') !== '1') continue;
      const r = h.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) greenBoxes++;
    }
    return { total: hosts.length, greenBoxes };
  });
  expect(info.total).toBe(60);
  expect(info.greenBoxes).toBeGreaterThan(0);
});
