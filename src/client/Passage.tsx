import { Fragment, useEffect } from 'react';
import type { ChapterView } from '../shared/api.ts';
import { pairVerses } from './compare.ts';
import { followVerse } from './follow.ts';

// With `second`, each verse is a row holding both translations; headings and footnotes stay the first one's.
// `onTap` makes each verse a button (the shared manual verse marker).
export function Passage(props: { chapter: ChapterView; second?: ChapterView; marked: (verse: number) => boolean; playing: number | null; onTap?: (verse: number) => void }) {
  const { chapter, second } = props;
  const { playing } = props;
  useEffect(() => {
    if (playing !== null) followVerse(playing);
  }, [playing]);
  const rows = second ? pairVerses(chapter, second) : chapter.verses.map((v) => ({ number: v.number, first: v.text, second: null }));
  return (
    <>
      {rows.map((verse) => (
        <Fragment key={verse.number}>
          {chapter.headings
            .filter((h) => h.beforeVerse === verse.number)
            .map((h, i) => (
              <h2 key={i} className="passage-heading">
                {h.text}
              </h2>
            ))}
          <p
            id={`v-${verse.number}`}
            className={['verse', second && 'compared', props.marked(verse.number) && 'marked', props.playing === verse.number && 'playing'].filter(Boolean).join(' ')}
            aria-current={props.marked(verse.number) ? 'true' : undefined}
            data-playing={props.playing === verse.number ? 'true' : undefined}
            role={props.onTap ? 'button' : undefined}
            tabIndex={props.onTap ? 0 : undefined}
            onClick={props.onTap ? () => props.onTap!(verse.number) : undefined}
            onKeyDown={props.onTap ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), props.onTap!(verse.number)) : undefined}
          >
            {second ? (
              <>
                <span className="compare-text">
                  <sup className="verse-number">{verse.number}</sup>
                  {verse.first ?? <em className="compare-gap">Not in {chapter.translationId}.</em>}
                </span>{' '}
                <span className="compare-text compare-second">
                  <span className="compare-label">{second.translationId}</span> {verse.second ?? <em className="compare-gap">Not in {second.translationId}.</em>}
                </span>
              </>
            ) : (
              <>
                <sup className="verse-number">{verse.number}</sup>
                {verse.first}
              </>
            )}
          </p>
        </Fragment>
      ))}
      {chapter.footnotes.length > 0 && (
        <aside className="footnotes" aria-label="Footnotes">
          {chapter.footnotes.map((note, i) => (
            <p key={i}>
              <a href={`#v-${note.verse}`}>{note.verse}</a> {note.text}
            </p>
          ))}
        </aside>
      )}
    </>
  );
}
