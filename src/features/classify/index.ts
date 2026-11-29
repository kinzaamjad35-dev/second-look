/**
 * Smart sorting pipeline (FR-4).
 * Downscale → batch → /api/classify → redact → merge rules+AI.
 * Smart sorting is default OFF (FR-4.1).
 */
export { runSmartSortingOnce, type SmartSortingStatus } from './smartSorting';
export { mergeResult, type AiItem, type ShotPatch } from './merge';
export { apiBaseUrl } from './client';
