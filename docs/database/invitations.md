# Invitations du recruteur vers le candidat (Lot 3.I)

| Élément | Valeur |
|---|---|
| Migration | [`20261004090000000_lot3i_invitations.sql`](../../apps/api/db/migrations/20261004090000000_lot3i_invitations.sql) |
| Source | CDC §7.2 « inviter à postuler », §7.4 « envoyer une invitation à un entretien ou une demande d'information », §9.1 « protection contre le spam », §10 « limites », §13 |
| Code API | `apps/api/src/invitations/` ; rattachement à la candidature : `apps/api/src/candidate-jobs/candidate-applications.repository.ts` (`claimApplyInvitation`) |
| Code mobile | `apps/mobile/src/services/invitations/`, `apps/mobile/src/screens/candidate/invitations/`, `apps/mobile/src/screens/recruiter/invitations/` |
| Réutilise | Visibilité du fil (`VISIBLE_TO_COMPANY`, Lot 3.H), entreprise du recruteur (Lot 3.G), parcours de candidature et médias figés (Lot 3.F) |
| Hors périmètre | Messagerie, centre de notifications, push, e-mail, SMS ; blocage, signalement ; matching ; administration, modération, vérification d'entreprise ; Speed Meeting, invitation à un événement (`LIVE_EVENT`), invitations collectives ; entretien vidéo dans l'application et salle vidéo (A2) ; dévoilement des coordonnées (A12) |

## 1. Modèle

| Objet | Rôle |
|---|---|
| `invitations` | Une invitation : type, statut, entreprise, recruteur auteur, candidat, offre, candidature d'origine (entretien, demande d'information), mot ou question, modalité, date et lieu de l'entretien, réponse unique, dates de réponse, d'annulation, d'expiration |
| `applications.invitation_id` | Candidature issue d'une invitation à postuler : référence conservée (même candidat et même offre, clé composite) |
| `recruiter_settings.daily_invitation_limit` | Limite anti-spam par recruteur (24 heures glissantes) ; NULL = aucune limite ; **valeur provisoire 20** (O-046) |
| `job_offers_id_company_key`, `applications_id_user_job_key` | Clés uniques support des clés étrangères composites |

Garanties en base :

- **Cohérence** : l'offre appartient à l'entreprise de l'invitation (clé `(job_offer_id, company_id)`) ; la candidature d'origine est celle de ce candidat pour cette offre (clé `(application_id, candidate_user_id, job_offer_id)`) ; le recruteur est membre de l'entreprise (clé `(company_id, recruiter_user_id)`).
- **Règles par type** (contraintes CHECK) : postuler sans candidature d'origine ni entretien ; entretien avec candidature, modalité, date, et lieu en présentiel ; demande d'information avec candidature et question, jamais « refusée », réponse si et seulement si « répondue ».
- **Unicité** : une seule invitation à postuler en attente ou acceptée par candidat et par offre ; une seule invitation à un entretien (ou demande d'information) en attente par candidature.
- **Immuabilité** (déclencheur `invitations_guard`) : contenu jamais modifié ; seule une invitation en attente change de statut ; les autres statuts sont définitifs.
- **Dates** cohérentes avec le statut (réponse, annulation, expiration).

## 2. Types et statuts

| Type | Depuis | Candidat | Conditions d'envoi |
|---|---|---|---|
| `APPLY` (postuler) | Fil ou profil candidat (désigné par son CV vidéo publié) | Accepter, refuser ; puis « Postuler » (parcours du Lot 3.F) | Candidat **visible par l'entreprise** (même règle que le fil : CV vidéo publié ; profil visible, ou « après candidature » avec une candidature non retirée à cette entreprise) ; offre de l'entreprise, **ouverte** ; aucune candidature du candidat à cette offre ; aucune invitation à postuler en cours |
| `INTERVIEW` (entretien) | Candidature reçue | Accepter, refuser | Candidature d'une offre de l'entreprise, ni retenue, ni refusée, ni retirée ; **présentiel** (lieu obligatoire) ou **téléphone** (consigne facultative) ; date et heure futures, à moins d'un an ; aucune autre invitation à un entretien en attente sur cette candidature |
| `INFO_REQUEST` (demande d'information) | Candidature reçue | **Une** réponse texte (ni acceptation ni refus) | Mêmes conditions de candidature ; une question (1 000 caractères au plus) ; aucune autre demande en attente sur cette candidature |

Statuts : `PENDING` (en attente), `ACCEPTED` (acceptée ; demande d'information : **répondue**), `DECLINED` (refusée), `CANCELLED` (annulée par l'entreprise), `EXPIRED` (expirée).

**Expiration** (règle déterministe en base, `EXPIRED` dans `invitations.repository.ts`, appliquée avant chaque lecture ou action) : une invitation en attente expire quand

- postuler : l'offre est clôturée, archivée ou sa date limite est passée (une offre **en pause** n'expire pas l'invitation) ;
- entretien : la date et l'heure proposées sont passées ;
- entretien, demande d'information : la candidature est retenue, refusée ou retirée.

**Postuler après une invitation** : le candidat utilise le parcours de candidature du Lot 3.F (`POST /v1/candidate/applications`, médias figés), sans second flux. Dans la même transaction, l'invitation à postuler en attente ou acceptée pour cette offre est rattachée à la candidature (`applications.invitation_id`) et marquée acceptée : **postuler vaut acceptation**.

**Aucun effet sur le statut de la candidature** : accepter un entretien ne fait pas passer la candidature à « entretien » ; l'entreprise garde la main sur les statuts (O-039 reste ouverte).

## 3. Routes

Recruteur (`/v1/recruiter/*`, session RECRUTEUR avec entreprise ; sans entreprise : 409 `company.required`) :

| Méthode et chemin | Rôle |
|---|---|
| `POST /invitations` | Inviter à postuler : `{ videoCvId, jobOfferId, message? }` |
| `POST /applications/{applicationId}/interview-invitations` | Inviter à un entretien : `{ mode, scheduledAt, details?, message? }` |
| `POST /applications/{applicationId}/info-requests` | Demander une information : `{ question }` |
| `GET /invitations` | Invitations de l'entreprise, plus récentes d'abord ; filtres `kind`, `status`, `applicationId` ; pagination par curseur |
| `GET /invitations/{id}` | Une invitation |
| `POST /invitations/{id}/cancel` | Annuler une invitation en attente (idempotent si déjà annulée) |

Candidat (`/v1/candidate/invitations`, session CANDIDAT) :

| Méthode et chemin | Rôle |
|---|---|
| `GET /` | Invitations du candidat, plus récentes d'abord ; filtre `status` ; pagination par curseur |
| `GET /{id}` | Une invitation (offre résumée comme dans le fil des offres, entreprise, actions possibles) |
| `POST /{id}/accept`, `POST /{id}/decline` | Postuler, entretien (idempotent si déjà dans ce statut) |
| `POST /{id}/answer` | Demande d'information : `{ answer }`, une seule fois |

Codes d'erreur (`errors[].code`) : `videoCvId.not_found` (candidat absent ou non visible), `jobOfferId.not_found` (offre inconnue ou d'une autre entreprise), `job_unavailable`, `already_applied`, `already_invited`, `application_closed`, `scheduledAt.past`, `scheduledAt.too_far`, `not_pending`, `already_answered`, `kind.not_applicable` ; 404 pour une invitation ou une candidature d'une autre entreprise ou d'un autre candidat ; **429** `daily_invitation_limit` avec `retryAfterSeconds` au-delà de la limite quotidienne.

## 4. Sécurité et confidentialité

- Propriétaires **toujours** issus de la session : entreprise du recruteur (`company_members`), candidat connecté. Corps et paramètres stricts : `candidateId`, `companyId`, `recruiterId`, `userId` ou tout champ inconnu → 400. Aucun paramètre OpenAPI ne désigne un compte.
- Isolation : une invitation, une candidature ou une offre d'une autre entreprise est introuvable (404 ou `not_found`) ; un candidat ne voit et n'agit que sur ses invitations.
- Vue de l'entreprise : candidat réduit au nom, au titre et au CV vidéo du fil, **seulement s'il est encore visible** par l'entreprise ou lié par une candidature non retirée ; sinon « candidat non visible ». Après le retrait d'une candidature, la réponse à une demande d'information n'est plus affichée (règle conservatrice O-041).
- **Aucune coordonnée** (candidat ou représentant) dans aucune réponse ; aucune pièce jointe.
- Envois d'un même recruteur sérialisés (verrou sur sa ligne de membre) : la limite quotidienne est exacte même avec des envois simultanés.

## 5. Mobile

- Candidat : onglet « Candidatures » → « Mes invitations » (liste) → détail : type, entreprise, offre, statut, message ou question, entretien (modalité, date et heure, lieu ou consigne) ; accepter ou refuser (avec confirmation), répondre une fois, « Postuler » (invitation à postuler acceptée : parcours du Lot 3.F), « Voir l'offre », « Voir la candidature ».
- Recruteur : profil d'un candidat du fil → « Inviter à postuler » (choix d'une offre ouverte, message facultatif) ; candidature reçue → « Inviter à un entretien » (présentiel ou téléphone, date AAAA-MM-JJ, heure HH:MM locales), « Demander une information », « Voir les invitations » ; fil « Talents » → « Invitations envoyées » (liste, annulation avec confirmation).
- États : chargement, liste vide, erreur avec « Réessayer », actualisation, page suivante, session expirée.
- Textes français `invitations.*` ; arabe : repli sur le français (O-015, aucun texte inventé).

## 6. Décisions ouvertes et limitations

| ID | Sujet | Mise en œuvre |
|---|---|---|
| **O-046** | Limite anti-spam des invitations : valeur, fenêtre, portée | **Valeur provisoire** : 20 invitations par recruteur sur 24 heures glissantes, tous types et statuts ; non exigée par le CDC ; modifiable dans `recruiter_settings` |
| O-039 | Transitions de statut de candidature | Inchangées ; une invitation ne modifie jamais le statut d'une candidature |
| O-041 | Informations visibles après le retrait d'une candidature | Réponse à une demande d'information masquée ; candidat non affiché |
| O-042 | Visibilité « uniquement après candidature » | Même règle que le fil pour inviter à postuler |
| A2 | Entretien vidéo dans l'application | Non implémenté : présentiel et téléphone seulement |
| A12 | Dévoilement des coordonnées | Non implémenté : aucune coordonnée, même après acceptation |
| — | Notification du candidat (§9.2 « invitation ») | Lot notifications : le candidat consulte « Mes invitations » |
| — | Candidat bloqué non invitable (§9.1) | Lot blocage et signalement |
| — | Restriction des entreprises non vérifiées | Non appliquée : le CDC ne l'exige pas pour les invitations, et aucune entreprise ne peut encore être vérifiée (administration) |

## 7. Recette sur appareil

Procédure : [LOCAL-RUNBOOK.md](../LOCAL-RUNBOOK.md) section 14.11.
