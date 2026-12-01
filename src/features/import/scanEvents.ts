/**
 * Tiny pub/sub for scan state so screens can refresh while importing.
 * Pure (no React/Expo imports).
 */
export interface ScanState {
  running: boolean;
  imported: number;
  failed: number;
  lastError?: string;
  /** Smart sorting status for the Settings screen (see classify/smartSorting.ts). */
  smartStatus?: string;
  /** Short reason Smart sorting stopped (debug aid, no image data). */
  smartDetail?: string;
  /** Shots sorted (or tried) this session, and shots still waiting. */
  smartDone?: number;
  smartLeft?: number;
  /** Bumps every time new rows may be in SQLite. */
  version: number;
}

let state: ScanState = { running: false, imported: 0, failed: 0, version: 0 };
const listeners = new Set<() => void>();

export function getScanState(): ScanState {
  return state;
}

export function setScanState(patch: Partial<ScanState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function subscribeScanState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
