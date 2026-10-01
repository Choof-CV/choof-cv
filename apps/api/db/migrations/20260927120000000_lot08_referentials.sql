-- LOT 08 — Référentiels : première migration versionnée (D-007, O-002, O-021).
--
-- Structure uniquement : aucune donnée n'est insérée ici. Les imports de données réelles sont
-- séparés et n'ont lieu qu'une fois la source et la licence validées (docs/database/referentials.md).
--
-- Conventions (docs/PROJECT-TECHNICAL-FRAMING.md, F.0 et F.3) :
--   id          uuid, gen_random_uuid() (UUID v4 natif de PostgreSQL, vérifié sur l'image 18.6) ;
--   code        stable, unique, format contrôlé ;
--   label_fr    et label_ar obligatoires et non vides (O-021 : une colonne par langue) ;
--   is_active   suppression logique ; aucune suppression physique d'une ligne référencée (ON DELETE RESTRICT) ;
--   sort_order  ordre d'affichage (entier positif ou nul) ;
--   created_at  et updated_at en timestamptz (stockage UTC), tenus à jour par déclencheur.
-- Hors périmètre (validé) : provinces/préfectures, pays, pg_trgm, unaccent, recherche avancée.

-- Up Migration

-- Tableaux de synonymes : une dimension, sans élément NULL, vide, blanc, trop long ou en double.
CREATE FUNCTION referential_synonyms_are_valid(synonyms text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT synonyms IS NOT NULL
    AND (cardinality(synonyms) = 0 OR array_ndims(synonyms) = 1)
    AND NOT EXISTS (
      SELECT 1 FROM unnest(synonyms) AS s(value)
      WHERE s.value IS NULL OR s.value !~ '[^[:space:]]' OR char_length(s.value) > 200
    )
    AND cardinality(synonyms) = (SELECT count(DISTINCT s.value) FROM unnest(synonyms) AS s(value))
$$;

-- Horodatages : created_at n'est jamais modifié ; updated_at prend l'heure de la transaction
-- uniquement si la ligne change réellement (une mise à jour sans changement ne le déplace pas).
CREATE FUNCTION referential_touch() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.created_at := OLD.created_at;
  NEW.updated_at := OLD.updated_at;
  IF NEW IS DISTINCT FROM OLD THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

-- Régions du Maroc (CDC §7.3 : filtre par région ; §8 : localisation).
CREATE TABLE regions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  label_fr text NOT NULL,
  label_ar text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT regions_pkey PRIMARY KEY (id),
  CONSTRAINT regions_code_key UNIQUE (code),
  CONSTRAINT regions_code_check CHECK (code ~ '^[A-Z0-9]+([_-][A-Z0-9]+)*$' AND char_length(code) <= 64),
  CONSTRAINT regions_label_fr_check CHECK (label_fr ~ '[^[:space:]]' AND char_length(label_fr) <= 200),
  CONSTRAINT regions_label_ar_check CHECK (label_ar ~ '[^[:space:]]' AND char_length(label_ar) <= 200),
  CONSTRAINT regions_sort_order_check CHECK (sort_order >= 0),
  CONSTRAINT regions_timestamps_check CHECK (updated_at >= created_at)
);
CREATE TRIGGER regions_touch BEFORE UPDATE ON regions
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Villes (CDC §6.2, §7.1, §7.3 ; §8 : distance et mobilité, d'où les coordonnées WGS 84 en degrés décimaux).
CREATE TABLE cities (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  label_fr text NOT NULL,
  label_ar text NOT NULL,
  region_id uuid NOT NULL,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cities_pkey PRIMARY KEY (id),
  CONSTRAINT cities_code_key UNIQUE (code),
  CONSTRAINT cities_region_id_fkey FOREIGN KEY (region_id) REFERENCES regions (id) ON DELETE RESTRICT,
  CONSTRAINT cities_code_check CHECK (code ~ '^[A-Z0-9]+([_-][A-Z0-9]+)*$' AND char_length(code) <= 64),
  CONSTRAINT cities_label_fr_check CHECK (label_fr ~ '[^[:space:]]' AND char_length(label_fr) <= 200),
  CONSTRAINT cities_label_ar_check CHECK (label_ar ~ '[^[:space:]]' AND char_length(label_ar) <= 200),
  -- NaN et ±Infinity sont hors des bornes, donc refusés.
  CONSTRAINT cities_latitude_check CHECK (latitude BETWEEN -90 AND 90),
  CONSTRAINT cities_longitude_check CHECK (longitude BETWEEN -180 AND 180),
  CONSTRAINT cities_sort_order_check CHECK (sort_order >= 0),
  CONSTRAINT cities_timestamps_check CHECK (updated_at >= created_at)
);
CREATE INDEX cities_region_id_idx ON cities (region_id);
CREATE TRIGGER cities_touch BEFORE UPDATE ON cities
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Langues (CDC §6.2, §7.3, §8) : le code est le code ISO 639 en minuscules (639-1 à 2 lettres, sinon 639-2/3 à 3).
CREATE TABLE languages (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  label_fr text NOT NULL,
  label_ar text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT languages_pkey PRIMARY KEY (id),
  CONSTRAINT languages_code_key UNIQUE (code),
  CONSTRAINT languages_code_check CHECK (code ~ '^[a-z]{2,3}$'),
  CONSTRAINT languages_label_fr_check CHECK (label_fr ~ '[^[:space:]]' AND char_length(label_fr) <= 200),
  CONSTRAINT languages_label_ar_check CHECK (label_ar ~ '[^[:space:]]' AND char_length(label_ar) <= 200),
  CONSTRAINT languages_sort_order_check CHECK (sort_order >= 0),
  CONSTRAINT languages_timestamps_check CHECK (updated_at >= created_at)
);
CREATE TRIGGER languages_touch BEFORE UPDATE ON languages
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Types de contrat (CDC §6.4, §7.3).
CREATE TABLE contract_types (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  label_fr text NOT NULL,
  label_ar text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contract_types_pkey PRIMARY KEY (id),
  CONSTRAINT contract_types_code_key UNIQUE (code),
  CONSTRAINT contract_types_code_check CHECK (code ~ '^[A-Z0-9]+([_-][A-Z0-9]+)*$' AND char_length(code) <= 64),
  CONSTRAINT contract_types_label_fr_check CHECK (label_fr ~ '[^[:space:]]' AND char_length(label_fr) <= 200),
  CONSTRAINT contract_types_label_ar_check CHECK (label_ar ~ '[^[:space:]]' AND char_length(label_ar) <= 200),
  CONSTRAINT contract_types_sort_order_check CHECK (sort_order >= 0),
  CONSTRAINT contract_types_timestamps_check CHECK (updated_at >= created_at)
);
CREATE TRIGGER contract_types_touch BEFORE UPDATE ON contract_types
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Niveaux d'études (CDC §6.2, §7.3, §8) : l'ordre de l'échelle est porté par sort_order.
CREATE TABLE education_levels (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  label_fr text NOT NULL,
  label_ar text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT education_levels_pkey PRIMARY KEY (id),
  CONSTRAINT education_levels_code_key UNIQUE (code),
  CONSTRAINT education_levels_code_check CHECK (code ~ '^[A-Z0-9]+([_-][A-Z0-9]+)*$' AND char_length(code) <= 64),
  CONSTRAINT education_levels_label_fr_check CHECK (label_fr ~ '[^[:space:]]' AND char_length(label_fr) <= 200),
  CONSTRAINT education_levels_label_ar_check CHECK (label_ar ~ '[^[:space:]]' AND char_length(label_ar) <= 200),
  CONSTRAINT education_levels_sort_order_check CHECK (sort_order >= 0),
  CONSTRAINT education_levels_timestamps_check CHECK (updated_at >= created_at)
);
CREATE TRIGGER education_levels_touch BEFORE UPDATE ON education_levels
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Secteurs d'activité (CDC §7.1, §7.3, §8).
CREATE TABLE sectors (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  label_fr text NOT NULL,
  label_ar text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sectors_pkey PRIMARY KEY (id),
  CONSTRAINT sectors_code_key UNIQUE (code),
  CONSTRAINT sectors_code_check CHECK (code ~ '^[A-Z0-9]+([_-][A-Z0-9]+)*$' AND char_length(code) <= 64),
  CONSTRAINT sectors_label_fr_check CHECK (label_fr ~ '[^[:space:]]' AND char_length(label_fr) <= 200),
  CONSTRAINT sectors_label_ar_check CHECK (label_ar ~ '[^[:space:]]' AND char_length(label_ar) <= 200),
  CONSTRAINT sectors_sort_order_check CHECK (sort_order >= 0),
  CONSTRAINT sectors_timestamps_check CHECK (updated_at >= created_at)
);
CREATE TRIGGER sectors_touch BEFORE UPDATE ON sectors
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Métiers (CDC §6.2, §6.3, §7.3, §8) : hiérarchie simple à deux niveaux, famille → métier.
--   FAMILY     : parent_id et parent_kind NULL ;
--   OCCUPATION : parent_id renseigné et parent_kind = 'FAMILY'.
-- La clé étrangère composite (parent_id, parent_kind) → (id, kind) garantit que le parent est une famille,
-- et empêche de transformer en métier une famille qui a encore des métiers rattachés. MATCH FULL et
-- IS NOT DISTINCT FROM : une colonne NULL ne peut pas désactiver la vérification.
CREATE TABLE occupations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  label_fr text NOT NULL,
  label_ar text NOT NULL,
  kind text NOT NULL,
  parent_id uuid,
  parent_kind text,
  synonyms_fr text[] NOT NULL DEFAULT '{}',
  synonyms_ar text[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT occupations_pkey PRIMARY KEY (id),
  CONSTRAINT occupations_code_key UNIQUE (code),
  CONSTRAINT occupations_id_kind_key UNIQUE (id, kind),
  CONSTRAINT occupations_parent_fkey FOREIGN KEY (parent_id, parent_kind)
    REFERENCES occupations (id, kind) MATCH FULL ON DELETE RESTRICT,
  CONSTRAINT occupations_code_check CHECK (code ~ '^[A-Z0-9]+([_-][A-Z0-9]+)*$' AND char_length(code) <= 64),
  CONSTRAINT occupations_label_fr_check CHECK (label_fr ~ '[^[:space:]]' AND char_length(label_fr) <= 200),
  CONSTRAINT occupations_label_ar_check CHECK (label_ar ~ '[^[:space:]]' AND char_length(label_ar) <= 200),
  CONSTRAINT occupations_kind_check CHECK (
    (kind = 'FAMILY' AND parent_id IS NULL AND parent_kind IS NULL)
    OR (kind = 'OCCUPATION' AND parent_id IS NOT NULL AND parent_kind IS NOT DISTINCT FROM 'FAMILY')
  ),
  CONSTRAINT occupations_synonyms_fr_check CHECK (referential_synonyms_are_valid(synonyms_fr)),
  CONSTRAINT occupations_synonyms_ar_check CHECK (referential_synonyms_are_valid(synonyms_ar)),
  CONSTRAINT occupations_sort_order_check CHECK (sort_order >= 0),
  CONSTRAINT occupations_timestamps_check CHECK (updated_at >= created_at)
);
CREATE INDEX occupations_parent_id_idx ON occupations (parent_id);
CREATE TRIGGER occupations_touch BEFORE UPDATE ON occupations
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Compétences (CDC §6.2, §6.3, §7.3 ; §8 : 30 % du score) : statut de validation et synonymes.
CREATE TABLE skills (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL,
  label_fr text NOT NULL,
  label_ar text NOT NULL,
  status text NOT NULL,
  synonyms_fr text[] NOT NULL DEFAULT '{}',
  synonyms_ar text[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT skills_pkey PRIMARY KEY (id),
  CONSTRAINT skills_code_key UNIQUE (code),
  CONSTRAINT skills_code_check CHECK (code ~ '^[A-Z0-9]+([_-][A-Z0-9]+)*$' AND char_length(code) <= 64),
  CONSTRAINT skills_label_fr_check CHECK (label_fr ~ '[^[:space:]]' AND char_length(label_fr) <= 200),
  CONSTRAINT skills_label_ar_check CHECK (label_ar ~ '[^[:space:]]' AND char_length(label_ar) <= 200),
  CONSTRAINT skills_status_check CHECK (status IN ('APPROVED', 'PENDING', 'REJECTED')),
  CONSTRAINT skills_synonyms_fr_check CHECK (referential_synonyms_are_valid(synonyms_fr)),
  CONSTRAINT skills_synonyms_ar_check CHECK (referential_synonyms_are_valid(synonyms_ar)),
  CONSTRAINT skills_sort_order_check CHECK (sort_order >= 0),
  CONSTRAINT skills_timestamps_check CHECK (updated_at >= created_at)
);
CREATE TRIGGER skills_touch BEFORE UPDATE ON skills
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Down Migration

DROP TABLE skills;
DROP TABLE occupations;
DROP TABLE sectors;
DROP TABLE education_levels;
DROP TABLE contract_types;
DROP TABLE languages;
DROP TABLE cities;
DROP TABLE regions;
DROP FUNCTION referential_touch();
DROP FUNCTION referential_synonyms_are_valid(text[]);
