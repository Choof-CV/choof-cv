CREATE TABLE mobile_referentials (
 kind text NOT NULL, id uuid NOT NULL, data jsonb NOT NULL, active boolean NOT NULL,
 PRIMARY KEY(kind,id)
);
-- Preserve the real, previously imported FR/AR catalogues, without writing to public.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['regions','cities','occupations','skills','languages','education_levels','contract_types','sectors','responsibility_levels','education_domains'] LOOP
  IF to_regclass('public.' || t) IS NOT NULL THEN
   EXECUTE format('INSERT INTO mobile_referentials(kind,id,data,active) SELECT %L,id,to_jsonb(r),is_active FROM public.%I r',t,t);
  END IF;
 END LOOP;
END $$;
ALTER TABLE companies ADD COLUMN mobile_details jsonb;
ALTER TABLE companies ADD COLUMN logo_bytes bytea;
ALTER TABLE companies ADD COLUMN logo_metadata jsonb;
CREATE TABLE mobile_devices (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 token text NOT NULL, platform text NOT NULL CHECK(platform IN ('IOS','ANDROID')),
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,token)
);
