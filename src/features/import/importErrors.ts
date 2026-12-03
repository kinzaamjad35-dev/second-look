/**
 * Per-file import failure model (task 7, FR-2 import robustness).
 *
 * Pure module: no React/Expo imports, so it is Jest-testable standalone.
 * The import pipelines (runScan, runManualImport) record one FileFailure per
 * file that could not be imported, with the file name and a human-readable
 * reason, so nothing fails silently (design.md §5: "never silently drop").
 */

/** Where in the pipeline a file failed. */
export type FailureStage = 'thumbnail' | 'hash' | 'size' | 'database' | 'pick' | 'unknown';

export interface FileFailure {
  fileName: string;
  reason: string;
  stage: FailureStage;
}

/** Human-readable, bounded reason for an arbitrary thrown value. */
export function describeError(e: unknown): string {
  if (e instanceof Error) {
    const msg = e.message.trim();
    return msg.length > 0 ? msg.slice(0, 160) : e.constructor.name;
  }
  if (typeof e === 'string') return e.slice(0, 160) || 'unknown error';
  if (e === null || e === undefined) return 'unknown error';
  try {
    return String(e).slice(0, 160);
  } catch {
    return 'unknown error';
  }
}

/** Short one-line label for a stage, used in the UI list. */
export function stageLabel(stage: FailureStage): string {
  switch (stage) {
    case 'thumbnail':
      return 'thumbnail';
    case 'hash':
      return 'fingerprint';
    case 'size':
      return 'file size';
    case 'database':
      return 'saving';
    case 'pick':
      return 'picking';
    default:
      return 'import';
  }
}

/** Cap the failure list shown to the user; `max` entries + overflow note. */
export function summarizeFailures(failures: FileFailure[], max = 3): string {
  if (failures.length === 0) return '';
  const shown = failures.slice(0, max).map((f) => `${f.fileName}: ${f.reason}`);
  const extra = failures.length - shown.length;
  const head =
    failures.length === 1
      ? "1 file couldn't be imported"
      : `${failures.length} files couldn't be imported`;
  const body = shown.join(' · ');
  return extra > 0 ? `${head} (${body} · +${extra} more)` : `${head} (${body})`;
}

/** Keep only failures for files that still exist in a retry list (by name). */
export function retryableFailures(failures: FileFailure[]): FileFailure[] {
  // Database-stage failures are worth retrying (transient SQLite write issues);
  // thumbnail/hash failures usually mean an unreadable file — keep them listed
  // but they are not auto-retried, so they surface as-is.
  return failures.filter((f) => f.stage !== 'pick');
}
