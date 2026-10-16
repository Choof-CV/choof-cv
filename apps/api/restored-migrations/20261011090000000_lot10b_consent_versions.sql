-- Up Migration
-- Lot 10.B — lien entre le consentement enregistré et la version publiée des textes légaux (CDC §6.1 « acceptation
-- des conditions, de la politique de confidentialité et du traitement des données », §10 « Contenus : … textes
-- légaux », §11 « Consentement : … preuve de consentement conservée »). Les textes eux-mêmes sont à fournir par
-- Choof CV : ce lot ne crée aucun contenu.

-- 1. Chaque publication d'une page conserve un instantané figé (titre, texte, empreinte, date, auteur) : la version
--    acceptée reste lisible même après une nouvelle version ou un retrait de la page.
CREATE TABLE content_page_versions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  language text NOT NULL,
  version integer NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  body_sha256 text NOT NULL,
  published_at timestamptz NOT NULL,
  published_by_user_id uuid,
  CONSTRAINT content_page_versions_pkey PRIMARY KEY (id),
  CONSTRAINT content_page_versions_key UNIQUE (kind, language, version),
  -- Cible de la clé étrangère composée des consentements (type du consentement = type du document).
  CONSTRAINT content_page_versions_id_kind_key UNIQUE (id, kind),
  CONSTRAINT content_page_versions_kind_check CHECK (
    kind IN ('FAQ', 'RULES', 'HELP', 'TERMS', 'PRIVACY', 'DATA_PROCESSING')
  ),
  CONSTRAINT content_page_versions_language_check CHECK (language IN ('fr', 'ar')),
  CONSTRAINT content_page_versions_version_check CHECK (version >= 1),
  CONSTRAINT content_page_versions_sha256_check CHECK (body_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT content_page_versions_author_fkey FOREIGN KEY (published_by_user_id)
    REFERENCES users (id) ON DELETE RESTRICT
);

CREATE FUNCTION content_page_versions_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'content_page_versions : versions publiées en ajout seulement' USING ERRCODE = 'check_violation';
END;
$$;
CREATE TRIGGER content_page_versions_append_only BEFORE UPDATE OR DELETE ON content_page_versions
  FOR EACH ROW EXECUTE FUNCTION content_page_versions_append_only();

-- Pages déjà publiées avant ce lot : instantané de leur version actuelle (auteur inconnu).
INSERT INTO content_page_versions (kind, language, version, title, body, body_sha256, published_at)
SELECT kind, language, version, title, body, encode(sha256(convert_to(body, 'UTF8')), 'hex'), published_at
FROM content_pages
WHERE published;

-- 2. Consentement : langue et version publiée du document accepté. Sans texte publié (situation actuelle tant que
--    Choof CV n'a pas fourni les textes), le lien reste vide et `document_version` porte la version provisoire.
ALTER TABLE user_consents
  ADD COLUMN document_language text,
  ADD COLUMN content_page_version_id uuid,
  ADD CONSTRAINT user_consents_language_check CHECK (document_language IN ('fr', 'ar')),
  ADD CONSTRAINT user_consents_document_check CHECK (
    content_page_version_id IS NULL OR document_language IS NOT NULL
  ),
  -- Un consentement aux conditions ne peut désigner que le texte des conditions, etc.
  ADD CONSTRAINT user_consents_document_fkey FOREIGN KEY (content_page_version_id, consent_type)
    REFERENCES content_page_versions (id, kind) ON DELETE RESTRICT;
CREATE INDEX user_consents_document_idx ON user_consents (content_page_version_id);

-- Down Migration

DROP INDEX user_consents_document_idx;
ALTER TABLE user_consents
  DROP CONSTRAINT user_consents_document_fkey,
  DROP CONSTRAINT user_consents_document_check,
  DROP CONSTRAINT user_consents_language_check,
  DROP COLUMN content_page_version_id,
  DROP COLUMN document_language;
DROP TABLE content_page_versions;
DROP FUNCTION content_page_versions_append_only();
