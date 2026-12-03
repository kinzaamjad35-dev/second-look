import {
  describeError,
  retryableFailures,
  stageLabel,
  summarizeFailures,
  type FileFailure,
} from '../importErrors';
import { fallbackMessage, shouldOfferManualPickup } from '../manualFallback';
import {
  dedupePicked,
  isImageDocument,
  pickedAssetId,
  pickedShotId,
  toPickedAsset,
  type PickedDocument,
} from '../pickedAssets';
import { runManualImport, type ManualImportDeps, type ManualImportRow } from '../runManualImport';

const NOW = Date.parse('2026-11-26T12:00:00.000Z');

function mkDoc(i: number, over: Partial<PickedDocument> = {}): PickedDocument {
  return {
    uri: `content://media/picked-${i}`,
    name: `Screenshot_${i}.png`,
    size: 1000 + i,
    mtime: NOW - i * 60000,
    ...over,
  };
}

/** Fake DB + thumbnail pipeline; failUris throw at thumbnail stage. */
function fakeDeps(opts: { failUris?: string[]; existing?: Set<string> } = {}) {
  const db = new Map<string, ManualImportRow>();
  const thumbs: string[] = [];
  const deps: ManualImportDeps = {
    exists: async (shotId) => opts.existing?.has(shotId) ?? db.has(shotId),
    makeThumbnail: async (asset) => {
      if (opts.failUris?.includes(asset.uri)) throw new Error('cannot read file');
      thumbs.push(asset.id);
      return `thumbs/picked_${asset.id}.jpg`;
    },
    hash: async (p) => `hash:${p}`,
    fileSize: async (d) => d.size ?? 0,
    upsert: async (row) => {
      db.set(row.id, row);
    },
    now: () => new Date(NOW),
  };
  return { deps, db, thumbs };
}

describe('shouldOfferManualPickup (FR-2.5 decision)', () => {
  it('offers when no album was found and the library is empty', () => {
    expect(
      shouldOfferManualPickup({ platform: 'android', albumFound: false, assetsFound: 0, libraryCount: 0 })
    ).toBe(true);
  });

  it('offers when the scan found zero assets with an empty library, even if album state is unknown', () => {
    expect(
      shouldOfferManualPickup({ platform: 'ios', albumFound: null, assetsFound: 0, libraryCount: 0 })
    ).toBe(true);
  });

  it('does not offer once the user has shots', () => {
    expect(
      shouldOfferManualPickup({ platform: 'android', albumFound: false, assetsFound: 0, libraryCount: 12 })
    ).toBe(false);
  });

  it('does not offer while scanning, on web, or when assets were found', () => {
    expect(
      shouldOfferManualPickup({
        platform: 'android',
        albumFound: false,
        assetsFound: 0,
        libraryCount: 0,
        scanning: true,
      })
    ).toBe(false);
    expect(
      shouldOfferManualPickup({ platform: 'web', albumFound: false, assetsFound: 0, libraryCount: 0 })
    ).toBe(false);
    expect(
      shouldOfferManualPickup({ platform: 'ios', albumFound: true, assetsFound: 5, libraryCount: 5 })
    ).toBe(false);
  });

  it('fallback copy mentions picking when no album was found', () => {
    const msg = fallbackMessage({
      platform: 'android',
      albumFound: false,
      assetsFound: 0,
      libraryCount: 0,
    });
    expect(msg).toMatch(/pick/i);
  });
});

describe('pickedAssets helpers', () => {
  it('pickedAssetId is deterministic and differs across URIs', () => {
    expect(pickedAssetId('content://a')).toBe(pickedAssetId('content://a'));
    expect(pickedAssetId('content://a')).not.toBe(pickedAssetId('content://a/1'));
    expect(pickedAssetId('')).toBe(pickedAssetId(''));
    expect(pickedShotId('content://a')).toBe(`picked_${pickedAssetId('content://a')}`);
  });

  it('toPickedAsset uses mtime when present and now otherwise', () => {
    const withMtime = toPickedAsset(mkDoc(1), NOW + 5000);
    expect(withMtime.creationTime).toBe(NOW - 60000);
    const withoutMtime = toPickedAsset(
      { uri: 'content://x', name: null, size: null, mtime: null },
      NOW + 5000
    );
    expect(withoutMtime.creationTime).toBe(NOW + 5000);
  });

  it('falls back to a name derived from the URI when the picker gives none', () => {
    const doc = { uri: 'file:///cache/IMG_42.HEIC' };
    const asset = toPickedAsset(doc, NOW);
    expect(asset.filename).toBe('IMG_42.HEIC');
  });

  it('dedupes by URI and filters non-images', () => {
    const docs = [
      mkDoc(1),
      { ...mkDoc(1) }, // duplicate URI
      { uri: 'content://video', name: 'clip.mp4', size: 5, mtime: null }, // not an image
    ];
    expect(dedupePicked(docs)).toHaveLength(2);
    expect(isImageDocument(docs[2])).toBe(false);
    expect(isImageDocument(mkDoc(2))).toBe(true);
  });
});

describe('runManualImport', () => {
  it('imports every picked image with thumbnail, hash, size and a picked_ id', async () => {
    const { deps, db } = fakeDeps();
    const res = await runManualImport(deps, [mkDoc(1), mkDoc(2)]);
    expect(res).toMatchObject({ imported: 2, skipped: 0, rejected: 0, failures: [] });
    expect(db.size).toBe(2);
    const row = db.get(pickedShotId('content://media/picked-1'))!;
    expect(row).toMatchObject({
      assetId: null,
      fileName: 'Screenshot_1.png',
      fileSize: 1001,
      dHash: expect.any(String),
      takenAt: new Date(NOW - 60000).toISOString(),
    });
  });

  it('skips documents already imported (re-pick does not duplicate)', async () => {
    const { deps, db } = fakeDeps();
    await runManualImport(deps, [mkDoc(1)]);
    const res = await runManualImport(deps, [mkDoc(1)]);
    expect(res).toMatchObject({ imported: 0, skipped: 1 });
    expect(db.size).toBe(1);
  });

  it('rejects non-image documents without failing the batch', async () => {
    const { deps, db } = fakeDeps();
    const res = await runManualImport(deps, [
      mkDoc(1),
      { uri: 'content://media/picked-9', name: 'notes.txt', size: 10, mtime: null },
    ]);
    expect(res).toMatchObject({ imported: 1, rejected: 1, failures: [] });
    expect(db.size).toBe(1);
  });

  it('collects per-file failures with fileName, reason and stage; other files still import', async () => {
    const { deps, db } = fakeDeps({ failUris: ['content://media/picked-2'] });
    const res = await runManualImport(deps, [mkDoc(1), mkDoc(2), mkDoc(3)]);
    expect(res.imported).toBe(2);
    expect(res.failures).toHaveLength(1);
    expect(res.failures[0]).toMatchObject({
      fileName: 'Screenshot_2.png',
      reason: 'cannot read file',
      stage: 'thumbnail',
    });
    expect(db.has(pickedShotId('content://media/picked-2'))).toBe(false);
    expect(db.has(pickedShotId('content://media/picked-3'))).toBe(true);
  });

  it('reports progress after each file', async () => {
    const { deps } = fakeDeps();
    const importedCounts: number[] = [];
    deps.onProgress = (p) => importedCounts.push(p.imported);
    await runManualImport(deps, [mkDoc(1), mkDoc(2)]);
    expect(importedCounts).toEqual([1, 2]);
  });

  it('stops when cancelled', async () => {
    const { deps, db } = fakeDeps();
    deps.isCancelled = () => true;
    const res = await runManualImport(deps, [mkDoc(1), mkDoc(2)]);
    expect(res.imported).toBe(0);
    expect(db.size).toBe(0);
  });

  it('hash and size failures do not fail the import', async () => {
    const { deps, db } = fakeDeps();
    deps.hash = async () => {
      throw new Error('hash boom');
    };
    deps.fileSize = async () => {
      throw new Error('size boom');
    };
    const res = await runManualImport(deps, [mkDoc(1)]);
    expect(res.imported).toBe(1);
    expect(res.failures).toHaveLength(0);
    expect(db.get(pickedShotId('content://media/picked-1'))?.dHash).toBe('');
  });
});

describe('importErrors', () => {
  it('describeError turns thrown values into bounded strings', () => {
    expect(describeError(new Error('boom'))).toBe('boom');
    expect(describeError('plain')).toBe('plain');
    expect(describeError(null)).toBe('unknown error');
    expect(describeError({ weird: 1 })).toBe('[object Object]');
    expect(describeError(new Error('x'.repeat(300)))).toHaveLength(160);
  });

  it('summarizeFailures builds a count with names and an overflow note', () => {
    const failures: FileFailure[] = [
      { fileName: 'a.png', reason: 'r1', stage: 'thumbnail' },
      { fileName: 'b.png', reason: 'r2', stage: 'database' },
      { fileName: 'c.png', reason: 'r3', stage: 'thumbnail' },
      { fileName: 'd.png', reason: 'r4', stage: 'hash' },
    ];
    const s = summarizeFailures(failures, 2);
    expect(s).toContain('4 files');
    expect(s).toContain('a.png');
    expect(s).toContain('+2 more');
    expect(summarizeFailures([])).toBe('');
  });

  it('stageLabel and retryableFailures behave', () => {
    expect(stageLabel('thumbnail')).toBe('thumbnail');
    expect(stageLabel('pick')).toBe('picking');
    const failures: FileFailure[] = [
      { fileName: 'a', reason: 'r', stage: 'database' },
      { fileName: 'b', reason: 'r', stage: 'pick' },
    ];
    expect(retryableFailures(failures)).toHaveLength(1);
  });
});
