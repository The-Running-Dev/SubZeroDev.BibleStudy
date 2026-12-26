import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveStarts, type TimingFile } from '../../src/server/content/timing.ts';
import { matchVerses, tokens } from '../../tools/align/match.ts';

const verses = ['Paul, a servant of Christ Jesus,', 'the gospel He promised beforehand', 'regarding His Son, non-Greeks'];
const heard = (text: string) => text.split(' ').map((word, i) => ({ word, start: i }));

test('a verse starts at the first of its two opening words', () => {
  const result = matchVerses(verses, heard('Romans one. Paul a servant of Christ Jesus the gospel he promised beforehand regarding his son non Greeks'));
  assert.deepEqual(result, { starts: [2, 8, 13], wordMatch: 1 });
});

test('a verse whose opening was missed has no start, however many later words match', () => {
  const result = matchVerses(verses, heard('Paul a servant of Christ Jesus he promised beforehand regarding the his son non Greeks'));
  assert.deepEqual(result.starts, [0, null, null]);
  assert.ok(result.wordMatch > 0.8);
});

test('tokens ignore case, punctuation and apostrophes, and split hyphens', () => {
  assert.deepEqual(tokens('God’s “non-Greeks,” God—'), ['gods', 'non', 'greeks', 'god']);
});

function file(a: (number | null)[], b: (number | null)[], c: (number | null)[], overrides: Record<string, number> = {}): TimingFile {
  return {
    version: 1,
    mediaSha256: 'a',
    contentSha256: 'c',
    bookId: 'ROM',
    chapter: 1,
    narratorId: 'souer',
    verseCount: a.length,
    tool: { name: 'faster-whisper', version: '1.2.1', models: ['base.en', 'small.en', 'medium.en'] },
    wordMatch: [1, 1, 1],
    modelStarts: [a, b, c],
    overrides,
  };
}

test('a start is the one at least two models agree on within 1 s', () => {
  // Three found: the median. Two found: the larger model's. An override wins.
  assert.deepEqual(deriveStarts(file([1, 5, null, null], [1.4, 6, 9, null], [3, 9, 9.5, null], { 2: 5.5, 4: 12 })), { starts: [1.4, 5.5, 9.5, 12] });
  assert.deepEqual(deriveStarts(file([1, 5, null], [3, 6.01, null], [5, null, 9])), { missing: [1, 2, 3] });
  // Missed by every model: no start (S21.2).
  const missed = matchVerses(verses, heard('Paul a servant of Christ Jesus regarding his son non Greeks')).starts;
  assert.deepEqual(deriveStarts(file(missed, missed, missed)), { missing: [2] });
});
