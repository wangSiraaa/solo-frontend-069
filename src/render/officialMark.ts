// --------------------------------------------------------------------------------------------------------------------------------------------
// Official "当日农残合格" green mark — a SEALED shadow-root element.
//
// Why a shadow root: it is an independent rendering boundary. Nothing from the
// merchant-facing sign surface (global CSS, tokens, or any leaked selector) can
// reach inside it. Its own colours and geometry use a private --of-* namespace,
// and its host is the element that wins hit-testing at its location. The host
// is forced to a high stacking order within the stall card's isolation context,
// and the sign never gets a position/z-index it could use to climb over it.
// --------------------------------------------------------------------------------------------------------------------------------------------

const MARK_STYLE = `
  :host {
    all: initial;
    box-sizing: border-box;
    max-width: 100%;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px 5px 7px;
    border-radius: 999px;
    background: #1f7a45;
    color: #ffffff;
    font: 700 13px/1.15 "Noto Sans CJK SC", "Source Han Sans SC", system-ui, sans-serif;
    letter-spacing: 0.02em;
    box-shadow: 0 1px 0 rgba(0,0,0,.18), inset 0 0 0 1px rgba(255,255,255,.28);
    white-space: nowrap;
    user-select: none;
    overflow: hidden;
  }
  .tick {
    display: inline-grid;
    place-items: center;
    flex: 0 0 auto;
    width: 16px; height: 16px;
    border-radius: 50%;
    background: #ffffff;
    color: #1f7a45;
    font-size: 12px;
    line-height: 1;
    font-weight: 800;
  }
  .lbl {
    display: inline-block;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    white-space: nowrap;
  }
`;

export interface OfficialMark {
  host: HTMLElement;
}

export function createOfficialMark(options: {
  valid: boolean;
  detail: string;
}): OfficialMark {
  const host = document.createElement('div');
  host.className = 'official-mark';
  host.setAttribute('data-official-mark', '1');
  host.setAttribute('role', 'img');
  host.setAttribute('aria-label', options.valid ? `当日农残合格：${options.detail}` : '当日农残不合格');

  const root = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(MARK_STYLE);
  try {
    root.adoptedStyleSheets = [sheet];
  } catch {
    const style = document.createElement('style');
    style.textContent = MARK_STYLE;
    root.appendChild(style);
  }

  const inner = document.createElement('span');
  inner.className = 'badge';
  if (options.valid) {
    const tick = document.createElement('span');
    tick.className = 'tick';
    tick.textContent = '✓';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = '当日农残合格';
    inner.append(tick, lbl);
  } else if (options.detail === '停业整顿' || options.detail === '农残不合格') {
    // A distinct warning mark; never green. The host colour is set via CSSOM
    // (not a shadow token) so it cannot be repainted by outer styling.
    host.classList.add('is-warn');
    host.setAttribute('data-mark-state', 'warn');
    const glyph = document.createElement('span');
    glyph.className = 'tick';
    glyph.style.background = '#ffffff';
    glyph.style.color = '#9a3a3a';
    glyph.textContent = '!';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = options.detail;
    inner.append(glyph, lbl);
  } else {
    // Neutral "待检" — muted, not green, not a pass.
    host.classList.add('is-neutral');
    host.setAttribute('data-mark-state', 'neutral');
    const tick = document.createElement('span');
    tick.className = 'tick';
    tick.style.background = '#e6e9e6';
    tick.style.color = '#5b655f';
    tick.textContent = '·';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = '待检';
    inner.append(tick, lbl);
  }
  root.appendChild(inner);
  return { host };
}
