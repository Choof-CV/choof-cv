# Espace recruteur : entreprise, offres, candidatures reçues (Lot 4)

| Élément | Valeur |
|---|---|
| Migration | [`20261002090000000_lot4_recruiter_company.sql`](../../apps/api/db/migrations/20261002090000000_lot4_recruiter_company.sql) |
| Source | CDC §7.1 (compte entreprise), §7.4 (offres et suivi des candidatures), §13 (Entreprise, Offre, Candidature), §11 (sécurité), §15 (« Offre », « Candidature ») |
| Code API | `apps/api/src/recruiter/`, `apps/api/src/auth/recruiter-*.ts` |
| Code mobile | `apps/mobile/src/services/recruiter/`, `apps/mobile/src/screens/recruiter/` |
| Complète | Lot 3.F ([jobs-applications.md](jobs-applications.md)) : même modèle d'offre et de candidature, rien n'est dupliqué |
| Hors périmètre | Traitement de la vérification par l'administrateur (§10, lot administration) ; invitations à un entretien ou demandes d'information (§7.4, §9 : messagerie et notifications) ; fil de découverte des candidats (§7.2) ; collaborateurs multiples (§7.1, évolution) ; publicité (§7.5) |

## 1. Modèle

| Table ou colonne | Rôle |
|---|---|
| `companies` (complétée) | Fiche §7.1 : raison sociale, secteur, ville, taille (tranches **provisoires**, O-040), présentation, site, réseaux (5 adresses https au plus), logo (stockage privé, mêmes contrôles que la photo de profil), statut de vérification (`PENDING`, `VERIFIED`, `REJECTED`, `RESTRICTED`) et date de vérification. |
| `company_members` (complétée) | Représentant §7.1 : prénom, nom, fonction, adresse électronique et téléphone professionnels. **Un recruteur = une entreprise** (index unique) ; une entreprise a un membre au MVP. |
| `recruiter_settings` | Réglage §7.1 / §10 : plafond d'offres ouvertes d'une entreprise non vérifiée. **NULL = aucun plafond**, en attente de la valeur (O-038). |
| `application_status_history.changed_by` | Auteur de chaque changement de statut (§11 journalisation) : candidat (envoi, retrait) ou membre de l'entreprise ; renseigné par la transaction (`choofcv.actor`). |
| `application_notes` | Notes internes §7.4 : jamais exposées au candidat. |
| `media_storage_references` (redéfinie) | Ajoute les logos : un logo référencé n'est jamais purgé ; logo remplacé ou supprimé mis en file (déclencheur `companies_released_logo`). |

## 2. Routes (`/v1/recruiter/*`, session RECRUTEUR obligatoire)

| Méthode et chemin | Rôle |
|---|---|
| `GET / POST / PUT /company` | Fiche de l'entreprise du recruteur (création par le représentant ; une seule) |
| `PUT / DELETE / GET /company/logo` | Logo (JPEG, PNG, WebP ; 5 Mio) |
| `GET / POST /jobs` | Offres de l'entreprise (filtre de statut, pagination par curseur) ; création en brouillon |
| `GET / PUT /jobs/{jobId}` | Détail, modification (brouillon, publiée ou en pause) |
| `POST /jobs/{jobId}/publish · pause · resume · close · archive · duplicate` | Cycle de vie §7.4 |
| `GET /jobs/{jobId}/applications` | Candidatures reçues pour l'offre (filtre de statut, pagination) |
| `GET /jobs/{jobId}/applications/export` | Export CSV §7.4 |
| `GET /applications/{id}` | Détail : profil, fichiers envoyés, historique, notes ; « envoyée » devient « consultée » |
| `POST /applications/{id}/status` | Changement de statut |
| `POST /applications/{id}/notes` | Note interne |
| `GET /applications/{id}/video · thumbnail · cv · photo` | Fichiers envoyés (vidéo 200 ou 206 avec `Range`) et photo actuelle du candidat |

Sans session : 401 ; compte candidat : 403 ; recruteur sans entreprise : 409 `company.required` (sauf la fiche). Réponses personnelles : `Cache-Control: private, no-store`. Ajout aux référentiels : `GET /v1/referentials/sectors` (secteurs actifs, fiche entreprise).

## 3. Offres (§7.4)

| Action | Statut de départ | Arrivée | Conditions |
|---|---|---|---|
| Créer | — | `DRAFT` | intitulé et description |
| Modifier | `DRAFT`, `PUBLISHED`, `PAUSED` | inchangé | une offre publiée ou en pause reste publiable |
| Publier | `DRAFT` | `PUBLISHED` | métier, ville, type de contrat ; date limite absente ou future ; plafond des entreprises non vérifiées (O-038) |
| Mettre en pause | `PUBLISHED` | `PAUSED` | — |
| Reprendre | `PAUSED` | `PUBLISHED` | mêmes conditions que publier |
| Clôturer | `PUBLISHED`, `PAUSED` | `CLOSED` | — |
| Archiver | `DRAFT`, `CLOSED` | `ARCHIVED` | — |
| Dupliquer | tout statut | nouveau `DRAFT` | champs et critères copiés, jamais les candidatures ni les dates |

Critères obligatoires ou souhaités : compétences (validées) et langues (niveau minimum facultatif). Ce que publie l'entreprise est exactement ce que voit le candidat (Lot 3.F) : une offre en pause, clôturée, archivée ou dont la date limite est passée disparaît du fil et refuse les candidatures.

Les champs exigés pour publier (métier, ville, contrat) sont une mise en œuvre de O-036 (à confirmer par Choof CV).

## 4. Candidatures reçues

- **Accès** : uniquement les candidatures aux offres de l'entreprise du recruteur ; toute autre est « introuvable » (404), y compris ses fichiers.
- **Profil** : le profil Choof CV du candidat (identité, titre, ville, mobilité, disponibilité, types de poste, expériences, formations, compétences, langues, présence d'une photo) est communiqué à l'entreprise à laquelle il a postulé, **quelle que soit la visibilité choisie** : le CDC §6.4 fait du profil une partie de la candidature (interprétation appliquée pour O-037, à confirmer). La visibilité n'est pas renvoyée. **Aucune coordonnée** du candidat (adresse, téléphone) n'est exposée (A12, §7.1 : accès après vérification, lot ultérieur).
- **Fichiers** : ceux figés à la candidature (Lot 3.F) : vidéo (lecture progressive, `Range`), miniature, CV PDF (pièce jointe) ; photo : la photo actuelle du profil.
- **Candidature retirée** : statut et historique visibles ; profil et fichiers ne sont plus communiqués (règle conservatrice, O-041) ; exclue de l'export.
- **Statuts** (O-039, règle conservatrice) :

| Statut actuel | Statuts que l'entreprise peut donner |
|---|---|
| `SENT` | `VIEWED` (automatique à la première ouverture), `SHORTLISTED`, `INTERVIEW`, `HIRED`, `REJECTED` |
| `VIEWED` | `SHORTLISTED`, `INTERVIEW`, `HIRED`, `REJECTED` |
| `SHORTLISTED` | `INTERVIEW`, `HIRED`, `REJECTED` |
| `INTERVIEW` | `HIRED`, `REJECTED` |
| `HIRED`, `REJECTED`, `WITHDRAWN` | aucun (définitifs) |

  `SENT` (création) et `WITHDRAWN` (retrait) restent réservés au candidat. Chaque changement est inscrit dans l'historique avec son auteur ; le candidat voit le nouveau statut (§15 « les deux parties voient le bon statut »). Le passage en « entretien » ne convoque pas le candidat : l'invitation (§7.4, §9) relève du lot invitations et messagerie.
- **Notes internes** : texte de 2 000 caractères au plus, auteur et date ; jamais dans les réponses candidat.
- **Export** : CSV UTF-8 (avec BOM), séparateur virgule, candidatures non retirées : identifiant, prénom, nom, titre, ville, statut (code), date, titre du CV vidéo, CV PDF joint (oui/non). Aucune coordonnée ; cellules commençant par `=`, `+`, `-`, `@` neutralisées (injection de formules).

## 5. Sécurité

- Entreprise TOUJOURS retrouvée à partir du compte de la session (`company_members.user_id`), jamais d'un identifiant fourni ; objets stricts partout (identifiant d'entreprise, de recruteur, de statut forgé : 400).
- Chaque requête SQL est filtrée par l'entreprise (`company_id`) ; les candidatures par la jointure sur l'offre de l'entreprise.
- Tests : `apps/api/test/integration/recruiter.int.test.ts` (anonyme, candidat, recruteur sans entreprise, isolation entre recruteurs, identifiants forgés, fichiers privés), `apps/api/test/recruiter.test.ts` (OpenAPI : toutes les routes protégées, aucun identifiant d'entreprise en paramètre).

## 6. Mobile

| Onglet ou écran | Contenu |
|---|---|
| Profil (espace recruteur) | Création et modification de la fiche entreprise et du représentant, logo, statut de vérification, offres ouvertes et plafond |
| Offres | Liste des offres (filtre de statut, pagination, actualisation), « Nouvelle offre » |
| Candidatures | Choix d'une offre, puis ses candidatures reçues (filtre de statut) |
| Détail d'une offre | Statut, actions de cycle de vie (avec confirmation), modifier, dupliquer, candidatures, export CSV |
| Éditeur d'offre | Tous les champs et critères |
| Détail d'une candidature | Profil, CV vidéo (lecteur), CV PDF (ouverture), photo, statut et historique, changement de statut (confirmation), notes internes |

Textes : catalogue français `recruiter.*` ; arabe : repli sur le français (O-015).

## 7. Décisions ouvertes

| ID | Question | Mise en œuvre |
|---|---|---|
| **O-038** | **Plafond d'offres ouvertes d'une entreprise non vérifiée (§7.1 « publication illimitée » après vérification)** : valeur à fixer | Mécanisme en place (`recruiter_settings`) ; **aucun plafond** tant que la valeur n'est pas décidée |
| O-039 | Transitions de statut permises à l'entreprise | Vers l'avant uniquement ; retenue, refusée, retirée définitives ; « consultée » automatique |
| O-040 | Tranches de taille d'entreprise | 1–9, 10–49, 50–249, 250+ (provisoires) |
| O-041 | Candidature retirée : ce que voit encore l'entreprise | Statut et historique seulement |
| O-036, O-037 | Champs exigés pour publier ; profil masqué et candidature | Métier, ville, contrat ; profil communiqué à l'entreprise destinataire (CDC §6.4) |

Également : A12 (coordonnées des candidats : jamais exposées ici), O-023 (identifiant légal pour la vérification), vérification par l'administrateur (lot administration).

## 8. Recette sur appareil

Procédure : [LOCAL-RUNBOOK.md](../LOCAL-RUNBOOK.md) section 14.9.
