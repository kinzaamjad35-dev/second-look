/**
 * Import feature barrel.
 */
export { startScan, runScanOnce, type ScanOptions } from './startScan';
export {
  getScanState,
  setScanState,
  subscribeScanState,
  dismissScanFailures,
  dismissManualFallback,
  type ScanState,
} from './scanEvents';
export { pickAndImportScreenshots } from './manualPick';
export type { FileFailure, FailureStage } from './importErrors';
export type { PickedDocument } from './pickedAssets';
