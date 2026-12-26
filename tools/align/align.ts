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
import { matchVerses, type TranscriptWord } from './match.ts';

const models: [string, string] = ['base.en', 'small.en'];

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { narrators: { type: 'string', default: 'souer,hays' }, out: { type: 'string', default: 'data/timings' }, python: { type: 'string', default: 'python' } },
});
if (positionals.length !== 1) throw new Error('usage: node tools/align/align.ts BOOK[:N[-M]] [--narrators a,b] [--out folder] [--python path]');

const { bookId, chapters } = parseAudioScope(positionals[0]);
const source = createAoLabSource({ baseUrl: process.env.AOLAB_BASE_URL ?? 'https://bible.helloao.org' });
await mkdir(values.out, { recursive: true });

// Overrides are the owner's work: a re-run keeps those for the same audio and text.
async function overridesIn(path: string, contentSha256: string): Promise<Record<string, number>> {
  try {
    const old = JSON.parse(await readFile(path, 'utf8')) as TimingFile;
    return old.contentSha256 === contentSha256 ? old.overrides : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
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
    const [base, small] = heard.transcripts.map((t) => matchVerses(content.verses.map((v) => v.text), t));
    const out = join(values.out, `${mediaSha256}.json`);
    const file: TimingFile = {
      version: 1,
      mediaSha256,
      contentSha256,
      bookId,
      chapter,
      narratorId,
      verseCount: content.verses.length,
      tool: { name: 'faster-whisper', version: heard.version, models },
      wordMatch: [base.wordMatch, small.wordMatch],
      modelStarts: [base.starts, small.starts],
      overrides: await overridesIn(out, contentSha256),
    };
    await writeFile(out, `${JSON.stringify(file, null, 1)}\n`);
    const derived = deriveStarts(file);
    const needs = 'missing' in derived ? `needs an override for verse ${derived.missing.join(', ')}` : 'every verse has a start';
    console.log(`${bookId} ${chapter} ${narratorId}: word match ${file.wordMatch.map((m) => m.toFixed(3)).join(' / ')}, ${needs} -> ${out}`);
  }
}
