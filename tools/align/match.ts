// Matches a chapter's words against a transcript, to find where each verse's first word is spoken.

export interface TranscriptWord {
  word: string;
  start: number;
}

export function tokens(text: string): string[] {
  return (
    text
      .normalize('NFKD')
      .toLowerCase()
      .replace(/['’]/g, '')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

// For each chapter word, the transcript word it matches, along a longest common subsequence.
function commonSubsequence(a: string[], b: string[]): (number | null)[] {
  const width = b.length + 1;
  const length = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      length[i * width + j] =
        a[i] === b[j] ? length[(i + 1) * width + j + 1] + 1 : Math.max(length[(i + 1) * width + j], length[i * width + j + 1]);
    }
  }
  const match: (number | null)[] = a.map(() => null);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j] && length[i * width + j] === length[(i + 1) * width + j + 1] + 1) {
      match[i++] = j++;
    } else if (length[(i + 1) * width + j] >= length[i * width + j + 1]) i++;
    else j++;
  }
  return match;
}

export interface VerseMatch {
  // One per verse; null unless its first two words matched two adjacent transcript words.
  starts: (number | null)[];
  // Share of the chapter's words that matched, 0..1.
  wordMatch: number;
}

export function matchVerses(verses: string[], transcript: TranscriptWord[]): VerseMatch {
  const chapter = verses.map(tokens);
  const words = chapter.flat();
  // A transcript word such as "non-Greeks" splits into tokens that keep its start.
  const heard = transcript.flatMap((w) => tokens(w.word).map((token) => ({ token, start: w.start })));
  const match = commonSubsequence(
    words,
    heard.map((h) => h.token),
  );

  let at = 0;
  const starts = chapter.map((verse) => {
    const i = at;
    at += verse.length;
    const first = match[i] ?? null;
    if (verse.length === 0 || first === null) return null;
    if (verse.length > 1 && match[i + 1] !== first + 1) return null;
    return heard[first].start;
  });
  return { starts, wordMatch: words.length ? match.filter((m) => m !== null).length / words.length : 0 };
}
