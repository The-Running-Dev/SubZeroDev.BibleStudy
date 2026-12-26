import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loadCompareChoice, pairVerses, saveCompareChoice } from '../../src/client/compare.ts';
import type { ChapterView } from '../../src/shared/api.ts';

const chapter = (verses: [number, string][]): ChapterView => ({
  translationId: 'BSB',
  bookId: 'ROM',
  chapter: 16,
  verseCount: verses.length,
  contentSha256: '',
  verses: verses.map(([number, text]) => ({ number, text })),
  headings: [],
  footnotes: [],
});

describe('comparing translations (S22)', () => {
  test('S22.4 one row per verse number in either chapter, ascending; a missing side is null', () => {
    const rows = pairVerses(chapter([[1, 'a1'], [2, 'a2'], [4, 'a4']]), chapter([[1, 'b1'], [3, 'b3'], [4, 'b4']]));
    assert.deepEqual(rows, [
      { number: 1, first: 'a1', second: 'b1' },
      { number: 2, first: 'a2', second: null },
      { number: 3, first: null, second: 'b3' },
      { number: 4, first: 'a4', second: 'b4' },
    ]);
  });

  test('S22.1 the choice is kept per account, and off is stored as nothing', () => {
    const items = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => items.set(k, v), removeItem: (k: string) => items.delete(k) },
    });
    saveCompareChoice('one', 'CSB');
    assert.equal(loadCompareChoice('one'), 'CSB');
    assert.equal(loadCompareChoice('two'), null);
    saveCompareChoice('one', null);
    assert.equal(items.size, 0);
    items.set('bible-study.compare.one', 'KJV');
    assert.equal(loadCompareChoice('one'), null);
  });
});
