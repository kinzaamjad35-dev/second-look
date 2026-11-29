import {
  buildGeminiBody,
  classifyBatch,
  isJpeg,
  MAX_IMAGES,
  parseGeminiText,
  toBase64,
  validateBatch,
  type FetchLike,
  type ImagePart,
} from '../_lib/classify';

const jpeg = (n = 10): ImagePart => ({
  mimeType: 'image/jpeg',
  bytes: new Uint8Array([0xff, 0xd8, 0xff, ...new Array(n).fill(1)]),
});

const goodItem = {
  ocrText: 'Sale ends Friday',
  category: 'deal',
  title: 'Shoe sale',
  reason: 'A discount that ends soon.',
  dates: ['2026-12-04T00:00:00Z'],
  urls: [],
  confidence: 0.9,
};

const okFetch =
  (items: unknown): FetchLike =>
  async () => ({
    ok: true,
    status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(items) }] } }] }),
  });

describe('validateBatch', () => {
  it('accepts 1..4 JPEGs', () => {
    expect(validateBatch([jpeg()])).toBeNull();
    expect(validateBatch(Array.from({ length: MAX_IMAGES }, () => jpeg()))).toBeNull();
  });
  it('400 for none, too many, or non-JPEG', () => {
    expect(validateBatch([])?.status).toBe(400);
    expect(validateBatch(Array.from({ length: 5 }, () => jpeg()))?.status).toBe(400);
    expect(
      validateBatch([{ mimeType: 'image/png', bytes: new Uint8Array([1, 2, 3, 4]) }])?.status
    ).toBe(400);
  });
  it('413 when too large', () => {
    expect(validateBatch([jpeg(4_100_000)])?.status).toBe(413);
  });
  it('isJpeg checks magic bytes', () => {
    expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });
});

describe('toBase64', () => {
  it('matches the standard encoding (RFC 4648 vectors)', () => {
    const vectors: Array<[string, string]> = [
      ['', ''],
      ['f', 'Zg=='],
      ['fo', 'Zm8='],
      ['foo', 'Zm9v'],
      ['foob', 'Zm9vYg=='],
      ['fooba', 'Zm9vYmE='],
      ['foobar', 'Zm9vYmFy'],
    ];
    for (const [str, expected] of vectors) {
      expect(toBase64(new TextEncoder().encode(str))).toBe(expected);
    }
  });
});

describe('parseGeminiText', () => {
  it('keeps order and drops only malformed items', () => {
    const out = parseGeminiText(JSON.stringify([goodItem, { nope: true }, goodItem]), 3);
    expect(out[0]?.category).toBe('deal');
    expect(out[1]).toBeNull();
    expect(out[2]?.title).toBe('Shoe sale');
  });
  it('pads missing items and survives garbage', () => {
    expect(parseGeminiText('not json', 2)).toEqual([null, null]);
    expect(parseGeminiText(JSON.stringify([goodItem]), 2)[1]).toBeNull();
  });
  it('clips reason to 120 chars', () => {
    const out = parseGeminiText(JSON.stringify([{ ...goodItem, reason: 'x'.repeat(300) }]), 1);
    expect(out[0]?.reason).toHaveLength(120);
  });
});

describe('classifyBatch', () => {
  it('200 with results from Gemini and the key only in a header', async () => {
    let seen: { url: string; headers: Record<string, string>; body: string } | undefined;
    const fetchImpl: FetchLike = async (url, init) => {
      seen = { url, ...init };
      return okFetch([goodItem])(url, init);
    };
    const res = await classifyBatch([jpeg()], 'SECRET', fetchImpl);
    expect(res.status).toBe(200);
    expect(seen?.headers['x-goog-api-key']).toBe('SECRET');
    expect(seen?.url).not.toContain('SECRET');
    expect(seen?.body).not.toContain('SECRET');
    expect(JSON.parse(seen!.body).generationConfig.responseMimeType).toBe('application/json');
  });
  it('500 when no key is configured (no network call)', async () => {
    const fetchImpl = jest.fn();
    const res = await classifyBatch([jpeg()], undefined, fetchImpl);
    expect(res.status).toBe(500);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('maps Gemini 429 to 429, other failures to 500', async () => {
    const f =
      (status: number): FetchLike =>
      async () => ({ ok: false, status, json: async () => ({}) });
    expect((await classifyBatch([jpeg()], 'k', f(429))).status).toBe(429);
    expect((await classifyBatch([jpeg()], 'k', f(503))).status).toBe(500);
    const boom: FetchLike = async () => {
      throw new Error('network');
    };
    expect((await classifyBatch([jpeg()], 'k', boom)).status).toBe(500);
  });
  it('buildGeminiBody sends one inline image per input', () => {
    const body = buildGeminiBody([jpeg(), jpeg()]);
    expect(body.contents[0].parts).toHaveLength(3);
  });
});
