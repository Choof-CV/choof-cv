# Lot 10 — écarts MVP non bloqués (CDC v1.0)

Migration : `20261010090000000_lot10_mvp_gaps`. Audit et écarts restants : [DELIVERY-CHECKLIST.md](../DELIVERY-CHECKLIST.md).
Règles provisoires : O-051 et O-052 ([TECHNICAL-DECISIONS.md](../TECHNICAL-DECISIONS.md)), OUVERTES.

## 1. Fonctions

| Exigence CDC | Mise en œuvre | Routes |
|---|---|---|
| §9.2 « récupération », §11 | Code à usage unique (même mécanisme que l'inscription : empreinte, 10 min, 5 essais, 60 s entre deux envois), réponse identique pour un compte inconnu, non vérifié ou suspendu ; nouveau mot de passe → toutes les sessions révoquées | `POST /v1/auth/password/forgot`, `POST /v1/auth/password/reset` |
| §6.1, §13 « langue » | Langue enregistrée sur le compte (`users.preferred_language`), appliquée à la connexion par l'application | `GET/PUT /v1/account/preferences` |
| §5 « contrôle sur … ses notifications » | Push par catégorie (messages, invitations, Speed Meetings), activé par défaut ; notification toujours visible dans l'application | même route |
| §11 « export des données » | Copie JSON (`choofcv-export-v1`) du compte, des consentements et des données du rôle ; jamais de clé de stockage, d'empreinte ni de note interne d'entreprise (O-014) ; demande tracée (`data_requests`, EXPORT) | `GET /v1/account/data-export`, `GET /v1/account/data-requests` |
| §11 « suppression du compte », §15 « Suppression » | Demande confirmée par le mot de passe, tracée (DELETION, PENDING) ; compte aussitôt `DELETION_PENDING` : aucune connexion (403 `ACCOUNT_DELETION_PENDING`), sessions et appareils retirés, profil et contenus invisibles partout (règle « compte actif ») ; annulation par l'administration (motif, journal) ; **effacement définitif : non mis en œuvre, O-014** | `POST /v1/account/deletion-request`, `GET /v1/admin/data-requests`, `POST /v1/admin/data-requests/{id}/cancel` |
| §10 « Statistiques », §14 | Comptes par rôle et statut, inscriptions sur 30 jours, taux de vérification ; activation candidat et recruteur ; vidéos, offres, candidatures par statut ; recrutement (consultées, présélections, entretiens, retenues, décisions des Speed Meetings) ; engagement (messages, favoris, vues) ; modération (signalements, délai moyen, refus, suspensions, demandes de suppression, retraits) | `GET /v1/admin/stats` (ADMIN, MODERATOR) |
| §10 « Paramètres » | Durées vidéo, limites anti-spam (messagerie, invitations, offres d'une entreprise non vérifiée), versions minimales iOS/Android ; journal en ajout seulement ; versions publiques ; application bloquée sous la version minimale | `GET/PUT /v1/admin/settings` (ADMIN), `GET /v1/app/config` |
| §10 « Référentiels » | Lecture complète (inactifs compris), création, modification, désactivation (jamais de suppression) des 8 référentiels ; code stable ; contraintes de la base → 400, doublon → 409 ; journal | `/v1/admin/referentials/{type}` (ADMIN) |
| §6.2 « ajout manuel contrôlé » | Compétences proposées : validation par rattachement à une compétence existante ou création (libellés FR et AR saisis par l'administration), ajout au profil du candidat ; refus motivé ; candidat notifié ; journal | `/v1/admin/skill-proposals` (ADMIN, MODERATOR) |
| §10 « Entreprises : … gestion des offres » | Consultation de toutes les offres ; retrait motivé : offre clôturée, jamais republiée ni dupliquée, motif affiché à l'entreprise, notifiée ; journal | `/v1/admin/jobs` (ADMIN, MODERATOR) |
| §10 « Contenus » | Pages FAQ, règles, aide, conditions, confidentialité, traitement des données (FR/AR, versionnées, publiées lisibles sans session) ; bannières par public et période ; communications in-app (push facultatif) aux comptes actifs ; journal. **Textes à fournir par Choof CV** | `/v1/admin/content/*` (ADMIN), `GET /v1/content/pages/{kind}`, `GET /v1/content/banners` |
| §7.2 « ignorer », « éviter de reproposer » | Profil ignoré : retiré du fil du recruteur, rétablissable ; vues des CV vidéo ; anti-répétition provisoire (O-051) ; recherche ciblée : `includeSeen=true` ; le tri par pertinence (§8) ne masque rien | `/v1/recruiter/candidates/{id}/dismiss`, `/view`, `/v1/recruiter/candidate-dismissals` |

## 2. Données

| Table / colonne | Rôle |
|---|---|
| `verification_codes.purpose` | `REGISTRATION` ou `PASSWORD_RESET` |
| `users.preferred_language`, `push_*` | Langue, push par catégorie |
| `users.status = DELETION_PENDING`, `deletion_requested_at` | Suppression demandée |
| `data_requests` | Demandes (EXPORT, DELETION) tracées, conservées après effacement (compte détaché) ; une seule suppression en cours |
| `recruiter_candidate_dismissals`, `recruiter_video_views` | Profils ignorés, vues |
| `job_offers.removed_*` | Retrait par l'administration (offre clôturée ou archivée seulement) |
| `app_settings` | Versions minimales (ligne unique) |
| `admin_audit_log` | Journal en ajout seulement des paramètres, référentiels, contenus, communications |
| `content_pages`, `banners` | Contenus |
| `notifications` : `ANNOUNCEMENT`, `JOB_OFFER_REMOVED`, `SKILL_PROPOSAL` ; `job_offer_id` | Nouveaux types |
| `moderation_decisions.object_type` : `DATA_REQUEST`, `JOB_OFFER`, `SKILL_PROPOSAL` | Décisions journalisées |

## 3. Application mobile

« Mot de passe oublié » (connexion) ; paramètres : langue enregistrée sur le compte, push par catégorie, copie des
données (fichier JSON partagé), demande de suppression (mot de passe) ; informations (FAQ, règles, aide, textes
légaux), aussi depuis l'inscription ; bannières en tête des offres ; écran « mise à jour nécessaire » ; fil des
talents : « ignorer », vues, profils ignorés (rétablir) ; notifications des nouveaux types ; offre retirée (motif).

## 4. Tests

`apps/api/test/integration/lot10.int.test.ts`, `apps/api/test/lot10.test.ts`,
`apps/mobile/src/services/account/lot10.test.ts` ; tests mis à jour : migrations, routes du fil, notifications.
