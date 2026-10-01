-- Lot 3.C (correctif) — Ajout manuel contrôlé de compétences (CDC §6.2 « tags sélectionnables et ajout
-- manuel contrôlé »). Une saisie libre du candidat est une PROPOSITION, distincte du catalogue officiel :
-- la table `skills` (LOT 08) et `candidate_skills` (3.C) ne sont pas modifiées ; une proposition n'est jamais
-- une compétence du profil ni du catalogue. Aucune donnée insérée. Modération (Admin) : lot ultérieur.

-- Up Migration

CREATE TABLE candidate_skill_proposals (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  -- Libellé tel que saisi : espaces de bord retirés, espaces internes réduits à un seul.
  label text NOT NULL,
  -- Libellé normalisé pour détecter les doublons : même normalisation que la recherche des référentiels
  -- (Lot 3.A.2, apps/api/src/referentials/search-normalization.ts — casse, accents français, ligatures,
  -- variantes et diacritiques arabes), puis espaces réduits. Calculé par PostgreSQL, jamais fourni.
  normalized_label text NOT NULL GENERATED ALWAYS AS (
    btrim(regexp_replace(
      regexp_replace(replace(replace(translate(lower(label), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿأإآٱىة', 'aaaaaaceeeeiiiinooooouuuuyyاااايه'), 'œ', 'oe'), 'æ', 'ae'), '[ً-ْٰـ]', '', 'g'),
      '[[:space:]]+', ' ', 'g'))
  ) STORED,
  -- PENDING à la création ; APPROVED / REJECTED réservés à la future modération.
  status text NOT NULL DEFAULT 'PENDING',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT candidate_skill_proposals_pkey PRIMARY KEY (id),
  CONSTRAINT candidate_skill_proposals_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT candidate_skill_proposals_label_check CHECK (
    label = btrim(label) AND label !~ '[[:cntrl:]]' AND label !~ '  '
    AND char_length(label) BETWEEN 2 AND 80
  ),
  CONSTRAINT candidate_skill_proposals_normalized_label_check CHECK (normalized_label <> ''),
  CONSTRAINT candidate_skill_proposals_status_check CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  CONSTRAINT candidate_skill_proposals_timestamps_check CHECK (updated_at >= created_at)
);
-- Pas deux propositions équivalentes en cours (PENDING) ou acceptées (APPROVED) pour un même candidat ;
-- une proposition refusée n'empêche pas d'en refaire une.
CREATE UNIQUE INDEX candidate_skill_proposals_active_label_key
  ON candidate_skill_proposals (user_id, normalized_label)
  WHERE status IN ('PENDING', 'APPROVED');
CREATE INDEX candidate_skill_proposals_user_created_idx
  ON candidate_skill_proposals (user_id, created_at DESC);
-- File de modération future : propositions par statut.
CREATE INDEX candidate_skill_proposals_status_idx ON candidate_skill_proposals (status, created_at);
CREATE TRIGGER candidate_skill_proposals_touch BEFORE UPDATE ON candidate_skill_proposals
  FOR EACH ROW EXECUTE FUNCTION referential_touch();
-- Propriétaire immuable (fonction de la migration 3.C).
CREATE TRIGGER candidate_skill_proposals_owner_immutable BEFORE UPDATE OF user_id ON candidate_skill_proposals
  FOR EACH ROW EXECUTE FUNCTION candidate_owner_is_immutable();

-- Down Migration

DROP TABLE candidate_skill_proposals;
