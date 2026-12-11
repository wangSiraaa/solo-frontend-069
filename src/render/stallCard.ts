// --------------------------------------------------------------------------------------------------------------------------------------------
// Stall sign renderer.
//
// Tokens are applied *only* via CSSOM custom properties, and only for the exact
// `--st-*` names in STYLE_VAR_MAP. There is no string concatenation of CSS, no
// `style="..."` attribute built from user input, and no selector ever derived
// from user input. Even if resolveTokens were bypassed, only a closed set of
// --st-* vars could be set here.
//
// Isolation: every sign is a subtree of one `.stall-card`. Sign text uses only
// --st-fg / --st-font / --st-weight / --st-tracking and the card background only
// --st-bg / --st-radius / --st-accent. None of these vars are read by the
// official mark (closed shadow root, --of-* namespace) or by neighbour cards
// (each card declares its own vars on itself only).
// --------------------------------------------------------------------------------------------------------------------------------------------

import { STYLE_VAR_MAP, tokenValueToCss, type TokenKey, type StyleTokens } from '../model/tokens';
import { createOfficialMark } from './officialMark';
import type { Stall } from '../model/types';

export interface SignModel {
  stall: Stall;
  tokens: Required<StyleTokens>;
  green: boolean;
  markDetail: string;
  batchNo: string | null;
}

// Apply ONLY whitelisted tokens. Returns the number of properties written, so
// callers/tests can assert nothing extra slipped in.
export function applyTokens(el: HTMLElement, tokens: Required<StyleTokens>): number {
  let written = 0;
  (Object.keys(STYLE_VAR_MAP) as TokenKey[]).forEach((key) => {
    const varName = STYLE_VAR_MAP[key];
    const value = tokenValueToCss(key, tokens[key]);
    // CSSOM path — no parsing of a style string, no way to smuggle `;` rules.
    el.style.setProperty(varName, value);
    written++;
  });
  return written;
}

export function buildStallCard(model: SignModel): HTMLElement {
  const card = document.createElement('article');
  card.className = 'stall-card';
  card.setAttribute('data-stall-id', model.stall.id);
  card.setAttribute('data-category', model.stall.category);
  card.setAttribute('data-green', model.green ? '1' : '0');
  card.setAttribute('data-mark-detail', model.markDetail);

  // Per-card token scope. These vars are declared on the card itself and are
  // inherited only by this card's descendants.
  applyTokens(card, model.tokens);

  const head = document.createElement('div');
  head.className = 'sign-head';

  const name = document.createElement('h2');
  name.className = 'sign-name';
  name.textContent = model.stall.name;

  const no = document.createElement('span');
  no.className = 'sign-no';
  no.textContent = model.stall.no;

  head.append(name, no);

  const rule = document.createElement('div');
  rule.className = 'sign-rule';
  rule.setAttribute('aria-hidden', 'true');

  const meta = document.createElement('div');
  meta.className = 'sign-meta';
  const zone = document.createElement('span');
  zone.className = 'sign-zone';
  zone.textContent = model.stall.zone;
  const batch = document.createElement('span');
  batch.className = 'sign-batch';
  batch.textContent = model.batchNo ? `批次 ${model.batchNo}` : '暂无批次';
  meta.append(zone, batch);

  // The official mark is appended LAST and as a sibling that sits above text
  // within the card's own stacking context. It is never inside the tokenised
  // sign text subtree.
  const markArea = document.createElement('div');
  markArea.className = 'mark-area';
  const mark = createOfficialMark({ valid: model.green, detail: model.markDetail });
  markArea.appendChild(mark.host);

  card.append(head, rule, meta, markArea);
  return card;
}

// Re-apply tokens to an existing card without rebuilding (edit hot path).
export function patchCardTokens(card: HTMLElement, tokens: Required<StyleTokens>): void {
  applyTokens(card, tokens);
}
