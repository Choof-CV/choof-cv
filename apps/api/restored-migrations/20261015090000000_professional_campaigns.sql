-- Up Migration
CREATE TABLE professional_campaigns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 120), body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 1000),
 kind text NOT NULL CHECK(kind IN ('RECRUITMENT','RECRUITMENT_DAY','EMPLOYER_BRAND','TRAINING','EMPLOYMENT_EVENT')),
 sponsored boolean NOT NULL DEFAULT false, status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PUBLISHED','PAUSED','CLOSED','REMOVED')),
 job_id uuid REFERENCES job_offers(id) ON DELETE CASCADE, speed_meeting_id uuid REFERENCES speed_meetings(id) ON DELETE CASCADE,
 criteria jsonb NOT NULL CHECK(jsonb_typeof(criteria)='object'), ends_at timestamptz NOT NULL, published_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(job_id IS NULL OR speed_meeting_id IS NULL)
);
CREATE INDEX professional_campaigns_feed_idx ON professional_campaigns(published_at DESC,id DESC) WHERE status='PUBLISHED';
CREATE INDEX professional_campaigns_company_idx ON professional_campaigns(company_id,created_at DESC,id DESC);
CREATE TABLE professional_campaign_events (
 campaign_id uuid NOT NULL REFERENCES professional_campaigns(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('IMPRESSION','VIEW','CLICK')), occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(campaign_id,user_id,kind)
);
CREATE TABLE professional_campaign_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid NOT NULL REFERENCES professional_campaigns(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL, action text NOT NULL, reason text, created_at timestamptz NOT NULL DEFAULT now()
);
-- Down Migration
DROP TABLE professional_campaign_history;
DROP TABLE professional_campaign_events;
DROP TABLE professional_campaigns;
