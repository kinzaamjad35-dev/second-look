import { backfillAndMarkDuplicates, type DedupeDeps, type DedupeRow } from '../dedupe';

const row = (id: string, day: number, over: Partial<DedupeRow> = {}): DedupeRow => ({
  id,
  assetId: `asset-${id}`,
  takenAt: `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`,
  thumbPath: `thumbs/${id}.jpg`,
  dHash: '',
  fileSize: 0,
  isDuplicate: false,
  duplicateOf: [],
  ...over,
});

function fakeDeps(
  rows: DedupeRow[],
  hashes: Record<string, string>,
  sizes: Record<string, number> = {}
) {
  const marks: Array<[string, boolean, string[]]> = [];
  const deps: DedupeDeps = {
    listRows: async () => rows.map((r) => ({ ...r })),
    computeHash: async (path) => {
      const h = hashes[path];
      if (h === undefined) throw new Error('boom');
      return h;
    },
    saveHash: async () => {},
    fileSizeFor: async (assetId) => sizes[assetId] ?? 0,
    saveFileSize: async () => {},
    saveMark: async (id, dup, of) => {
      marks.push([id, dup, of]);
    },
  };
  return { deps, marks };
}

describe('backfillAndMarkDuplicates', () => {
  it('hashes missing rows, fills sizes, and marks the later look-alike', async () => {
    const { deps, marks } = fakeDeps(
      [row('a', 1), row('b', 2), row('c', 3)],
      {
        'thumbs/a.jpg': 'ffffffffffffffff',
        'thumbs/b.jpg': 'fffffffffffffffe',
        'thumbs/c.jpg': '0000000000000000',
      },
      { 'asset-a': 1000, 'asset-b': 2000 }
    );
    const result = await backfillAndMarkDuplicates(deps);
    expect(result).toEqual({ hashed: 3, sized: 2, marked: 1 });
    expect(marks).toEqual([['b', true, ['a']]]);
  });

  it('a failing hash never breaks the pass and leaves the row unmarked', async () => {
    const { deps, marks } = fakeDeps([row('a', 1), row('b', 2)], {
      'thumbs/a.jpg': 'ffffffffffffffff',
    });
    const result = await backfillAndMarkDuplicates(deps);
    expect(result.hashed).toBe(1);
    expect(marks).toEqual([]);
  });

  it('only writes marks that changed (idempotent)', async () => {
    const rows = [
      row('a', 1, { dHash: 'ffffffffffffffff' }),
      row('b', 2, { dHash: 'ffffffffffffffff', isDuplicate: true, duplicateOf: ['a'] }),
    ];
    const { deps, marks } = fakeDeps(rows, {});
    const result = await backfillAndMarkDuplicates(deps);
    expect(result.marked).toBe(0);
    expect(marks).toEqual([]);
  });

  it('clears a stale duplicate mark', async () => {
    const rows = [
      row('a', 1, { dHash: 'ffffffffffffffff' }),
      row('b', 2, { dHash: '0000000000000000', isDuplicate: true, duplicateOf: ['a'] }),
    ];
    const { deps, marks } = fakeDeps(rows, {});
    await backfillAndMarkDuplicates(deps);
    expect(marks).toEqual([['b', false, []]]);
  });
});
