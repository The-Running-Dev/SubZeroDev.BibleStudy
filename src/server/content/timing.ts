import type { BookId } from '../../shared/api.ts';

// Verse timing we measure ourselves (S21). tools/align writes a TimingFile; the importer derives the starts.

export interface TimingFile {
  version: 1;
  mediaSha256: string;
  contentSha256: string;
  bookId: BookId;
  chapter: number;
  narratorId: string;
  verseCount: number;
  tool: { name: 'faster-whisper'; version: string; models: [string, string] };
  // Share of the chapter's words each model matched, 0..1.
  wordMatch: [number, number];
  // Null unless the verse's first two words matched.
  modelStarts: [(number | null)[], (number | null)[]];
  // Verse number to seconds, written by the owner.
  overrides: Record<string, number>;
}

export const maxModelGapSeconds = 1;

// pure. The only way a file becomes verse starts (I-30); `missing` lists the verses that need an override.
export function deriveStarts(file: TimingFile): { starts: number[] } | { missing: number[] } {
  const starts: number[] = [];
  const missing: number[] = [];
  for (let i = 0; i < file.verseCount; i++) {
    const override = file.overrides[String(i + 1)];
    const first = file.modelStarts[0][i];
    const second = file.modelStarts[1][i];
    if (override !== undefined) starts.push(override);
    else if (first !== null && second !== null && Math.abs(first - second) <= maxModelGapSeconds) starts.push(second);
    else missing.push(i + 1);
  }
  return missing.length ? { missing } : { starts };
}
