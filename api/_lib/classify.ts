/**
 * /api/classify core (task 12, FR-4.2/4.3). Pure logic with injected fetch so
 * it can be unit-tested without a key or network.
 *
 * Server rules (design.md §3): GEMINI_API_KEY comes from the server env only;
 * request bodies are never stored or logged; batches are at most 4 JPEGs;
 * malformed items are dropped individually.
 */
import { z } from 'zod';

export const MAX_IMAGES = 4;
/** Vercel serverless request bodies are capped at ~4.5 MB. */
export const MAX_TOTAL_BYTES = 4_000_000;
export const GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const CATEGORIES = ['deal', 'event', 'place', 'recipe', 'receipt', 'note', 'junk'] as const;

const ItemSchema = z.object({
  ocrText: z.string(),
  category: z.enum(CATEGORIES),
  title: z.string(),
  reason: z.string().transform((s) => s.slice(0, 120)),
  dates: z.array(z.string()).default([]),
  expiresAt: z.string().nullish(),
  price: z.object({ amount: z.number(), currency: z.string() }).nullish(),
  place: z.object({ name: z.string(), address: z.string() }).nullish(),
  urls: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1),
});
export type ClassifyItem = z.infer<typeof ItemSchema>;

export interface ImagePart {
  mimeType: string;
  bytes: Uint8Array;
}

export interface ClassifyResponse {
  status: 200 | 400 | 413 | 429 | 500;
  body: { results: Array<ClassifyItem | null> } | { error: string };
}

const err = (status: ClassifyResponse['status'], error: string): ClassifyResponse => ({
  status,
  body: { error },
});

/** JPEG magic bytes. */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/** Returns an error response, or null if the batch is acceptable. */
export function validateBatch(images: ImagePart[]): ClassifyResponse | null {
  if (images.length === 0 || images.length > MAX_IMAGES) return err(400, 'Bad request');
  if (!images.every((i) => isJpeg(i.bytes))) return err(400, 'Bad request');
  const total = images.reduce((n, i) => n + i.bytes.length, 0);
  if (total > MAX_TOTAL_BYTES) return err(413, 'Payload too large');
  return null;
}

export const GEMINI_PROMPT = [
  'You are helping someone rediscover forgotten phone screenshots.',
  'For EACH image, in order, read the text (ocrText) and decide why the person likely saved it.',
  'Return a JSON array with exactly one object per image, in the same order.',
  'category must be one of: deal, event, place, recipe, receipt, note, junk.',
  'reason is one short sentence (max 120 chars) in plain words: "why you saved this".',
  'dates are ISO 8601 strings found in the image; expiresAt is when a deal/ticket/offer ends, if shown.',
  'Use junk for one-time codes, chat noise and anything with no future value.',
  'Text may mix English and Roman Urdu. Do not invent details that are not visible.',
].join('\n');

export const GEMINI_RESPONSE_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      ocrText: { type: 'STRING' },
      category: { type: 'STRING', enum: [...CATEGORIES] },
      title: { type: 'STRING' },
      reason: { type: 'STRING' },
      dates: { type: 'ARRAY', items: { type: 'STRING' } },
      expiresAt: { type: 'STRING' },
      price: {
        type: 'OBJECT',
        properties: { amount: { type: 'NUMBER' }, currency: { type: 'STRING' } },
      },
      place: {
        type: 'OBJECT',
        properties: { name: { type: 'STRING' }, address: { type: 'STRING' } },
      },
      urls: { type: 'ARRAY', items: { type: 'STRING' } },
      confidence: { type: 'NUMBER' },
    },
    required: ['ocrText', 'category', 'title', 'reason', 'dates', 'urls', 'confidence'],
  },
} as const;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 without Buffer/btoa so this runs unchanged in any runtime. */
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return out;
}

export function buildGeminiBody(images: ImagePart[]) {
  return {
    contents: [
      {
        role: 'user',
        parts: [
          { text: GEMINI_PROMPT },
          ...images.map((i) => ({
            inline_data: { mime_type: i.mimeType, data: toBase64(i.bytes) },
          })),
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: GEMINI_RESPONSE_SCHEMA,
      temperature: 0.2,
    },
  };
}

/** Parse the model's JSON; keep order, null for malformed items (drop only that item). */
export function parseGeminiText(text: string, expected: number): Array<ClassifyItem | null> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return Array.from({ length: expected }, () => null);
  }
  const arr = Array.isArray(raw) ? raw : [];
  return Array.from({ length: expected }, (_, i) => {
    const parsed = ItemSchema.safeParse(arr[i]);
    return parsed.success ? parsed.data : null;
  });
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string }
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export async function classifyBatch(
  images: ImagePart[],
  apiKey: string | undefined,
  fetchImpl: FetchLike
): Promise<ClassifyResponse> {
  const invalid = validateBatch(images);
  if (invalid) return invalid;
  if (!apiKey) {
    console.error('GEMINI_API_KEY is not set');
    return err(500, 'Internal error'); // not configured; never echo details
  }

  try {
    const res = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(buildGeminiBody(images)),
      }
    );
    if (res.status === 429) return err(429, 'Quota exceeded');
    if (!res.ok) {
      // Log only Google's status and error message (never the key or request body).
      let detail = '';
      try {
        const e = (await res.json()) as { error?: { status?: string; message?: string } };
        detail = `${e.error?.status ?? ''} ${e.error?.message ?? ''}`.slice(0, 300);
      } catch {}
      console.error(`gemini upstream ${res.status} ${detail}`);
      return err(500, 'Internal error');
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    return { status: 200, body: { results: parseGeminiText(text, images.length) } };
  } catch (e) {
    console.error('classify failed', e instanceof Error ? e.message : 'unknown');
    return err(500, 'Internal error');
  }
}
