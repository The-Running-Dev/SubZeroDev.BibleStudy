-- Verse timing we measure ourselves (S21). Every stored timing names the chapter text it was measured against, and a
-- study session plays by a pinned copy of it (I-32).

-- Append-only: one row per recording changed from a timing file, holding the whole file (I-31).
CREATE TABLE timing_applications (
  id uuid PRIMARY KEY,
  manifest_id uuid NOT NULL REFERENCES import_manifests (id),
  recording_id uuid NOT NULL REFERENCES recordings (id),
  media_sha256 text NOT NULL,
  content_sha256 text NOT NULL,
  file_sha256 text NOT NULL,
  file text NOT NULL,
  starts jsonb NOT NULL,
  applied_at timestamptz NOT NULL
);
CREATE INDEX timing_applications_recording ON timing_applications (recording_id);

ALTER TABLE recordings
  ADD COLUMN timing_content_sha256 text,
  ADD COLUMN timing_origin text CHECK (timing_origin IN ('source', 'measured')),
  ADD COLUMN timing_application_id uuid REFERENCES timing_applications (id);

UPDATE recordings r SET timing_content_sha256 = c.content_sha256, timing_origin = 'source'
FROM chapters c
WHERE r.timing IS NOT NULL AND c.translation_id = r.translation_id AND c.book_id = r.book_id AND c.chapter = r.chapter;

ALTER TABLE recordings
  ADD CHECK ((timing IS NULL) = (timing_content_sha256 IS NULL)),
  ADD CHECK ((timing_origin IS NOT DISTINCT FROM 'measured') = (timing_application_id IS NOT NULL));

ALTER TABLE study_sessions ADD COLUMN timing_pin jsonb;

UPDATE study_sessions s SET timing_pin = jsonb_build_object('mediaSha256', r.media_sha256, 'verseStarts', r.timing)
FROM recordings r
WHERE r.id = s.recording_id AND r.timing_status = 'verified' AND r.timing IS NOT NULL;
