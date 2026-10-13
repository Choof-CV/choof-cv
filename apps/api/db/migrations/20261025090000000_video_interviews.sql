-- Up Migration
-- Entretien vidéo privé dans l'application (CDC §9.3 « entretiens vidéo privés », A2 « inclure », D-064 LiveKit) :
-- nouvelle modalité « VIDEO » des invitations à un entretien, à côté du présentiel et du téléphone. La salle
-- vidéo n'est pas stockée : l'API délivre un jeton court aux deux participants autour de l'heure prévue.
ALTER TABLE invitations
  DROP CONSTRAINT invitations_interview_mode_check,
  ADD CONSTRAINT invitations_interview_mode_check CHECK (interview_mode IN ('ON_SITE', 'PHONE', 'VIDEO'));

-- Down Migration

-- Refusé (violation de contrainte) tant qu'une invitation « VIDEO » existe : aucune donnée n'est modifiée en silence.
ALTER TABLE invitations
  DROP CONSTRAINT invitations_interview_mode_check,
  ADD CONSTRAINT invitations_interview_mode_check CHECK (interview_mode IN ('ON_SITE', 'PHONE'));
