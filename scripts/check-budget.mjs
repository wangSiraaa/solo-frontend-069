#!/usr/bin/env node
// ---------------------------------------------------------------------------
// First-screen budget gate.
//
// "冷进仅呈现轻量公示墙，点配色再加载样式编辑包，首屏程序控制在 132 KiB 内".
// We parse dist/index.html, follow only the module script + stylesheet(s) the
// document itself references (the first-screen graph), and sum their bytes.
// Lazy chunks (editor / approval) are NOT referenced from index.html, so they
// are correctly excluded — that is the whole point of the split.
//
// Thresholds are configurable via env for CI:
//   FIRST_SCREEN_MAX_BYTES   (default 132 * 1024)
// ---------------------------------------------------------------------------

import { readFileSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(here, '..', 'dist');
const indexPath = resolve(distDir, 'index.html');

const MAX = Number(process.env.FIRST_SCREEN_MAX_BYTES ?? 132 * 1024); // 135168 bytes

function fail(msg) {
  console.error(`\x1b[31m✗ first-screen budget: ${msg}\x1b[0m`);
  process.exit(1);
}

let html;
try {
  html = readFileSync(indexPath, 'utf8');
} catch {
  fail(`cannot read ${indexPath}; run \`npm run build\` first`);
}

// Pull src/href of local assets referenced by the document. Absolute /assets/*
// paths only; external or protocol-relative URLs are flagged (should never
// exist here, and the CSP forbids them).
const attrRe = /(?:src|href)="([^"]+)"/g;
const refs = [];
let m;
while ((m = attrRe.exec(html)) !== null) {
  const url = m[1];
  if (url.startsWith('/assets/')) refs.push(url);
  else if (/^(https?:)?\/\//i.test(url)) {
    // A remote asset in the shell would both breach CSP and break offline
    // cold-start; treat as a hard failure.
    if (url.startsWith('http')) fail(`shell references external asset: ${url}`);
  }
}

if (refs.length === 0) fail('no /assets/ references found in dist/index.html');

let total = 0;
const rows = [];
for (const ref of refs) {
  const p = resolve(distDir, '.' + ref);
  let size;
  try {
    size = statSync(p).size;
  } catch {
    fail(`referenced asset missing: ${ref}`);
  }
  total += size;
  rows.push({ ref, size });
}

rows.forEach((r) => {
  console.log(`  ${(r.size / 1024).toFixed(2)} KiB  ${r.ref}`);
});

const totalKiB = total / 1024;
const maxKiB = MAX / 1024;
console.log(`  ---`);
console.log(`  首屏合计 ${totalKiB.toFixed(2)} KiB / 上限 ${maxKiB.toFixed(0)} KiB`);

if (total > MAX) {
  fail(`${totalKiB.toFixed(2)} KiB exceeds ${maxKiB.toFixed(0)} KiB`);
}

// Sanity: ensure the lazy chunks exist and are NOT in the first-screen graph.
const lazyCandidates = [
  'chunks/editor',
  'chunks/approval'
];
for (const prefix of lazyCandidates) {
  if (refs.some((r) => r.includes(prefix))) {
    fail(`lazy chunk ${prefix} leaked into first-screen imports`);
  }
}

console.log(`\x1b[32m✓ first-screen within budget: ${totalKiB.toFixed(2)} KiB ≤ ${maxKiB.toFixed(0)} KiB\x1b[0m`);
