// ---------------------------------------------------------------------------
// Declarative visual-token schema.
//
// The stall sign is customised ONLY through a small, closed set of named
// tokens. Nothing a merchant "picks" is ever parsed as CSS. A token value is
// looked up in a whitelist table and then materialised as a normalised
// `--st-*` custom property. That means:
//   * no selectors, no `position`, no `url()`, no `z-index`, no `!important`;
//   * the official green mark lives in a sealed shadow root with its own
//     colour/position variables, so it can never be repainted by a sign token;
//   * a token is rendered `style="..."`-free — only dataset + CSS variables
//     resolved server-side through the whitelist below.
// ---------------------------------------------------------------------------

export const TOKEN_KEYS = [
  'bg',
  'fg',
  'accent',
  'radius',
  'fontWeight',
  'letterSpacing',
  'fontFamily'
] as const;

export type TokenKey = (typeof TOKEN_KEYS)[number];

export type StyleTokens = Partial<Record<TokenKey, string>>;

// Closed palettes. Values are *keys*; the CSS values below are the only ones
// that can ever be emitted. A free-form colour string is rejected outright.
export const BG_PALETTE: Record<string, string> = {
  'paper': '#f6f3ea',
  'linen': '#efe9db',
  'mint': '#e6f2e9',
  'sky': '#e4eef7',
  'sand': '#f4ead7',
  'slate': '#e7ebf0',
  'rose': '#f7e7e7',
  'plum': '#efe6f3',
  'teal': '#e0f0ee',
  'amber': '#f9efd6'
};

export const FG_PALETTE: Record<string, string> = {
  'ink': '#20262e',
  'charcoal': '#333a43',
  'olive': '#3d4a2e',
  'navy': '#243a5e',
  'maroon': '#5c2b2b',
  'forest': '#1f4a37',
  'plum': '#4a2d5a',
  'brown': '#4a3728'
};

export const ACCENT_PALETTE: Record<string, string> = {
  'none': 'transparent',
  'rules-green': '#2f7d4f',
  'rules-blue': '#2f5d8a',
  'rules-gold': '#b8872f',
  'rules-clay': '#9a5a3c',
  'rules-slate': '#5b6572'
};

export const RADIUS_SCALE: Record<string, string> = {
  'none': '0px',
  'sm': '4px',
  'md': '8px',
  'lg': '14px',
  'pill': '999px'
};

// Numeric weights only — never `font: ...`, never `!important`.
export const WEIGHT_SCALE: Record<string, string> = {
  '400': '400',
  '500': '500',
  '600': '600',
  '700': '700',
  '800': '800'
};

// Stepwise tracking, in em. Kept to a coarse ladder so two neighbours remain
// visually distinct without arbitrary CSS.
export const TRACKING_SCALE: Record<string, string> = {
  'tight': '-0.02em',
  'normal': '0em',
  'wide': '0.04em',
  'wider': '0.08em'
};

// A tiny local stack only. No remote font URLs, no @font-face fetches.
export const FONT_STACKS: Record<string, string> = {
  'sans': '"Noto Sans CJK SC", "Source Han Sans SC", system-ui, sans-serif',
  'serif': '"Noto Serif CJK SC", "Source Han Serif SC", Georgia, serif',
  'mono': 'ui-monospace, "Noto Sans Mono CJK SC", monospace'
};

// Canonical defaults. Every token always resolves to a whitelisted value.
export const DEFAULT_TOKENS: Required<StyleTokens> = {
  bg: 'paper',
  fg: 'ink',
  accent: 'rules-green',
  radius: 'md',
  fontWeight: '600',
  letterSpacing: 'normal',
  fontFamily: 'sans'
};

const TABLES: Record<TokenKey, Record<string, string>> = {
  bg: BG_PALETTE,
  fg: FG_PALETTE,
  accent: ACCENT_PALETTE,
  radius: RADIUS_SCALE,
  fontWeight: WEIGHT_SCALE,
  letterSpacing: TRACKING_SCALE,
  fontFamily: FONT_STACKS
};

// Every legal value, grouped by token, for building the editor UI and for
// validating drafts loaded from storage.
export const TOKEN_OPTIONS = {
  bg: Object.keys(BG_PALETTE),
  fg: Object.keys(FG_PALETTE),
  accent: Object.keys(ACCENT_PALETTE),
  radius: Object.keys(RADIUS_SCALE),
  fontWeight: Object.keys(WEIGHT_SCALE),
  letterSpacing: Object.keys(TRACKING_SCALE),
  fontFamily: Object.keys(FONT_STACKS)
} as const satisfies Record<TokenKey, readonly string[]>;

export type TokenRole = 'bg' | 'fg' | 'accent' | 'shape' | 'type';

export interface TokenMeta {
  key: TokenKey;
  label: string;
  role: TokenRole;
}

// Display metadata for the editor. Shown in a fixed order.
export const TOKEN_META: TokenMeta[] = [
  { key: 'bg', label: '招牌底色', role: 'bg' },
  { key: 'fg', label: '文字颜色', role: 'fg' },
  { key: 'accent', label: '分隔饰线', role: 'accent' },
  { key: 'radius', label: '圆角', role: 'shape' },
  { key: 'fontWeight', label: '字重', role: 'type' },
  { key: 'letterSpacing', label: '字距', role: 'type' },
  { key: 'fontFamily', label: '字体', role: 'type' }
];

export function isTokenKey(key: string): key is TokenKey {
  return (TOKEN_KEYS as readonly string[]).includes(key);
}

export function isLegalTokenValue(key: TokenKey, value: string): boolean {
  return Object.prototype.hasOwnProperty.call(TABLES[key], value);
}

export interface ResolveResult {
  tokens: Required<StyleTokens>;
  /** Keys in the incoming draft that were dropped because they were illegal. */
  rejectedKeys: string[];
  /** Keys whose value was not in the whitelist (fell back to default). */
  rejectedValues: { key: TokenKey; value: string }[];
}

// Normalise an arbitrary (possibly hostile) draft into a fully legal token
// set. Unknown keys are ignored; illegal values fall back to the default.
// This is the single chokepoint between untrusted input and rendering.
export function resolveTokens(raw: unknown): ResolveResult {
  const tokens: Required<StyleTokens> = { ...DEFAULT_TOKENS };
  const rejectedKeys: string[] = [];
  const rejectedValues: { key: TokenKey; value: string }[] = [];

  if (typeof raw !== 'object' || raw === null) {
    return { tokens, rejectedKeys, rejectedValues };
  }

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isTokenKey(key)) {
      rejectedKeys.push(key);
      continue;
    }
    if (typeof value !== 'string' || !isLegalTokenValue(key, value)) {
      rejectedValues.push({ key, value: String(value) });
      continue;
    }
    tokens[key] = value;
  }

  return { tokens, rejectedKeys, rejectedValues };
}

// The exact set of custom properties a stall sign may declare. Used both by
// the renderer (via CSSOM setProperty) and by the isolation self-test.
export const STYLE_VAR_MAP: Record<TokenKey, string> = {
  bg: '--st-bg',
  fg: '--st-fg',
  accent: '--st-accent',
  radius: '--st-radius',
  fontWeight: '--st-weight',
  letterSpacing: '--st-tracking',
  fontFamily: '--st-font'
};

export function tokenValueToCss(key: TokenKey, value: string): string {
  return TABLES[key][value];
}

// Deterministic fingerprint of a normalised token set. Used to freeze an
// issued notice to the exact look that was approved, and to de-duplicate.
export function styleFingerprint(tokens: Required<StyleTokens>): string {
  const canonical = TOKEN_KEYS.map((k) => `${k}=${tokens[k]}`).join('&');
  let h = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
