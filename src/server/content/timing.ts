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
  tool: { name: 'faster-whisper'; version: string; models: [string, string, string] };
  // Share of the chapter's words each model matched, 0..1.
  wordMatch: [number, number, number];
  // Null unless the verse's first two words matched.
  modelStarts: [(number | null)[], (number | null)[], (number | null)[]];
  // Verse number to seconds, written by hand. Normally empty.
  overrides: Record<string, number>;
}

export const maxModelGapSeconds = 1;

// The start at least two of the models agree on: the median of three, or the larger model's of two.
function agreed(found: number[]): number | null {
  if (found.length === 2) return Math.abs(found[0] - found[1]) <= maxModelGapSeconds ? found[1] : null;
  if (found.length !== 3) return null;
  const [low, middle, high] = [...found].sort((a, b) => a - b);
  return middle - low <= maxModelGapSeconds || high - middle <= maxModelGapSeconds ? middle : null;
}

// pure. The only way a file becomes verse starts (I-30); `missing` lists the verses with no agreed start.
export function deriveStarts(file: TimingFile): { starts: number[] } | { missing: number[] } {
  const starts: number[] = [];
  const missing: number[] = [];
  for (let i = 0; i < file.verseCount; i++) {
    const start = file.overrides[String(i + 1)] ?? agreed(file.modelStarts.map((m) => m[i]).filter((v): v is number => v !== null));
    if (start === null) missing.push(i + 1);
    else starts.push(start);
  }
  return missing.length ? { missing } : { starts };
}
