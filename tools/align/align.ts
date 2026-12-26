// Measures verse timing for recordings and writes one TimingFile each. Runs on the owner's PC, never in the app.
//   node tools/align/align.ts ROM:1 --narrators souer,hays [--out data/timings] [--python python]
import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { createAoLabSource } from '../../src/server/content/aolab.ts';
import { parseAudioScope } from '../../src/server/content/narration.ts';
import { contentHash, normalizeChapter, serializeContent } from '../../src/server/content/normalize.ts';
import { plainText, servedContent } from '../../src/server/content/text.ts';
import { deriveStarts, type TimingFile } from '../../src/server/content/timing.ts';
import { sha256Hex } from '../../src/server/platform/secrets.ts';
import { byNumber, matchVerses, type TranscriptWord } from './match.ts';

// Smallest first: of two starts that agree, the larger model's is used.
const models: [string, string, string] = ['base.en', 'small.en', 'medium.en'];

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { narrators: { type: 'string', default: 'souer,hays' }, out: { type: 'string', default: 'timings' }, python: { type: 'string', default: 'python' } },
});
if (positionals.length !== 1) throw new Error('usage: node tools/align/align.ts BOOK[:N[-M]] [--narrators a,b] [--out folder] [--python path]');

const { bookId, chapters } = parseAudioScope(positionals[0]);
const source = createAoLabSource({ baseUrl: process.env.AOLAB_BASE_URL ?? 'https://bible.helloao.org' });
await mkdir(values.out, { recursive: true });

async function previous(path: string): Promise<TimingFile | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as TimingFile;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

for (const chapter of chapters) {
  const raw = await source.chapter('BSB', bookId, chapter);
  // The same normalization as the text import, so the hash is the one the server stores (I-10).
  const content = servedContent(plainText(normalizeChapter(raw)));
  const contentSha256 = contentHash(serializeContent(content));
  for (const narratorId of values.narrators.split(',')) {
    const link = raw.thisChapterAudioLinks?.[narratorId];
    if (!link) throw new Error(`the source has no ${narratorId} recording of ${bookId} ${chapter}`);
    const { bytes } = await source.audio(link);
    const mediaSha256 = sha256Hex(bytes);
    const out = join(values.out, `${mediaSha256}.json`);
    const old = await previous(out);
    // A long run that was interrupted carries on where it stopped.
    if (old?.contentSha256 === contentSha256 && old.tool.models.join() === models.join()) continue;
    const audioPath = join(tmpdir(), `${mediaSha256}.mp3`);
    await writeFile(audioPath, bytes);
    let heard: { version: string; transcripts: TranscriptWord[][] };
    try {
      const script = fileURLToPath(new URL('transcribe.py', import.meta.url));
      const { stdout } = await promisify(execFile)(values.python, [script, audioPath, ...models], { maxBuffer: 64 * 1024 * 1024 });
      heard = JSON.parse(stdout);
    } finally {
      await rm(audioPath, { force: true });
    }
    const [base, small, medium] = heard.transcripts.map((t) => matchVerses(content.verses.map((v) => v.text), t));
    const numbers = content.verses.map((v) => v.number);
    const file: TimingFile = {
      version: 1,
      mediaSha256,
      contentSha256,
      bookId,
      chapter,
      narratorId,
      // The server counts a chapter's verses by its last verse number.
      verseCount: numbers[numbers.length - 1],
      tool: { name: 'faster-whisper', version: heard.version, models },
      wordMatch: [base.wordMatch, small.wordMatch, medium.wordMatch],
      modelStarts: [byNumber(numbers, base.starts), byNumber(numbers, small.starts), byNumber(numbers, medium.starts)],
      overrides: old?.contentSha256 === contentSha256 ? old.overrides : {},
    };
    await writeFile(out, `${JSON.stringify(file, null, 1)}\n`);
    const derived = deriveStarts(file);
    const needs = 'missing' in derived ? `no agreed start for verse ${derived.missing.join(', ')}` : 'every verse has a start';
    console.log(`${bookId} ${chapter} ${narratorId}: word match ${file.wordMatch.map((m) => m.toFixed(3)).join(' / ')}, ${needs} -> ${out}`);
  }
}
