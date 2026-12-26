// import-content --translation BSB [--books ROM,1CO] [--audio ROM:1-16] [--narrators souer,hays]
// import-content --translation CSB --from /bibles/CSB [--books ROM,1CO]
// import-content --translation ESV --from /bibles/ESV [--books MAT]
// Run inside the app container (or locally with DATABASE_URL set). Prints the manifest summary.
// --audio alone imports recordings only (their chapters' text must already be imported);
// with --books, or with neither flag, the text is imported first.
//   import-content --timings /app/timings
//   import-content --timing-report ROM:1-16 [--narrators souer,hays]
// --timings applies the timing files tools/align wrote; --timing-report lists what each recording serves and exits
// non-zero unless all are verified. Each runs alone.
// CSB is read from the owner's folder of NN-Book.xml files; imported text is kept (ADR-0008).
import { parseArgs } from 'node:util';
import { contentSettings } from '../platform/config.ts';
import { systemClock } from '../platform/clock.ts';
import { createPool } from '../platform/db.ts';
import { createAoLabSource } from './aolab.ts';
import { createCsbFileSource } from './csb-files.ts';
import { createEsvFileSource } from './esv-files.ts';
import { importText, runImport, type ImportManifestSummary } from './import.ts';
import { importAudio, narratorsFor, parseAudioScope } from './narration.ts';
import { importTimings, timingReport } from './timing-import.ts';

const { values } = parseArgs({
  options: {
    translation: { type: 'string' },
    from: { type: 'string' },
    books: { type: 'string' },
    audio: { type: 'string' },
    narrators: { type: 'string' },
    timings: { type: 'string' },
    'timing-report': { type: 'string' },
  },
});
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
const usage = (message: string): never => {
  console.error(message);
  process.exit(1);
};
const list = (raw: string | undefined) => raw?.split(',').map((item) => item.trim()).filter(Boolean);

if (values.timings !== undefined || values['timing-report'] !== undefined) {
  const report = values['timing-report'];
  const others = [values.translation, values.from, values.books, values.audio];
  if (others.some((v) => v !== undefined) || (values.timings !== undefined && (report !== undefined || values.narrators !== undefined))) {
    usage('--timings and --timing-report each run alone (--timing-report takes --narrators)');
  }
  const pool = createPool(url);
  try {
    if (values.timings !== undefined) {
      const summary = await importTimings({ db: pool, clock: systemClock }, values.timings);
      for (const item of summary.items) console.log(JSON.stringify(item));
      console.log(JSON.stringify({ kind: 'timing', manifestId: summary.manifestId, status: summary.status }));
      process.exitCode = summary.status === 'succeeded' ? 0 : 2;
    } else {
      const narrators = await narratorsFor(pool, 'BSB', list(values.narrators));
      const lines = await timingReport(pool, parseAudioScope(report!), narrators);
      for (const line of lines) console.log(JSON.stringify(line));
      process.exitCode = lines.every((l) => l.status === 'verified') ? 0 : 2;
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
  process.exit();
}

if (values.translation !== 'BSB' && values.translation !== 'CSB' && values.translation !== 'ESV') usage('--translation must be BSB, CSB or ESV');
if (values.translation === 'CSB' && !values.from) usage('--translation CSB needs --from <folder of NN-Book.xml files>');
if (values.translation === 'ESV' && !values.from) usage('--translation ESV needs --from <folder of NN-Book/NNN.json files>');
if (values.translation !== 'BSB' && (values.audio !== undefined || values.narrators !== undefined)) usage(`${values.translation} has no recordings; --audio and --narrators are BSB only`);
if (values.translation === 'BSB' && values.from !== undefined) usage('--from is for CSB or ESV; BSB is imported from AO Lab');

let audioScopes: ReturnType<typeof parseAudioScope>[] = [];
try {
  audioScopes = (list(values.audio) ?? []).map(parseAudioScope);
  if (values.audio !== undefined && audioScopes.length === 0) throw new Error('--audio lists no chapters, e.g. --audio ROM:1-16');
  if (values.narrators !== undefined && values.audio === undefined) throw new Error('--narrators needs --audio');
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const { mediaDir, aolabBaseUrl } = contentSettings();
const pool = createPool(url);
try {
  const source = createAoLabSource({ baseUrl: aolabBaseUrl });
  let ok = true;
  if (values.books !== undefined || values.audio === undefined) {
    const books = list(values.books);
    if (books && books.length === 0) throw new Error('--books lists no books; omit it to import every book');
    const summary: ImportManifestSummary =
      values.translation === 'CSB' || values.translation === 'ESV'
        ? await importText({ db: pool, clock: systemClock, text: values.translation === 'ESV' ? createEsvFileSource(values.from!) : createCsbFileSource(values.from!) }, { translationId: values.translation, books })
        : await runImport({ db: pool, clock: systemClock, source }, { translationId: 'BSB', books });
    console.log(JSON.stringify({ kind: 'text', manifestId: summary.manifestId, status: summary.status, sourceSha256: summary.sourceSha256, counts: summary.counts }));
    for (const item of summary.items) if (item.status === 'failed') console.error(`failed ${item.bookId} ${item.chapter}: ${'reason' in item ? item.reason : ''}`);
    ok = summary.status === 'succeeded';
  }
  const narrators = audioScopes.length ? await narratorsFor(pool, 'BSB', list(values.narrators)) : [];
  for (const scope of audioScopes) {
    const summary = await importAudio({ db: pool, clock: systemClock, source, mediaDir }, { translationId: 'BSB', ...scope, narrators });
    console.log(JSON.stringify({ kind: 'audio', bookId: scope.bookId, manifestId: summary.manifestId, status: summary.status, counts: summary.counts }));
    for (const item of summary.items) {
      if (item.status === 'failed') console.error(`failed ${item.bookId} ${item.chapter} ${item.narratorId}: ${item.reason}`);
      else if (item.timingStatus !== 'verified') console.error(`no verse following for ${item.bookId} ${item.chapter} ${item.narratorId}: ${item.timingReason}`);
    }
    ok &&= summary.status === 'succeeded';
  }
  process.exitCode = ok ? 0 : 2;
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
