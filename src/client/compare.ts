import type { ChapterView, TranslationId, Uuid } from '../shared/api.ts';
import { isTranslationId } from '../shared/api.ts';

// Comparing two translations (S22): a member's own view. It is kept on this device, per account, and never sent.

export interface VersePair {
  number: number;
  first: string | null;
  second: string | null;
}

// One row per verse number in either chapter, ascending. A side that does not have the verse is null.
export function pairVerses(first: ChapterView, second: ChapterView): VersePair[] {
  const texts = (chapter: ChapterView) => new Map(chapter.verses.map((v) => [v.number, v.text]));
  const [a, b] = [texts(first), texts(second)];
  return [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x - y).map((number) => ({ number, first: a.get(number) ?? null, second: b.get(number) ?? null }));
}

const storageKey = (userId: Uuid) => `bible-study.compare.${userId}`;

export function loadCompareChoice(userId: Uuid): TranslationId | null {
  try {
    const value = localStorage.getItem(storageKey(userId));
    return isTranslationId(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveCompareChoice(userId: Uuid, choice: TranslationId | null): void {
  try {
    if (choice) localStorage.setItem(storageKey(userId), choice);
    else localStorage.removeItem(storageKey(userId));
  } catch {
    // Storage blocked: the choice lasts until the page is reloaded.
  }
}
