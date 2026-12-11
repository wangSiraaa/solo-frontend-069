// ---------------------------------------------------------------------------
// Single source of truth for the market state, shared by wall + lazy chunks.
// ---------------------------------------------------------------------------

import { createInitialState } from './model/fixtures';
import type { MarketState } from './model/types';

type Listener = () => void;

let state: MarketState = createInitialState();
const listeners = new Set<Listener>();

export function getState(): MarketState {
  return state;
}

// Replace the whole state (used by tests / resets).
export function setState(next: MarketState): void {
  state = next;
  emit();
}

export function mutate(fn: (s: MarketState) => void): void {
  fn(state);
  emit();
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(): void {
  for (const l of listeners) l();
}

// Reset to a fresh, deterministic world. Handy for the "重载样例" control.
export function resetState(seed?: number): void {
  state = createInitialState(seed ?? 20250712);
  emit();
}

// Test hook: expose the store on window so e2e can script batch upgrades,
// closure locks and stale reads without importing internals.
declare global {
  interface Window {
    __market__?: {
      getState: typeof getState;
      setState: typeof setState;
      mutate: typeof mutate;
      resetState: typeof resetState;
    };
  }
}

if (typeof window !== 'undefined') {
  window.__market__ = { getState, setState, mutate, resetState };
}
