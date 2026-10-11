-- Up Migration
-- Sous-titres saisis ou corrigés par le candidat (CDC §6.3 « sous-titres automatiques à prévoir en évolution ;
-- saisie manuelle ou correction souhaitable »). Une langue (français ou arabe), 1 à 200 phrases horodatées ;
-- règles détaillées (ordre, durées, longueur) contrôlées par l'API. Figés avec la vidéo dans une candidature.
ALTER TABLE video_cvs
  ADD COLUMN subtitles jsonb,
  ADD CONSTRAINT video_cvs_subtitles_check CHECK (
    subtitles IS NULL
    OR (jsonb_typeof(subtitles) = 'object'
      AND subtitles ->> 'language' IN ('fr', 'ar')
      AND jsonb_typeof(subtitles -> 'cues') = 'array'
      AND jsonb_array_length(subtitles -> 'cues') BETWEEN 1 AND 200)
  );
ALTER TABLE applications
  ADD COLUMN subtitles jsonb,
  ADD CONSTRAINT applications_subtitles_check CHECK (
    subtitles IS NULL
    OR (jsonb_typeof(subtitles) = 'object'
      AND subtitles ->> 'language' IN ('fr', 'ar')
      AND jsonb_typeof(subtitles -> 'cues') = 'array'
      AND jsonb_array_length(subtitles -> 'cues') BETWEEN 1 AND 200)
  );

-- Down Migration

ALTER TABLE applications DROP CONSTRAINT applications_subtitles_check, DROP COLUMN subtitles;
ALTER TABLE video_cvs DROP CONSTRAINT video_cvs_subtitles_check, DROP COLUMN subtitles;
