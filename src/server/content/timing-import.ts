import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { bookById } from '../../shared/books.ts';
import type { Clock } from '../platform/clock.ts';
import { withTransaction, type Db } from '../platform/db.ts';
import { uuidv7 } from '../platform/ids.ts';
import { log } from '../platform/log.ts';
import { sha256Hex } from '../platform/secrets.ts';
import { servedTiming, validateTiming } from './narration.ts';
import { deriveStarts, type TimingFile } from './timing.ts';

// Applying timing files, and reporting what each recording has (S21).

export const minWordMatch = 0.95;

export type TimingFileResult =
  | { file: string; fileSha256: string; status: 'applied' | 'unchanged'; recordingId: string; overridden: number[] }
  | { file: string; fileSha256: string; status: 'refused'; reason: string };

export interface TimingImportSummary {
  manifestId: string;
  status: 'succeeded' | 'partial' | 'failed';
  items: TimingFileResult[];
}

// A file that changes nothing, with why.
class Refusal extends Error {}
const refuse = (reason: string): never => {
  throw new Refusal(reason);
};

const isHash = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const isSeconds = (value: unknown) => typeof value === 'number' && Number.isFinite(value);

export function parseTimingFile(text: string): TimingFile {
  let value: TimingFile;
  try {
    value = JSON.parse(text) as TimingFile;
  } catch {
    return refuse('not JSON');
  }
  if (!value || typeof value !== 'object' || value.version !== 1) refuse('not a version 1 timing file');
  if (!isHash(value.mediaSha256) || !isHash(value.contentSha256)) refuse('mediaSha256 and contentSha256 must be SHA-256 hashes');
  if (typeof value.bookId !== 'string' || typeof value.narratorId !== 'string' || !Number.isInteger(value.chapter)) refuse('no book, chapter or narrator');
  const count = value.verseCount;
  if (!Number.isInteger(count) || count < 1 || count > 200) refuse('verseCount is not a verse count');
  const models = value.modelStarts;
  if (
    !Array.isArray(models) ||
    models.length !== 3 ||
    !models.every((m) => Array.isArray(m) && m.length === count && m.every((s) => s === null || isSeconds(s)))
  ) {
    refuse(`modelStarts must be three lists of ${count} seconds or nulls`);
  }
  if (!Array.isArray(value.wordMatch) || value.wordMatch.length !== 3 || !value.wordMatch.every(isSeconds)) refuse('wordMatch must be three numbers');
  const overrides = value.overrides;
  if (!overrides || typeof overrides !== 'object') refuse('no overrides object');
  for (const [verse, seconds] of Object.entries(overrides)) {
    const number = Number(verse);
    if (!/^[1-9]\d*$/.test(verse) || number > count || !isSeconds(seconds)) refuse(`override ${verse} is not a verse and a time`);
  }
  return value;
}

interface RecordingRow {
  id: string;
  duration_seconds: number;
  timing: number[] | null;
  timing_status: string;
  timing_content_sha256: string | null;
  applied_file_sha256: string | null;
}

async function applyFile(deps: { db: Db; clock: Clock }, manifestId: string, name: string, text: string, fileSha256: string): Promise<TimingFileResult> {
  const file = parseTimingFile(text);
  // A start needs two models, so two of the three must have followed the chapter.
  const second = [...file.wordMatch].sort((a, b) => b - a)[1];
  if (second < minWordMatch) refuse(`word match ${second.toFixed(3)} is under ${minWordMatch} for two of the models`);

  return withTransaction(deps.db, async (tx) => {
    // Chapter first, then recording: an audio import and a text import take the same locks (I-29).
    const key = [file.bookId, file.chapter];
    const chapter = await tx.query<{ content_sha256: string; verse_count: number }>(
      `SELECT content_sha256, verse_count FROM chapters WHERE translation_id = 'BSB' AND book_id = $1 AND chapter = $2 FOR UPDATE`,
      key,
    );
    const found = await tx.query<RecordingRow>(
      `SELECT r.id, r.duration_seconds, r.timing, r.timing_status, r.timing_content_sha256, a.file_sha256 AS applied_file_sha256
       FROM recordings r LEFT JOIN timing_applications a ON a.id = r.timing_application_id
       WHERE r.translation_id = 'BSB' AND r.book_id = $1 AND r.chapter = $2 AND r.narrator_id = $3 AND r.media_sha256 = $4 FOR UPDATE OF r`,
      [...key, file.narratorId, file.mediaSha256],
    );
    const stored = chapter.rows[0];
    const recording = found.rows[0];
    if (!stored || !recording) refuse(`no stored ${file.bookId} ${file.chapter} ${file.narratorId} recording has this audio; import it with --audio`);
    if (stored.content_sha256 !== file.contentSha256) refuse('the chapter text differs from the text that was measured');
    if (stored.verse_count !== file.verseCount) refuse(`verse count ${file.verseCount} ≠ ${stored.verse_count}`);
    const derived = deriveStarts(file);
    if ('missing' in derived) return refuse(`no agreed start for verse ${derived.missing.join(', ')}`);
    const timing = validateTiming(derived.starts, stored.verse_count, recording.duration_seconds);
    if (timing.status !== 'verified') return refuse(timing.reason);

    const result = { file: name, fileSha256, recordingId: recording.id, overridden: Object.keys(file.overrides).map(Number).sort((a, b) => a - b) };
    if (
      recording.applied_file_sha256 === fileSha256 &&
      recording.timing_status === 'verified' &&
      recording.timing_content_sha256 === file.contentSha256 &&
      JSON.stringify(recording.timing) === JSON.stringify(timing.starts)
    ) {
      return { ...result, status: 'unchanged' as const };
    }
    const now = deps.clock.now();
    const applicationId = uuidv7(now.getTime());
    const starts = JSON.stringify(timing.starts);
    await tx.query(
      `INSERT INTO timing_applications (id, manifest_id, recording_id, media_sha256, content_sha256, file_sha256, file, starts, applied_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [applicationId, manifestId, recording.id, file.mediaSha256, file.contentSha256, fileSha256, text, starts, now],
    );
    await tx.query(
      `UPDATE recordings SET timing = $2, timing_status = 'verified', timing_reason = NULL, timing_content_sha256 = $3,
         timing_origin = 'measured', timing_application_id = $4 WHERE id = $1`,
      [recording.id, starts, file.contentSha256, applicationId],
    );
    return { ...result, status: 'applied' as const };
  });
}

// Applies every .json file in `folder`, each whole or not at all (I-30), and writes one ImportManifest.
export async function importTimings(deps: { db: Db; clock: Clock }, folder: string): Promise<TimingImportSummary> {
  const { db, clock } = deps;
  const names = (await readdir(folder)).filter((n) => n.endsWith('.json')).sort();
  if (!names.length) throw new Error(`${folder} holds no timing files`);
  const manifestId = uuidv7(clock.now().getTime());
  await db.query(`INSERT INTO import_manifests (id, started_at, scope, source_versions, items, status) VALUES ($1, $2, $3, '{}', '[]', 'running')`, [
    manifestId,
    clock.now(),
    JSON.stringify({ kind: 'timing', folder }),
  ]);
  const items: TimingFileResult[] = [];
  const finish = (status: TimingImportSummary['status']) =>
    db.query(`UPDATE import_manifests SET finished_at = $2, items = $3, status = $4 WHERE id = $1`, [manifestId, clock.now(), JSON.stringify(items), status]);
  try {
    for (const name of names) {
      let fileSha256 = '';
      try {
        const text = await readFile(join(folder, name), 'utf8').catch((error) => refuse((error as Error).message));
        fileSha256 = sha256Hex(text);
        items.push(await applyFile(deps, manifestId, name, text, fileSha256));
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        log('warn', 'timing file refused', { file: name, reason: error.message });
        items.push({ file: name, fileSha256, status: 'refused', reason: error.message });
      }
    }
  } catch (error) {
    await finish('failed').catch(() => undefined);
    throw error;
  }
  const refused = items.filter((i) => i.status === 'refused').length;
  const status = refused === 0 ? 'succeeded' : refused === items.length ? 'failed' : 'partial';
  await finish(status);
  return { manifestId, status, items };
}

export interface TimingReportLine {
  bookId: string;
  chapter: number;
  narratorId: string;
  status: 'verified' | 'absent' | 'rejected' | 'not_imported';
  reason: string | null;
  origin: 'source' | 'measured' | null;
  fileSha256: string | null;
  overridden: number[];
}

// What each recording in scope serves right now. Writes nothing.
export async function timingReport(db: Db, scope: { bookId: string; chapters: number[] }, narrators: string[]): Promise<TimingReportLine[]> {
  if (!bookById(scope.bookId)) throw new Error(`${scope.bookId} is not a book`);
  const rows = await db.query<{
    chapter: number;
    narrator_id: string;
    timing: number[] | null;
    timing_status: 'verified' | 'absent' | 'rejected';
    timing_reason: string | null;
    timing_content_sha256: string | null;
    chapter_sha256: string;
    timing_origin: 'source' | 'measured' | null;
    file_sha256: string | null;
    file: string | null;
  }>(
    `SELECT r.chapter, r.narrator_id, r.timing, r.timing_status, r.timing_reason, r.timing_content_sha256, c.content_sha256 AS chapter_sha256,
       r.timing_origin, a.file_sha256, a.file
     FROM recordings r
     JOIN chapters c ON c.translation_id = r.translation_id AND c.book_id = r.book_id AND c.chapter = r.chapter
     LEFT JOIN timing_applications a ON a.id = r.timing_application_id
     WHERE r.translation_id = 'BSB' AND r.book_id = $1`,
    [scope.bookId],
  );
  return scope.chapters.flatMap((chapter) =>
    narrators.map((narratorId): TimingReportLine => {
      const row = rows.rows.find((r) => r.chapter === chapter && r.narrator_id === narratorId);
      const base = { bookId: scope.bookId, chapter, narratorId };
      if (!row) return { ...base, status: 'not_imported', reason: 'no recording is stored', origin: null, fileSha256: null, overridden: [] };
      const served = servedTiming(row);
      return {
        ...base,
        status: served.status,
        reason: served.status === 'verified' ? null : served.reason,
        origin: row.timing_origin,
        fileSha256: row.file_sha256,
        overridden: row.file ? Object.keys((JSON.parse(row.file) as TimingFile).overrides).map(Number) : [],
      };
    }),
  );
}
