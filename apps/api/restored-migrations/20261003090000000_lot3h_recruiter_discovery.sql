-- Lot 3.H — Fil recruteur de découverte des candidats (CDC §7.2, §7.3, §15 « Fil recruteur »). Lecture des CV
-- vidéo publiés et des profils autorisés (tables des Lots 3.B à 3.E, non modifiées) ; favoris de profils du
-- recruteur (§7.2 « enregistrer », §13 « Favori : utilisateur, profil ou offre »). Aucune donnée insérée.

-- Up Migration

-- Fil : CV vidéo publiés, les plus récemment publiés d'abord (ordre stable par identifiant).
CREATE INDEX video_cvs_feed_idx ON video_cvs (published_at DESC, id DESC) WHERE status = 'PUBLISHED';

-- Profils enregistrés par un recruteur (§7.2). Le recruteur est un membre de son entreprise (clé étrangère
-- composite) : un favori appartient à ce recruteur et à cette entreprise, jamais à une autre. Un seul favori par
-- recruteur et par candidat (clé primaire).
CREATE TABLE recruiter_candidate_favorites (
  recruiter_user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  candidate_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recruiter_candidate_favorites_pkey PRIMARY KEY (recruiter_user_id, candidate_user_id),
  CONSTRAINT recruiter_candidate_favorites_member_fkey FOREIGN KEY (company_id, recruiter_user_id)
    REFERENCES company_members (company_id, user_id) ON DELETE CASCADE,
  CONSTRAINT recruiter_candidate_favorites_candidate_fkey FOREIGN KEY (candidate_user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE
);
CREATE INDEX recruiter_candidate_favorites_recruiter_created_idx
  ON recruiter_candidate_favorites (recruiter_user_id, created_at DESC, candidate_user_id DESC);
CREATE INDEX recruiter_candidate_favorites_candidate_idx ON recruiter_candidate_favorites (candidate_user_id);
CREATE INDEX recruiter_candidate_favorites_company_idx ON recruiter_candidate_favorites (company_id);

-- Down Migration

DROP TABLE recruiter_candidate_favorites;
DROP INDEX video_cvs_feed_idx;
