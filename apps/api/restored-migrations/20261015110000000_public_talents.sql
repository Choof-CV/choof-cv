-- Up Migration
ALTER TABLE video_cvs ADD COLUMN public_listing boolean NOT NULL DEFAULT false;
CREATE INDEX video_cvs_public_feed_idx ON video_cvs (published_at DESC, id DESC) WHERE public_listing AND status = 'PUBLISHED';

-- Down Migration
DROP INDEX video_cvs_public_feed_idx;
ALTER TABLE video_cvs DROP COLUMN public_listing;
