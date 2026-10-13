# Speed Meeting et recrutement urgent — Lot 9 (CDC §9.4, §15)

Migrations : `20261008090000000_lot9_speed_meetings` (modèle) et `20261009090000000_lot9b_speed_meeting_hardening`
(consolidation après l'audit du 05/10/2026). Décisions : D-057 (choix de l'utilisateur), O-050 (valeurs provisoires).
Écarts restants : [DELIVERY-CHECKLIST.md](../DELIVERY-CHECKLIST.md).

## 1. Modèle de données

| Table | Rôle | Points clés |
|---|---|---|
| `speed_meetings` | Événement d'une entreprise | Poste, ville, mode (`IN_PERSON`, `REMOTE`), lieu, lien de visio (distanciel seulement, `https://`), accès (`PUBLIC`, `REGISTRATION`, `INVITATION`), urgence, début et fin (saisis à l'heure Africa/Casablanca, stockés en UTC), durée d'entretien (5 à 60 min), places, critères (métier ou famille, région, expérience minimale, disponibilité au jour de l'événement), portée de l'alerte, dates de cycle de vie, motif d'annulation, retrait par la modération (date, motif, auteur) |
| `speed_meeting_skills` | Compétences exigées (toutes) | 10 au plus |
| `speed_meeting_registrations` | Inscription d'un candidat | Statut, invitation, créneau (ordre de passage), liste d'attente, présence, décision, rappels envoyés ; une seule inscription par candidat et par événement |
| `candidate_profiles.urgent_alerts_consent` | Consentement aux alertes urgentes | Désactivé par défaut ; date du consentement |
| `notifications` (`type = SPEED_MEETING`) | Notifications | `speed_meeting_id`, `data.kind` ; une seule alerte par candidat et par événement |
| `reports` (`target_type = SPEED_MEETING`) | Signalement d'un événement par un candidat | Preuve figée (Lot 3.J) |
| `moderation_decisions` (`object_type = SPEED_MEETING`) | Journal des retraits | En ajout seulement (Lot 3.K) |

## 2. États

**Événement** : `DRAFT` → `PUBLISHED` (publication) → `LIVE` (ouverture de la salle d'attente, au plus tôt 30 min avant
le début) → `ENDED` (clôture par l'entreprise, ou automatique après l'heure de fin) ; `DRAFT` ou `PUBLISHED` →
`CANCELLED` (entreprise, motif obligatoire) ; `PUBLISHED` ou `LIVE` → `REMOVED` (administration ou modération, motif
obligatoire).

**Inscription** : `INVITED` (invitation sans réponse), `CONFIRMED` (place et créneau), `WAITLISTED`, `DECLINED`,
`CANCELLED` (désinscription, annulation ou retrait de l'événement).

**Présence** (inscriptions confirmées) : `NONE` → `CHECKED_IN` (présent, en salle d'attente) → `IN_INTERVIEW` → `DONE` ;
`NONE` ou `CHECKED_IN` → `NO_SHOW`. **Décision** (après `DONE` ou `NO_SHOW`) : `SHORTLISTED`, `FURTHER_INTERVIEW`,
`HIRED`, `REJECTED`, `TO_REVIEW` (interne, jamais notifiée).

## 3. Contraintes (base)

- Une place par créneau : `places × durée ≤ fin − début` ; événement de 12 h au plus.
- Aucun surbooking : index unique `(événement, créneau)` sur les inscriptions confirmées, créneau `< places`
  (déclencheur), places jamais réduites sous un créneau attribué (déclencheur) ; l'inscription verrouille l'événement.
- Un seul entretien en cours par événement (index unique).
- Brouillon jamais daté de publication ; publié, en cours, terminé ou retiré toujours daté ; seul l'état « en cours »
  exige une date d'ouverture (un événement jamais ouvert peut être terminé automatiquement).
- Annulé ⇔ date d'annulation ; retiré ⇔ date et motif de retrait.
- Journal des décisions en ajout seulement (déclencheur).

## 4. Permissions (API)

| Espace | Routes | Règles |
|---|---|---|
| Entreprise | `/v1/recruiter/speed-meetings/*` | Session RECRUTEUR ; entreprise de la session uniquement (autre entreprise : 404) ; refusée ou restreinte : actions sortantes refusées (403 `company.restricted`) ; alerte urgente réservée aux entreprises vérifiées (403 `company.not_verified`) |
| Candidat | `/v1/candidate/speed-meetings/*`, `/v1/candidate/speed-meeting-alerts`, `/v1/candidate/companies/{id}` | Session CANDIDAT ; événement visible : publié ou en cours, non échu, entreprise ni refusée ni restreinte, aucun blocage, accès « invités » : invitation reçue ; détail aussi pour un événement auquel il est inscrit |
| Modération | `/v1/admin/speed-meetings/{id}`, `/v1/admin/speed-meetings/{id}/remove` | ADMIN ou MODERATOR ; motif obligatoire ; décision journalisée |

Visibilité des profils pour l'entreprise : une inscription confirmée ou en liste d'attente vaut candidature pour un
profil « visible après candidature » ; un profil masqué n'est jamais visible.

## 5. Fonctionnement

- **Éligibilité** : accès « sur inscription » et alerte ciblée : métier ou famille du CV vidéo publié, région (ville ou
  mobilité), années d'expérience, toutes les compétences exigées (profil ou CV vidéo publié), disponibilité ; compte
  actif et aucun blocage. Accès public : compte actif et aucun blocage. Invité : invitation suffisante.
- **Alerte urgente** (publication d'un événement urgent, ou relance) : candidats éligibles ayant consenti, jamais
  déjà alertés ni inscrits ; même ville puis même région d'abord ; portée = nombre maximal.
- **Liste d'attente** : à la libération d'une place, le premier de la liste l'obtient automatiquement (notifié).
- **Rappels** (boucle d'une minute dans l'API, hors tests) : 24 h avant le début et 15 min avant le créneau, une fois
  chacun ; jamais à un compte suspendu ni à un candidat qui a bloqué l'entreprise.
- **Clôture automatique** (même boucle) : événement publié ou en cours dont l'heure de fin est passée → terminé ;
  inscrits confirmés jamais arrivés → absents ; entretien en cours → terminé ; présents non reçus : restent
  « présents » (l'entreprise peut les marquer absents et décider).
- **Salle d'attente** (distanciel) : présence du candidat, rang parmi les présents, entretien en cours ; actualisation
  toutes les 5 s (D-054 : pas de WebSocket, D-005 inchangée). Lien de visio révélé au seul candidat appelé ; visio
  intégrée : interface `LiveProvider`, aucun fournisseur (D-013 / O-004 ouverts).
- **Inscriptions de l'entreprise** : paginées par curseur (rang du statut, clé exacte, identifiant), 20 par page
  (50 au plus), filtre facultatif par statut.
- **Retrait par la modération** : inscriptions actives closes, candidats notifiés (« annulé »), entreprise notifiée
  (« retiré », motif visible dans son tableau de bord), décision consignée.
- **Notifications** (`data.kind`) : `ALERT`, `INVITATION`, `PROMOTED`, `CANCELLED`, `REMINDER_EVENT`, `REMINDER_SLOT`,
  `CALLED` (push en attente : envoi réel après D-015) ; `DECISION`, `REMOVED` (dans l'application seulement).

## 6. Espace de l'entreprise (candidat, §7.1, §9.4)

`GET /v1/candidate/companies/{id}` : nom, secteur, ville, taille, présentation, site, réseaux, statut vérifié, logo
(`/logo`, lecture authentifiée), offres disponibles et Speed Meetings à venir visibles par le candidat (20 de chaque
au plus, avec le total). Jamais le représentant ni ses coordonnées. Entreprise refusée, restreinte, bloquée ou
inconnue : 404. Application : écran « Entreprise » ouvert depuis le détail d'une offre et d'un Speed Meeting.

## 7. Tests

- Intégration : `apps/api/test/integration/speed-meetings.int.test.ts` (parcours complet, consolidation : annulation
  d'un brouillon, clôture automatique, rappels filtrés, isolation entre entreprises, pagination, retrait par la
  modération, espace de l'entreprise) ; `migrations.int.test.ts` (montée et descente).
- Unitaires : `apps/api/test/speed-meetings.test.ts` ; application : `services/speedMeetings/speedMeetings.test.ts`,
  `services/companySpace/companySpace.test.ts`, `services/notifications/notifications.test.ts`.
