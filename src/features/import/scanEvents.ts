/**
 * Tiny pub/sub for scan state so screens can refresh while importing.
 * Pure (no React/Expo imports).
 */
import type { FileFailure } from './importErrors';

export interface ScanState {
  running: boolean;
  imported: number;
  failed: number;
  /**
   * Per-file failures collected during the last scan. Surfaced to the user
   * as a dismissible list; never silently dropped (design.md §5).
   */
  failures: FileFailure[];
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
  /**
   * True when a completed scan found no screenshot album and no assets while
   * the library is empty — the Library offers the manual picker (FR-2.5).
   */
  needsFallback?: boolean;
}

let state: ScanState = { running: false, imported: 0, failed: 0, failures: [], version: 0 };
const listeners = new Set<() => void>();

export function getScanState(): ScanState {
  return state;
}

export function setScanState(patch: Partial<ScanState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

/** Hide the per-file failure list (user dismissed it). */
export function dismissScanFailures(): void {
  setScanState({ failures: [] });
}

/** Hide the "pick screenshots" fallback offer. */
export function dismissManualFallback(): void {
  setScanState({ needsFallback: false });
}

export function subscribeScanState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
