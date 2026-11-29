import fc from 'fast-check';

import { DEMO_SHOTS } from '@/src/features/library/demoShots';
import type { Shot } from '@/src/features/library/types';

import { apiBaseUrl, classifyRemote, type FetchFn } from '../client';
import { mergeResult, type AiItem } from '../merge';
import { BATCH_SIZE, chunk, isSendable, selectPending, targetSize } from '../payload';
import { runSmartSorting, type ClassifyOutcome, type SortDeps } from '../runner';

const ai = (over: Partial<AiItem> = {}): AiItem => ({
  ocrText: 'Big sale! Rs 999 only. Ends 2 Dec 2026. https://shop.pk',
  category: 'deal',
  title: 'Shoe sale',
  reason: 'A discount that ends soon.',
  dates: [],
  urls: [],
  confidence: 0.9,
  ...over,
});

const base = (over: Partial<Shot> = {}): Shot => ({
  ...DEMO_SHOTS[0],
  id: 's1',
  assetId: 'a1',
  isOtp: false,
  isDuplicate: false,
  dates: [],
  urls: [],
  phones: [],
  prices: [],
  classifyStatus: 'pending',
  status: 'active',
  category: undefined,
  ...over,
});

describe('mergeResult', () => {
  it('stores redacted text, rules facts and the AI category', () => {
    const p = mergeResult(
      base(),
      ai({ ocrText: 'Sale Rs 999. Call 0300-1234567. Ends 2 Dec 2026' })
    );
    expect(p.category).toBe('deal');
    expect(p.ocrText).not.toMatch(/0300/);
    expect(p.prices).toEqual([{ amount: 999, currency: 'Rs' }]);
    expect(p.classifyStatus).toBe('done');
    expect(p.otpValue).toBeUndefined();
  });

  it('rules override AI: an OTP is junk even if the AI says deal; the code is never stored', () => {
    const p = mergeResult(
      base(),
      ai({ ocrText: 'Your verification code is 482913', category: 'deal' })
    );
    expect(p.isOtp).toBe(true);
    expect(p.category).toBe('junk');
    expect(JSON.stringify(p)).not.toContain('482913');
  });

  it('AI cannot clear a duplicate or an OTP flag', () => {
    expect(mergeResult(base({ isDuplicate: true }), ai()).isDuplicate).toBe(true);
    const p = mergeResult(base({ isOtp: true }), ai({ category: 'event' }));
    expect(p.isOtp).toBe(true);
    expect(p.category).toBe('junk');
  });

  it('falls back to rules-only when the AI result is missing', () => {
    const p = mergeResult(base({ isOtp: true }), null);
    expect(p.classifyStatus).toBe('error');
    expect(p.category).toBe('junk');
    expect(p.ocrText).toBeUndefined();
  });

  it('property: for all rule/AI combos, merge never lets the AI override OTP or duplicate', () => {
    const cat = fc.constantFrom('deal', 'event', 'place', 'recipe', 'receipt', 'note', 'junk');
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        cat,
        fc.string(),
        fc.boolean(),
        (isOtp, isDuplicate, category, text, hasAi) => {
          const item = hasAi
            ? ai({ category: category as AiItem['category'], ocrText: text })
            : null;
          const p = mergeResult(base({ isOtp, isDuplicate }), item);
          expect(p.isDuplicate).toBe(isDuplicate);
          if (isOtp) {
            expect(p.isOtp).toBe(true);
            expect(p.category).toBe('junk');
          }
        }
      ),
      { numRuns: 200 }
    );
  });

  it('property: saved text never contains a bare 6-digit code', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z ]{0,20}$/),
        fc.integer({ min: 100000, max: 999999 }),
        (w, n) => {
          const p = mergeResult(
            base(),
            ai({ ocrText: `${w} ${n} ${w}`, title: `${w} ${n}`, reason: `${n}` })
          );
          const all = `${p.ocrText} ${p.title} ${p.reason}`;
          expect(all).not.toMatch(/(?<!\d)\d{6}(?!\d)/);
        }
      )
    );
  });
});

describe('payload rules', () => {
  it('sends only pending/errored, active, non-OTP, non-duplicate shots with an asset id', () => {
    expect(isSendable(base())).toBe(true);
    expect(isSendable(base({ classifyStatus: 'error' }))).toBe(true);
    expect(isSendable(base({ classifyStatus: 'done' }))).toBe(false);
    expect(isSendable(base({ isOtp: true }))).toBe(false);
    expect(isSendable(base({ isDuplicate: true }))).toBe(false);
    expect(isSendable(base({ status: 'buried' }))).toBe(false);
    expect(isSendable(base({ assetId: undefined }))).toBe(false);
  });

  it('selectPending is newest first and capped', () => {
    const shots = [1, 2, 3].map((i) => base({ id: `s${i}`, takenAt: `2026-11-0${i}T00:00:00Z` }));
    expect(selectPending(shots, 2).map((s) => s.id)).toEqual(['s3', 's2']);
  });

  it('property: batches are at most 4 and lose nothing', () => {
    fc.assert(
      fc.property(fc.array(fc.integer(), { maxLength: 40 }), (xs) => {
        const batches = chunk(xs);
        expect(batches.every((b) => b.length >= 1 && b.length <= BATCH_SIZE)).toBe(true);
        expect(batches.flat()).toEqual(xs);
      })
    );
  });

  it('property: downscale target keeps long edge <= 1024 and the aspect ratio', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 200, max: 8000 }),
        fc.integer({ min: 200, max: 8000 }),
        (w, h) => {
          const t = targetSize(w, h);
          if (t === null) {
            expect(Math.max(w, h)).toBeLessThanOrEqual(1024);
          } else {
            expect(Math.max(t.width, t.height)).toBeLessThanOrEqual(1024);
            expect(Math.abs(t.width / t.height - w / h) / (w / h)).toBeLessThan(0.05);
          }
        }
      )
    );
  });
});

describe('runSmartSorting', () => {
  const shots = [1, 2, 3, 4, 5].map((i) =>
    base({ id: `s${i}`, assetId: `a${i}`, takenAt: `2026-11-0${i}T00:00:00Z` })
  );

  function deps(outcomes: ClassifyOutcome[], extra: Partial<SortDeps> = {}) {
    const saved: Record<string, string> = {};
    const calls: string[][] = [];
    const d: SortDeps = {
      listShots: async () => shots,
      prepare: async (s) => `file://${s.id}.jpg`,
      classify: async (uris) => {
        calls.push(uris);
        return outcomes.shift() ?? { kind: 'error' };
      },
      save: async (id, patch) => {
        saved[id] = patch.classifyStatus ?? '';
      },
      ...extra,
    };
    return { d, saved, calls };
  }

  it('sends batches of at most 4 and saves each result', async () => {
    const { d, saved, calls } = deps([
      { kind: 'ok', results: [ai(), ai(), ai(), ai()] },
      { kind: 'ok', results: [ai()] },
    ]);
    const r = await runSmartSorting(d);
    expect(calls.map((c) => c.length)).toEqual([4, 1]);
    expect(r).toMatchObject({ sorted: 5, failed: 0, stoppedBy: null });
    expect(Object.values(saved).every((s) => s === 'done')).toBe(true);
  });

  it('429 stops the run and leaves the rest pending (rules-only fallback)', async () => {
    const { d, saved } = deps([{ kind: 'rate-limited' }]);
    const r = await runSmartSorting(d);
    expect(r.stoppedBy).toBe('rate-limited');
    expect(Object.keys(saved)).toHaveLength(0);
  });

  it('413 retries one image at a time', async () => {
    const { d, calls } = deps([
      { kind: 'too-large' },
      ...Array.from({ length: 4 }, () => ({ kind: 'ok' as const, results: [ai()] })),
      { kind: 'ok', results: [ai()] },
    ]);
    const r = await runSmartSorting(d);
    expect(calls[0]).toHaveLength(4);
    expect(calls.slice(1, 5).every((c) => c.length === 1)).toBe(true);
    expect(r.sorted).toBe(5);
  });

  it('400 marks the batch as error and continues; null items count as failed', async () => {
    const { d, saved } = deps([{ kind: 'bad-request' }, { kind: 'ok', results: [null] }]);
    const r = await runSmartSorting(d);
    expect(r.stoppedBy).toBeNull();
    expect(r.failed).toBe(5);
    expect(Object.values(saved).every((s) => s === 'error')).toBe(true);
  });

  it('a shot whose image cannot be prepared fails alone', async () => {
    const { d, calls } = deps(
      [
        { kind: 'ok', results: [ai(), ai(), ai()] },
        { kind: 'ok', results: [ai()] },
      ],
      {
        prepare: async (s) => {
          if (s.id === 's5') throw new Error('gone');
          return `file://${s.id}.jpg`;
        },
      }
    );
    const r = await runSmartSorting(d);
    expect(calls[0]).toHaveLength(3);
    expect(r.failed).toBe(1);
  });

  it('honours cancellation', async () => {
    const { d } = deps([]);
    const r = await runSmartSorting({ ...d, isCancelled: () => true });
    expect(r.stoppedBy).toBe('cancelled');
  });
});

describe('client', () => {
  it('apiBaseUrl trims; undefined when unset', () => {
    expect(apiBaseUrl({ EXPO_PUBLIC_API_URL: ' https://x.vercel.app/ ' })).toBe(
      'https://x.vercel.app'
    );
    expect(apiBaseUrl({})).toBeUndefined();
  });

  const reply =
    (status: number, body: unknown = {}): FetchFn =>
    async () => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    });

  it('maps HTTP statuses to outcomes', async () => {
    expect(await classifyRemote('http://x', ['u'], reply(200, { results: [ai()] }))).toMatchObject({
      kind: 'ok',
    });
    expect(await classifyRemote('http://x', ['u'], reply(400))).toEqual({ kind: 'bad-request' });
    expect(await classifyRemote('http://x', ['u'], reply(413))).toEqual({ kind: 'too-large' });
    expect(await classifyRemote('http://x', ['u'], reply(429))).toEqual({ kind: 'rate-limited' });
    expect(await classifyRemote('http://x', ['u'], reply(500))).toEqual({ kind: 'error' });
    const offline: FetchFn = async () => {
      throw new Error('offline');
    };
    expect(await classifyRemote('http://x', ['u'], offline)).toEqual({ kind: 'error' });
  });
});
