import { useEffect, useState } from 'react';
import type { ChapterView, TranslationId, TranslationView, Uuid } from '../shared/api.ts';
import { ApiFailure, api, messageFor, unreachable } from './api.ts';
import { loadCompareChoice, saveCompareChoice } from './compare.ts';
import { offlineChapter } from './offline.ts';

// The second translation beside the shown chapter. `missing` says why the first is shown alone.
export type Compared =
  | { state: 'loading' }
  | { state: 'ready'; chapter: ChapterView; translation: TranslationView | null }
  | { state: 'missing'; message: string };

export function useCompareChoice(userId: Uuid): [TranslationId | null, (choice: TranslationId | null) => void] {
  const [choice, setChoice] = useState(() => loadCompareChoice(userId));
  return [
    choice,
    (next) => {
      saveCompareChoice(userId, next);
      setChoice(next);
    },
  ];
}

// The same chapter in `choice`: from the server, or from this account's download when the server cannot be reached.
// Null when there is nothing to compare: no chapter, no choice, or the choice is the translation already shown.
export function useCompared(userId: Uuid, first: ChapterView | null, choice: TranslationId | null): Compared | null {
  const [loaded, setLoaded] = useState<{ key: string; compared: Compared } | null>(null);
  const wanted = first && choice && choice !== first.translationId ? { translationId: choice, bookId: first.bookId, chapter: first.chapter } : null;
  const key = wanted ? `${wanted.translationId} ${wanted.bookId} ${wanted.chapter}` : null;

  useEffect(() => {
    if (!wanted || !key) return;
    const { translationId, bookId, chapter } = wanted;
    let current = true;
    const done = (compared: Compared) => current && setLoaded({ key, compared });
    api
      .chapter(translationId, bookId, chapter)
      .then((c) => done({ state: 'ready', chapter: c, translation: null }))
      .catch(async (error) => {
        if (!unreachable(error)) return done({ state: 'missing', message: `${translationId} is not shown: ${messageFor(error)}` });
        const device = await offlineChapter(userId, wanted).catch(() => null);
        if (device === 'expired') return done({ state: 'missing', message: `${translationId} is not shown: its download of this chapter has expired.` });
        if (device) {
          // Only the text is compared.
          if (device.audioUrl) URL.revokeObjectURL(device.audioUrl);
          return done({ state: 'ready', chapter: device.chapter, translation: device.translation });
        }
        const why = error instanceof ApiFailure ? messageFor(error) : 'this chapter is not downloaded in it, so it needs a connection.';
        done({ state: 'missing', message: `${translationId} is not shown: ${why}` });
      });
    return () => {
      current = false;
    };
  }, [userId, key]);

  if (!key) return null;
  return loaded?.key === key ? loaded.compared : { state: 'loading' };
}

// "Off", then every translation but the one shown.
export function CompareSelect(props: { shown: TranslationId; choice: TranslationId | null; translations: TranslationId[]; onChoose: (choice: TranslationId | null) => void }) {
  const { shown, choice } = props;
  const options = [...new Set([...props.translations, ...(choice ? [choice] : [])])].filter((id) => id !== shown);
  return (
    <select aria-label="Compare with" value={choice && choice !== shown ? choice : ''} onChange={(e) => props.onChoose((e.target.value || null) as TranslationId | null)}>
      <option value="">Compare with: off</option>
      {options.map((id) => (
        <option key={id} value={id}>
          Compare with {id}
        </option>
      ))}
    </select>
  );
}
