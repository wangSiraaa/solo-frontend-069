# 农贸快检公示屏 · 农残快检公示核准台

A market rapid-test **public display wall** and a **notice-approval desk**, built as
a vanilla TypeScript + Vite app. The hard requirement is that the official
"当日农残合格" green mark can **never** be covered, dyed, or moved by a merchant's
sign styling — at any screen coordinate — while neighbouring stalls stay visually
untouched and nothing on the page ever makes an external request.

60 stalls, multi-batch rapid-test records, and a deliberately hostile style-draft
pack are synthesised at start-up from a seeded PRNG (no real market data).

## Quick start

```bash
npm install
npm run dev            # http://127.0.0.1:5173
npm run build          # tsc --noEmit && vite build
npm run budget         # first-screen ≤ 132 KiB gate
npm test               # Playwright: red-lines + approval + perf (needs Chromium)
npx playwright install chromium
```

> In locked-down sandboxes where Chromium's system libraries can't be installed
> with root, `playwright.config.ts` auto-detects a user-extracted prefix at
> `/workspace/.chrome-deps` and prepends it to `LD_LIBRARY_PATH`.

## Architecture

```
src/
  model/
    tokens.ts      Declarative visual-token schema + whitelist tables + resolver + fingerprint
    types.ts       Shared domain types (Stall, PestRecord, ClosureLock, Notice, …)
    fixtures.ts    60 stalls, multi-batch records, closure locks, hostile draft pack
  logic/
    approval.ts    Pure approval policy + immutable notice ledger (no DOM)
  render/
    officialMark.ts  Sealed green mark (closed shadow root, private --of-* styling)
    stallCard.ts     Card builder; tokens applied ONLY via CSSOM --st-* setProperty
    wall.ts          Lightweight wall: mount / incremental refresh / perf hook
  editor/editor.ts         ← LAZY chunk: declarative token picker + live preview
  approval/approvalDesk.ts ← LAZY chunk: batch timeline, ledger, audit scenarios
  state.ts         Single store + window test hooks
  main.ts          First-screen shell; dynamic-imports the two lazy chunks
  styles/          base.css (first screen) + lazy drawer CSS
```

### The style-isolation design tradeoff (as required)

Two options were on the table:

1. **Declarative visual-token mapping (chosen).** Merchant input is restricted to
   a closed set of named tokens — `bg, fg, accent, radius, fontWeight,
   letterSpacing, fontFamily` — each resolved through a whitelist table to a
   normalised `--st-*` custom property. No CSS string is ever parsed. This makes
   arbitrary-style risk **structurally impossible**, gives the lightest first
   screen (≈20 KiB), and worst case is a rejected key. The cost is lower
   expressive freedom: merchants pick from finite palettes/scales, not free CSS.

2. **Sanitize a restricted stylesheet + a separate encapsulated render boundary.**
   More typographic freedom, but must survive 60 stalls' simultaneous isolation
   cost (render time, memory, selector-penetration risk) and still guarantee no
   selector slips across stalls or over the mark.

The declarative approach is chosen precisely because the requirement is a
*safety* requirement, not a maximal-freedom one. Its guarantees are enforced at
three independent layers:

- **Resolver chokepoint** (`resolveTokens`) — unknown keys dropped, illegal
  values reverted to defaults; only the 7 legal keys can ever reach rendering.
- **CSSOM-only application** (`applyTokens`) — uses `style.setProperty('--st-x', …)`
  from the fixed `STYLE_VAR_MAP`; there is no `style="…"` string built from input,
  and a token can never introduce `position:fixed`, `z-index`, `url(...)`,
  `!important`, or a selector.
- **Sealed mark** (`officialMark.ts`) — the green badge lives in a **closed
  shadow root** (`all: initial`, private namespace). Outer global CSS, tokens, and
  any leaked selector cannot reach it. It is the last child of each card, sits in
  the card's own `isolation: isolate` / `contain: layout style paint` context,
  and is pinned above the tokenised sign text. Because the sign can never receive
  positioning, it cannot climb over the mark.

A CSP in `index.html` (`default-src 'self'`, `img-src 'self' data:`,
`connect-src` limited to the local Vite socket) is defence-in-depth against any
external image/script/connection leak.

### Approval desk rules (签发台)

A notice is issued for a stall only when **all** hold:

1. a current rapid-test batch exists;
2. the current batch is inhibited (农残合格);
3. the batch has a lab-verified, valid certificate;
4. the stall is not under an active closure lock (停业整顿锁);
5. the request quotes the **current** batch number — guarding against a form
   left open across a batch upgrade ("随快检升级带新批号").

Issued notices are **frozen**: they capture the batch, cert, resolved tokens and
an 8-hex style fingerprint. Later upgrades, revocations, or neighbour issuance
never mutate them; the desk's audit flags show "superseded by …" / "style changed"
without altering the ledger entry.

## Red-line tests (all in `tests/`)

| # | Test | What it proves |
|---|------|----------------|
| 1 | `redlines.spec.ts` hit-test @ desktop/mobile/wide | `elementFromPoint` at every green mark's centre returns the mark host, never sign content — **nor can any hostile draft move it** (60 stalls, fixtures include `position:fixed`, `z-index:2147483647`, `!important`). |
| 2 | `redlines.spec.ts` zero external requests | No off-origin request on load or after committing every hostile draft through the real editor. |
| 3 | `redlines.spec.ts` neighbour isolation | Changing a hostile stall's tokens leaves the adjacent stall's computed colour / weight / tracking / bg **byte-identical**; the hostile stall's own colour is the whitelisted value (not `red`). |
| 4 | `approval.spec.ts` + `logic.spec.ts` | Batch upgrade → stale reject; read-old-notice unchanged; invalid cert and closure lock reject; a smooth neighbour still approvable; **prior notices frozen**. |
| 5 | `perf.spec.ts` | 60-stall full render **≤ 180 ms** (measured ≈ 1 ms); single-round and 40-round swaps grow heap **≤ 10 MB** (measured ≈ 0.1 MB); cold start does **not** fetch the editor chunk, which is a separate file. |
| — | `perf.spec.ts` dist budget + `scripts/check-budget.mjs` | First-screen (shell JS + CSS referenced by `index.html`) **≤ 132 KiB** (measured ≈ 20.7 KiB); lazy chunks exist and are not in the shell's import graph. |

```bash
npm test                         # everything
npx playwright test tests/redlines.spec.ts
npx playwright test tests/approval.spec.ts tests/logic.spec.ts
npx playwright test tests/perf.spec.ts
```

## Notes

- Nothing is written to a temporary directory by the app. The only out-of-repo
  scratch dirs are `.apt/` and `.chrome-deps/` used *only* to install Chromium's
  shared libraries in this sandbox; both are git-ignored.
- All data is synthetic and generated deterministically (`seed = 20250712`).
