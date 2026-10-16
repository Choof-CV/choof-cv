-- Allow every video aspect ratio in CVs and attached application snapshots.

-- Up Migration
ALTER TABLE video_cvs DROP CONSTRAINT video_cvs_video_check;
ALTER TABLE video_cvs ADD CONSTRAINT video_cvs_video_check CHECK (
  video_mime IN ('video/mp4', 'video/quicktime')
  AND video_size_bytes BETWEEN 1 AND 104857600
  AND video_sha256 ~ '^[0-9a-f]{64}$'
  AND duration_ms > 0
  AND width > 0 AND height > 0
);
ALTER TABLE applications DROP CONSTRAINT applications_video_check;
ALTER TABLE applications ADD CONSTRAINT applications_video_check CHECK (
  video_mime IN ('video/mp4', 'video/quicktime')
  AND video_size_bytes BETWEEN 1 AND 104857600
  AND video_sha256 ~ '^[0-9a-f]{64}$'
  AND video_duration_ms > 0
  AND video_width > 0 AND video_height > 0
  AND thumbnail_mime IN ('image/jpeg', 'image/png', 'image/webp')
);

-- Down Migration
-- Refuse rollback if nonvertical videos exist; never delete uploaded videos.
ALTER TABLE applications DROP CONSTRAINT applications_video_check;
ALTER TABLE applications ADD CONSTRAINT applications_video_check CHECK (
  video_mime IN ('video/mp4', 'video/quicktime')
  AND video_size_bytes BETWEEN 1 AND 104857600
  AND video_sha256 ~ '^[0-9a-f]{64}$'
  AND video_duration_ms > 0
  AND video_width > 0 AND video_height > video_width
  AND thumbnail_mime IN ('image/jpeg', 'image/png', 'image/webp')
);
ALTER TABLE video_cvs DROP CONSTRAINT video_cvs_video_check;
ALTER TABLE video_cvs ADD CONSTRAINT video_cvs_video_check CHECK (
  video_mime IN ('video/mp4', 'video/quicktime')
  AND video_size_bytes BETWEEN 1 AND 104857600
  AND video_sha256 ~ '^[0-9a-f]{64}$'
  AND duration_ms > 0
  AND width > 0 AND height > width
);
