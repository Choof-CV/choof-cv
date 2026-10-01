# Offres, favoris et candidatures du candidat (Lot 3.F)

| Élément | Valeur |
|---|---|
| Migration | [`20261001090000000_lot3f_jobs_applications.sql`](../../apps/api/db/migrations/20261001090000000_lot3f_jobs_applications.sql) |
| Source | CDC §6.4 (recherche d'emploi et candidature), §13 (Offre, Candidature, Favori), §7.3 (filtres), §7.4 (cycle de vie des offres) |
| Code API | `apps/api/src/candidate-jobs/` |
| Code mobile | `apps/mobile/src/services/jobs/`, `apps/mobile/src/screens/candidate/jobs/` |
| Hors périmètre | Espace recruteur (création, modification, pause, clôture des offres ; changement de statut des candidatures ; notes internes ; export), matching pondéré §8, messagerie, notifications, modération, publicité |

## 1. Modèle de données

| Table | Rôle |
|---|---|
| `companies` | Entreprise propriétaire des offres : nom seulement. Fiche complète (§7.1 : logo, secteur, ville, taille, vérification) : lot recruteur. |
| `company_members` | Recruteurs rattachés à une entreprise : uniquement des comptes `RECRUITER` (clé étrangère composite `(user_id, user_role)` → `users (id, role)`). |
| `job_offers` | Offre : entreprise, intitulé, description, missions, métier (`occupations`), secteur (`sectors`), ville (`cities`), télétravail possible, mobilité géographique exigée, type de contrat (`contract_types`), expérience minimale en années, statut, dates de publication, date limite (`closes_at`), de clôture et d'archivage. |
| `job_offer_skills` | Compétences de l'offre (`skills`), chacune obligatoire ou souhaitée (§7.4 « critères obligatoires et souhaités »). |
| `job_offer_languages` | Langues de l'offre (`languages`), niveau minimum facultatif (échelle **provisoire** du Lot 3.C : [candidate-profile.md](candidate-profile.md) section 2), obligatoire ou souhaitée. |
| `candidate_job_favorites` | Offre enregistrée par un candidat. Clé primaire `(user_id, job_offer_id)` : **un seul favori par candidat et par offre**. |
| `applications` | Candidature : candidat, offre, statut, **médias figés** (section 5), dates. Contrainte `applications_candidate_job_key` : une seule candidature par candidat et par offre. |
| `application_status_history` | Historique des statuts (§13 « historique »), alimenté par un déclencheur ; ajout seulement. |
| `media_storage_references` (vue, redéfinie) | Clés de stockage encore référencées : celles des Lots 3.D et 3.E, plus les fichiers figés des candidatures. |

Aucune donnée n'est insérée par la migration. Toutes les tables candidat sont rattachées à `candidate_profiles` (suppression en cascade) et leur propriétaire est immuable (`candidate_owner_is_immutable`, Lot 3.C).

Choix technique : le cadrage (PROJECT-TECHNICAL-FRAMING F.6 n° 32, proposition) prévoit une table `favorites` unique pour les favoris d'offres (candidat) et de profils (recruteur). Le Lot 3.F crée une table dédiée aux offres, `candidate_job_favorites` : propriétaire contrôlé par la base (profil candidat) et unicité simple. Les favoris de profils du recruteur (§7.2) auront leur propre table au lot recruteur.

## 2. Offres : statuts et disponibilité

| Statut | Sens | Source |
|---|---|---|
| `DRAFT` | Brouillon, jamais publiée | §7.4 « créer », §15 « publie » |
| `PUBLISHED` | Publiée | §15 |
| `PAUSED` | En pause | §7.4 « mettre en pause », §15 « suspend » |
| `CLOSED` | Clôturée | §7.4, §15 « clôture » |
| `ARCHIVED` | Archivée, retirée de toute liste | Exigence du Lot 3.F (non citée par le CDC : décision ouverte O-036) |

**Offre disponible** (une seule définition, `OPEN_JOB` dans `candidate-jobs.repository.ts`) : `PUBLISHED` et date limite non passée. Pour le candidat, la disponibilité est exposée en `OPEN`, `PAUSED` ou `CLOSED` (clôturée, archivée ou date limite passée), jamais le statut interne.

| | Offre disponible | En pause, clôturée, archivée, expirée | Brouillon |
|---|---|---|---|
| Fil et recherche | Oui | Non | Non |
| Détail | Oui | Seulement si le candidat l'a en favori ou y a postulé (état affiché) ; sinon 404 | Jamais (404) |
| Ajout aux favoris | Oui | Non (409 `job_unavailable`), sauf favori existant (idempotent) | 404 |
| Candidature | Oui | Non (409 `job_unavailable`) | 400 `not_found` |

## 3. Routes (`/v1/candidate/*`, session CANDIDAT obligatoire)

| Méthode et chemin | Rôle | Réponses principales |
|---|---|---|
| `GET /v1/candidate/jobs` | Fil et recherche des offres disponibles | 200 `{ items, nextCursor }` ; 400 paramètre invalide ou inconnu |
| `GET /v1/candidate/jobs/{jobId}` | Détail d'une offre | 200 `{ job }` ; 404 |
| `GET /v1/candidate/favorites` | Mes favoris (plus récents d'abord) | 200 `{ items: [{ job, favoritedAt }], nextCursor }` |
| `POST /v1/candidate/favorites/{jobId}` | Ajouter une offre aux favoris | 201 ajouté ; 200 déjà présent ; 404 ; 409 `profile.required`, `job_unavailable` |
| `DELETE /v1/candidate/favorites/{jobId}` | Retirer un favori | 204 (même absent) |
| `POST /v1/candidate/applications` | Postuler : `{ jobOfferId, videoCvId, attachCv }` | 201 `{ application }` ; 400 ; 409 (section 5) |
| `GET /v1/candidate/applications` | Mes candidatures (plus récentes d'abord) | 200 `{ items, nextCursor }` |
| `GET /v1/candidate/applications/{id}` | Détail, statut, historique | 200 `{ application }` ; 404 |
| `POST /v1/candidate/applications/{id}/withdraw` | Retirer la candidature | 200 ; 404 ; 409 `not_withdrawable` |

Sans session : 401 ; compte recruteur : 403 (`@CandidateOnly()`). Réponses personnelles : `Cache-Control: private, no-store`. Erreurs RFC 9457 avec `errors: [{ path, code }]`.

## 4. Recherche et pagination

- Critères du CDC §6.4 : mot-clé `q` (2 à 64 caractères : intitulé, description, missions, entreprise, libellés FR/AR du métier ; même normalisation que les référentiels : casse, accents, variantes arabes), `occupationId` (un métier, ou une famille avec ses métiers), `cityId`, `contractTypeId`, `maxExperienceYears` (offres exigeant au plus N années ; 0 = débutant ; les offres sans exigence précisée sont incluses). En plus (§7.3) : `regionId`, `remote`.
- Extensibilité : un nouveau critère = un paramètre dans `jobSearchQuerySchema` et une condition dans `CandidateJobsRepository.search`.
- Objets stricts : un paramètre inconnu (dont `candidateId`, `userId`, `ownerId`, `profileOwnerId`) est refusé (400).
- **Pagination par curseur** (`cursor`, `limit` 1 à 50, 20 par défaut) : tri décroissant sur (date, identifiant), ordre total et stable ; une offre publiée pendant la lecture ne crée ni doublon ni saut. Curseur opaque (base64url), refusé s'il est illisible (400 `invalid_cursor`). Mêmes règles pour les favoris et les candidatures.
- **Fil « recommandé »** (§6.4) : **non implémenté**. Le fil présente les offres disponibles les plus récentes ; le score explicable et les recommandations du §8 relèvent d'un lot dédié (D-019).
- Recherche PostgreSQL sans index de texte (D-018) : suffisante au volume du MVP ; index à prévoir avec le module `search`.

## 5. Candidature

### 5.1 Prérequis vérifiés par l'API (dans une transaction)

| Contrôle | Refus |
|---|---|
| Session valide, rôle CANDIDAT | 401, 403 |
| Profil de base existant | 409 `profile.required` |
| Offre existante et publiée au moins une fois | 400 `jobOfferId: not_found` |
| Pas déjà candidat à cette offre | 409 `already_applied` (ou `withdrawn` si la candidature a été retirée) |
| Offre disponible | 409 `job_unavailable` |
| CV vidéo **du candidat connecté** (un identifiant d'un autre candidat est traité comme inconnu) | 400 `videoCvId: not_found` |
| CV vidéo **publié** (règle conservatrice, décision ouverte O-034) | 409 `not_published` |
| CV PDF demandé (`attachCv: true`) : celui du candidat connecté, s'il existe | 409 `cv_missing` |
| Corps strict : aucun champ inconnu (identifiant de candidat, de propriétaire, de fichier, clé de stockage) | 400 `VALIDATION_FAILED` |

Le CV PDF n'a pas d'identifiant (un seul CV par candidat, Lot 3.D) : le client indique seulement s'il le joint ; l'API prend celui du compte de la session. Profil, offre, CV vidéo et CV PDF sont verrouillés en lecture pendant la transaction : aucun ne peut être remplacé ou supprimé entre la vérification et l'enregistrement.

### 5.2 Médias figés

La candidature ne pointe **pas** vers « le CV vidéo actuel » du candidat : elle copie la clé de stockage, le type, la taille, l'empreinte SHA-256, la durée et les dimensions de la vidéo et de sa miniature, ainsi que la clé, la taille, l'empreinte et le nom du CV PDF joint. Conséquences :

- remplacer le CV vidéo (« recommencer ») ou le CV PDF ne change pas les fichiers de la candidature ;
- supprimer le CV vidéo ou le CV PDF du profil ne les retire pas de la candidature : `video_cv_id` devient NULL (information seulement), les objets restent dans le stockage tant qu'une candidature les référence (vue `media_storage_references`) ;
- la base interdit toute modification de l'offre et des médias d'une candidature (déclencheur `applications_guard`).

Correction apportée au Lot 3.D pour cette règle : `CandidateMediaService.discard` ne supprime plus un objet encore référencé (auparavant, la suppression du CV PDF ou du CV vidéo effaçait l'objet immédiatement). Le comportement des Lots 3.D et 3.E est inchangé pour les fichiers non référencés.

Suppression d'un profil (cascade) : les fichiers figés de ses candidatures passent dans la file `media_storage_deletions` et sont purgés quand plus rien ne les référence.

### 5.3 Statuts, historique, retrait

- Statuts du CDC §6.4, exactement : `SENT` (envoyée), `VIEWED` (consultée), `SHORTLISTED` (présélectionnée), `INTERVIEW` (entretien), `HIRED` (retenue), `REJECTED` (refusée), `WITHDRAWN` (retirée). Création : `SENT`.
- Le candidat ne peut que retirer. Les autres transitions relèvent du lot recruteur.
- Dates : `created_at` (envoi), `status_changed_at` (tenue par la base à chaque changement), `withdrawn_at`.
- Historique `application_status_history` : une ligne par création et par changement de statut (ancien, nouveau, date), écrite par la base.
- **Retrait** : possible depuis `SENT`, `VIEWED`, `SHORTLISTED`, `INTERVIEW` ; refusé après une décision finale `HIRED` ou `REJECTED` (409 `not_withdrawable`) ; idempotent pour une candidature déjà retirée ; définitif (la base refuse de quitter `WITHDRAWN`). Règle conservatrice : décision ouverte O-033.
- **Double candidature** : une seule candidature par candidat et par offre, y compris après un retrait (contrainte `applications_candidate_job_key`, 409 `already_applied` ou `withdrawn`). Règle conservatrice : décision ouverte O-032.

## 6. Sécurité et propriété

- Propriétaire toujours déterminé par la session (`@CurrentCandidate()`), jamais par la requête ; toute requête SQL filtrée par `user_id`.
- Candidature ou favori d'un autre candidat : 404 (même réponse qu'une ressource inexistante) ; retrait d'un favori d'un autre candidat : sans effet (204, seul le favori du candidat connecté est visé).
- Médias : uniquement ceux du candidat connecté ; un identifiant de CV vidéo d'un autre candidat est « introuvable ».
- Tests : `apps/api/test/integration/candidate-jobs.int.test.ts` (isolation A/B, recruteur, anonyme, identifiants forgés, médias d'un autre candidat).

## 7. Application mobile

| Écran | Contenu |
|---|---|
| Offres (onglet) | Fil, recherche, filtres (métier, ville, contrat, expérience, télétravail), pagination en fin de liste, tirer pour actualiser, chargement, état vide, erreur avec « Réessayer », lien « Mes favoris » |
| Détail d'une offre | Informations complètes, disponibilité, favori, « Postuler » ou état de la candidature |
| Postuler | 1. profil utilisé ; 2. CV vidéo (publiés) ; 3. CV PDF facultatif ; 4. résumé ; 5. confirmation ; 6. envoi ; 7. confirmation de candidature |
| Candidatures (onglet) | Offre, entreprise, date, statut ; détail |
| Détail d'une candidature | Statut, historique, CV vidéo et CV PDF envoyés, lien vers l'offre, retrait (avec confirmation) |
| Mes favoris | Offres enregistrées, détail, retrait |

- Les listes ne se rechargent au retour sur un écran que si un favori ou une candidature a changé (`markJobsChanged`) : pas de requête répétée inutile.
- Session expirée (401) : retour à la connexion.
- Textes : catalogue français `jobs.*` et `navigation.*`. **Arabe : aucune traduction ajoutée**, le catalogue arabe reste vide tant que O-015 (arabe standard ou darija) n'est pas tranchée ; l'interface arabe affiche le français en mise en page de droite à gauche (comme les lots précédents).
- Mise en page en propriétés logiques (`gap`, rangées qui s'inversent en RTL) ; aucun alignement gauche/droite fixe.

## 8. Décisions ouvertes (non tranchées, règle conservatrice appliquée)

Registre : [TECHNICAL-DECISIONS.md](../TECHNICAL-DECISIONS.md) section 2.

| ID | Question | Mise en œuvre au Lot 3.F |
|---|---|---|
| O-032 | Nouvelle candidature après un retrait ? | Refusée (unicité candidat + offre, retrait compris) |
| O-033 | Jusqu'à quel statut le candidat peut-il retirer ? | Jusqu'à `INTERVIEW` ; pas après `HIRED` ou `REJECTED` |
| O-034 | Quel CV vidéo pour postuler (publié seulement, ou brouillon traité) ? Lien avec A7 (modération) | Publié seulement |
| O-035 | Conservation des fichiers envoyés avec une candidature après suppression par le candidat (lien O-014) | Conservés tant que la candidature existe |
| O-036 | Modèle de l'offre à confirmer au lot recruteur : statut `ARCHIVED`, champs obligatoires (métier, ville, contrat : facultatifs en base), expérience en années, télétravail oui/non, « mobilité » = mobilité géographique exigée, niveau de responsabilité (§7.3) non modélisé | Tel que décrit en sections 1 et 2 |
| O-037 | Candidature avec un profil masqué (`HIDDEN`) : autorisée ? visible par l'entreprise ? (lien A12) | Autorisée ; visibilité côté entreprise : lot recruteur |

Également ouvertes et non modifiées : D-009 (stockage de production), D-010, D-011, O-003, O-025 (vidéo), O-010, O-028, A7, O-014, O-015, O-020.

## 9. Limitations

- **Aucune offre réelle** : la création d'offres relève du lot recruteur. Pour la recette, `choofcv_dev` contient des offres et référentiels **synthétiques** de recette ([recette-3f.md](recette-3f.md)), à supprimer par `cleanup` ; aucune donnée `TEST_`.
- **Référentiels réels absents** (`occupations`, `skills`, etc. : [referentials.md](referentials.md)) : seules les valeurs synthétiques `RECETTE_3F_*` permettent, en développement, les filtres et la publication d'un CV vidéo (donc la candidature).
- Fil non recommandé (§8 : lot dédié) ; pas de notification au changement de statut (lot notifications) ; pas de message système (messagerie).
- Le candidat ne peut pas relire depuis la candidature la vidéo envoyée (lecture par l'entreprise : lot recruteur).
- Arabe : repli sur le français (O-015).

## 10. Recette sur appareil

Procédure : [LOCAL-RUNBOOK.md](../LOCAL-RUNBOOK.md) section 14.8. Données de recette synthétiques dans `choofcv_dev` (autorisation du 29/09/2026) : [recette-3f.md](recette-3f.md).

## 11. Résultats des contrôles (29/09/2026)

| Contrôle | Résultat |
|---|---|
| Intégration API complète (PostgreSQL 18.6 et SeaweedFS jetables) | 256/256, 13 fichiers, 0 échec, 0 ignoré ; dont Lot 3.F 32/32, migrations 10/10, photo et CV 21/21, CV vidéo 23/23 |
| Unitaires API | 142/142 (dont Lot 3.F 11) |
| Mobile | 98/98 (dont Lot 3.F 12) |
| Scripts | 22/22 |
| Format, lint, vérification des types, build API | OK |
| Export Expo iOS et Android | OK |
| Licences | 761 paquets, 0 non autorisé |
| `choofcv_dev` | Aucune donnée `TEST_` ; migration 3.F appliquée le 29/09/2026 ; données de recette synthétiques ([recette-3f.md](recette-3f.md)) |

Premier passage de la suite complète : 255/256. Le test `commande db/cli.ts` supposait que la migration 3.E était la dernière ; il a été mis à jour pour la migration 3.F (le code était correct).

**Non réalisé** : recette sur appareil réel des écrans du Lot 3.F (section 10), et tests de rendu des écrans (pas d'outil de test d'interface retenu : D-028).
