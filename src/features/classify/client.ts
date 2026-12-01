/**
 * HTTP client for POST {API}/api/classify (task 13). Only a downscaled JPEG
 * leaves the device, and only when Smart sorting is on.
 */
import { File } from 'expo-file-system';

import type { ClassifyOutcome } from './runner';
import type { AiItem } from './merge';

export type FetchFn = (
  url: string,
  init: { method: string; body: FormData }
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Base URL of the deployed API (public, not a secret). Undefined until deployed. */
export function apiBaseUrl(
  env: Record<string, string | undefined> = process.env
): string | undefined {
  const raw = env.EXPO_PUBLIC_API_URL?.trim();
  return raw ? raw.replace(/\/+$/, '') : undefined;
}

/** Last failure reason, shown in Settings to help debugging. No image data. */
export let lastClassifyError: string | undefined;

export async function classifyRemote(
  baseUrl: string,
  imageUris: string[],
  fetchFn: FetchFn = fetch as unknown as FetchFn
): Promise<ClassifyOutcome> {
  try {
    const form = new FormData();
    imageUris.forEach((uri, i) => {
      // React Native's FormData accepts { uri, name, type } for local files.
      // Expo SDK 58 fetch needs a real Blob: expo-file-system's File is one.
      try {
        form.append('images', new File(uri) as unknown as Blob, `shot-${i}.jpg`);
      } catch {
        // tests / older React Native: plain { uri } part
        form.append('images', { uri, name: `shot-${i}.jpg`, type: 'image/jpeg' } as unknown as Blob);
      }
    });
    const res = await fetchFn(`${baseUrl}/api/classify`, { method: 'POST', body: form });
    if (res.status === 400) return { kind: 'bad-request' };
    if (res.status === 413) return { kind: 'too-large' };
    if (res.status === 429) return { kind: 'rate-limited' };
    if (!res.ok) {
      lastClassifyError = `HTTP ${res.status}`;
      return { kind: 'error' };
    }
    const data = (await res.json()) as { results?: Array<AiItem | null> };
    return { kind: 'ok', results: Array.isArray(data.results) ? data.results : [] };
  } catch (e) {
    lastClassifyError = e instanceof Error ? e.message : String(e);
    return { kind: 'error' }; // offline etc.
  }
}
