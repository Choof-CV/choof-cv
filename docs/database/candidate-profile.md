# Profil candidat — compétences proposées, niveau des langues, photo, CV PDF et CV vidéo (Lots 3.C à 3.E)

| Élément | Valeur |
|---|---|
| Migrations | [`20260928150000000_lot3c_candidate_profile_sections.sql`](../../apps/api/db/migrations/20260928150000000_lot3c_candidate_profile_sections.sql), [`20260928180000000_lot3c_candidate_skill_proposals.sql`](../../apps/api/db/migrations/20260928180000000_lot3c_candidate_skill_proposals.sql), [`20260929090000000_lot3d_candidate_media.sql`](../../apps/api/db/migrations/20260929090000000_lot3d_candidate_media.sql), [`20260930090000000_lot3e_video_cvs.sql`](../../apps/api/db/migrations/20260930090000000_lot3e_video_cvs.sql) |
| Source | CDC §6.2 : « tags sélectionnables et ajout manuel contrôlé » ; « langue et niveau déclaré » |
| Code | `apps/api/src/candidate-profile/candidate-sections.*` ; mobile `apps/mobile/src/services/candidateSections/` |

## 1. Compétences : catalogue et propositions

Deux notions distinctes :

| | Catalogue officiel | Proposition du candidat |
|---|---|---|
| Table | `skills` (LOT 08), liée au profil par `candidate_skills` (3.C) | `candidate_skill_proposals` |
| Contenu | Compétences contrôlées (`APPROVED` sélectionnables, actives) | Texte libre saisi par un candidat, absent du catalogue |
| Visible dans `GET /v1/referentials/skills` | Oui (APPROVED et actives) | **Jamais** |
| Tag du profil | Oui | **Non** (affichée à part, « en attente de validation ») |

Règles des propositions :

- propriétaire : le candidat de la session (clé étrangère vers `candidate_profiles`, suppression en cascade, propriétaire immuable) ;
- libellé : une ligne, 2 à 80 caractères, au moins une lettre ou un chiffre, sans caractère de contrôle, espaces réduits ;
- `normalized_label` : colonne **générée par PostgreSQL** avec la normalisation de recherche des référentiels (Lot 3.A.2 : casse, accents français, ligatures, variantes et diacritiques arabes) puis espaces réduits ;
- doublons : index unique `(user_id, normalized_label)` pour les statuts `PENDING` et `APPROVED` ; une proposition identique à une compétence du catalogue (libellé FR/AR ou synonyme, normalisés) est refusée : le candidat la sélectionne dans le catalogue ;
- statut : `PENDING` à la création ; `APPROVED` et `REJECTED` sont réservés à la **modération, non implémentée** (lot Admin ultérieur). Rien ne transforme automatiquement une proposition en compétence du catalogue ;
- retrait par le candidat : proposition `PENDING` ou `REJECTED` ; une proposition `APPROVED` n'est pas retirable.

## 2. Niveau déclaré des langues — échelle PROVISOIRE

Le CDC demande un « niveau déclaré » sans fixer d'échelle. La représentation actuelle est une **décision provisoire**, non une exigence du CDC, à confirmer par Choof CV :

| Valeur | Libellé FR | Ordre |
|---|---|---|
| `BASIC` | Notions | 1 |
| `INTERMEDIATE` | Intermédiaire | 2 |
| `FLUENT` | Courant | 3 |
| `NATIVE` | Langue maternelle | 4 |

Sources de la liste (à modifier ensemble) : contrainte `candidate_languages_level_check`, `LANGUAGE_LEVELS` de l'API (`candidate-sections.schemas.ts`) et de l'application mobile (`candidateSections/types.ts`), libellés `sections.languages.levels.*`.

Changement d'échelle (ex. CECR A1–C2 + langue maternelle) : une **nouvelle** migration, sans modifier les migrations existantes, qui dans une même transaction :

1. supprime la contrainte `candidate_languages_level_check` ;
2. convertit les valeurs existantes selon une table de correspondance validée par Choof CV (ex. `BASIC` → `A2`) ;
3. ajoute la nouvelle contrainte ;

puis mise à jour des deux listes `LANGUAGE_LEVELS` et des libellés, dans la même livraison.

## 3. Photo de profil et CV PDF (Lot 3.D)

CDC §6.2 : photo facultative, « CV PDF facultatif » ; §11 : « stockage privé des médias ». Vidéo (§6.3) : hors périmètre.

### 3.1 Modèle de données

| Table | Rôle |
|---|---|
| `candidate_media` | Fichier actif : clé primaire `(user_id, purpose)` — **au plus une photo et un CV par candidat** ; `purpose` ∈ {`PROFILE_PHOTO`, `CV_PDF`} ; `storage_key` (unique, générée par le serveur : `candidate-media/<uuid>`, jamais un nom de fichier) ; `mime_type` validé ; `size_bytes` ; `width`/`height` (photo) ; `original_filename` (CV, nettoyé, affichage seulement) ; `sha256` ; horodatages. Lien vers `candidate_profiles` (suppression en cascade), propriétaire immuable. |
| `media_storage_deletions` | File des objets de stockage à supprimer : clé libérée (`REPLACED`, `DELETED`, y compris par cascade) ou envoi en cours (`UPLOAD_PENDING`). Alimentée par un déclencheur sur `candidate_media` dans la même transaction que la modification. |

Les octets des fichiers ne sont **jamais** dans PostgreSQL : seulement dans le stockage objet.

### 3.2 Formats et limites (vérifiés par l'API sur le contenu réel)

| | Photo | CV |
|---|---|---|
| Formats | JPEG, PNG, WebP (signature du fichier) | PDF (`%PDF-x.y` au début, `%%EOF` dans les 1 024 derniers octets) |
| Taille maximale | 5 Mio | 10 Mio |
| Autres contrôles | 64 à 10 000 pixels de côté, 50 mégapixels au plus (lus dans les en-têtes, sans décodage) | contenu non analysé (pas d'extraction, d'OCR ni d'IA) |
| Type et extension déclarés | doivent être cohérents avec le contenu (type neutre `application/octet-stream` ou nom sans extension acceptés) | idem |
| Métadonnées | JPEG : segments EXIF/XMP (dont la position GPS), IPTC et commentaires retirés avant stockage ; PNG et WebP stockés tels quels | nom d'affichage nettoyé (dernier segment, sans caractère de contrôle ni d'inversion de sens, caractères réservés remplacés, 150 caractères, extension `.pdf`) |

Réponses : 400 `VALIDATION_FAILED` (fichier absent ou vide) ; 400 `BAD_REQUEST` (champ en trop dans le formulaire, dont tout identifiant de propriétaire) ; 413 `PAYLOAD_TOO_LARGE` ; 415 `UNSUPPORTED_MEDIA_TYPE` ; 422 `UNPROCESSABLE_CONTENT` (`type_mismatch`, `invalid_content`, `dimensions`) ; 409 `CONFLICT` (`profile.required`) ; 503 `SERVICE_UNAVAILABLE` (`storage_unavailable`).

### 3.3 Remplacement et suppression (aucun orphelin, aucune référence cassée)

1. Validation complète du fichier.
2. Nouvelle clé inscrite `UPLOAD_PENDING` dans la file.
3. Écriture de l'objet. Échec : objet et clé retirés ; **l'ancien fichier reste actif** (503).
4. Transaction : nouvelle référence, envoi confirmé ; l'ancienne clé passe en file (`REPLACED`). Échec : le nouvel objet est supprimé, l'ancien reste actif.
5. **Seulement ensuite**, suppression de l'ancien objet ; en cas d'échec, sa clé reste en file.

Suppression : la référence est retirée (clé en file, même transaction), puis l'objet est supprimé — sauf s'il est encore référencé, notamment par une candidature qui l'a figé (Lot 3.F, [jobs-applications.md](jobs-applications.md) section 5.2) : il reste alors en file jusqu'à ce que plus rien ne le référence. Suppression d'un profil (cascade) : les clés de ses fichiers sont mises en file par le déclencheur. La file est purgée à chaque envoi ou suppression (10 clés au plus par appel) ; les envois non confirmés sont purgés après 15 minutes ; une clé encore référencée n'est jamais supprimée. **Tâche planifiée de purge : non créée** (à prévoir avec la suppression de compte, qui n'existe pas encore).

### 3.4 Sécurité

- Routes `/v1/candidate/profile/{photo,cv}` et `…/content` : session obligatoire, rôle CANDIDAT, propriétaire = compte de la session (3.A.3) ; aucun identifiant de candidat dans l'adresse ; champs du formulaire limités au seul fichier.
- Contenu servi uniquement par l'API (`Cache-Control: private, no-store`), jamais d'adresse publique ni d'accès anonyme au stockage. URLs présignées : non utilisées à ce stade (D-009).
- Clés de stockage générées par le serveur ; nom d'origine jamais utilisé comme chemin ; téléchargement du CV en pièce jointe (`filename*` UTF-8).

### 3.5 Configuration et décisions ouvertes

- Développement : SeaweedFS local (D-041), variables `MEDIA_S3_*` (`.env.example`, [LOCAL-RUNBOOK.md](../LOCAL-RUNBOOK.md) section 14.7). Client S3 minimal intégré (signature SigV4, sans SDK), compatible avec tout service S3 acceptant l'adressage par chemin.
- **Stockage de production : TBD / décision produit-infrastructure à confirmer (D-009)**. Aucun fournisseur ni coût retenu.
- Antivirus des CV PDF : O-020 (ouverte).
- Durée de conservation après suppression de compte : O-014 (ouverte).

## 4. CV vidéo (Lot 3.E)

CDC §6.3. Routes : `/v1/candidate/video-cvs` (liste, envoi, lecture, métadonnées, publication, archivage, suppression, `…/{id}/video`, `…/{id}/thumbnail`) et `/v1/candidate/video-cv-settings`.

### 4.1 Modèle

| Table | Rôle |
|---|---|
| `video_cvs` | CV vidéo : propriétaire (profil candidat, cascade, immuable), statut, titre, catégorie métier (`occupations`), clés de la vidéo et de la miniature (stockage privé du Lot 3.D), type, taille, empreinte, durée, dimensions d'affichage, miniature, motif de refus, tentatives de traitement, dates de traitement, de publication et d'archivage. **Un seul CV vidéo non archivé par candidat** (index unique partiel). |
| `video_cv_skills` | Compétences mises en avant (référentiel `skills`, APPROVED et actives à l'enregistrement), 10 au plus. |
| `video_cv_settings` | Paramètres réglables par l'administration : durées minimale et maximale (valeurs de départ 30 et 90 s, recommandation du CDC ; durée minimale : O-028). Modifiables en base, sans redéploiement ; interface d'administration : lot ultérieur. |
| `media_storage_references` (vue) | Toutes les clés encore référencées (photo, CV PDF, vidéo, miniature) : jamais supprimées par la purge. |

Statuts (CDC, exactement) : `DRAFT` (brouillon, traité), `PROCESSING` (en cours de traitement), `PUBLISHED` (publié), `REFUSED` (refusé ; motif codé `PROCESSING_FAILED`, refus de modération : A7, lot ultérieur), `ARCHIVED` (archivé).

Transitions : envoi → `PROCESSING` → `DRAFT` (vérifiée) ou `REFUSED` ; `DRAFT` complet (titre, catégorie, au moins une compétence) → `PUBLISHED` ; « recommencer » (nouvelle vidéo) depuis `DRAFT`, `PUBLISHED` ou `REFUSED` → `PROCESSING` (publication retirée) ; archivage depuis `DRAFT`, `PUBLISHED` ou `REFUSED` ; suppression à tout moment. Publication directe tant que A7 (pré-modération) n'est pas tranchée.

### 4.2 Fichiers et contrôles

- Vidéo MP4 ou MOV **lue dans son contenu** (conteneur ISO BMFF : `ftyp`, `moov/mvhd`, `trak/tkhd`, `hdlr`), sans dépendance ni décodage : durée, dimensions, rotation. Refus : vide, autre format (415), type ou extension trompeurs, structure invalide, durée hors des limites réglées (tolérance d'une seconde au-delà du maximum), **vidéo non verticale** (hauteur ≤ largeur, rotation appliquée ; cible 9:16 ; vidéos paysage : O-010) (422), plus de 100 Mio (413).
- Miniature générée par l'application (première seconde, JPEG), contrôlée comme une photo (métadonnées JPEG retirées).
- 100 Mio : plafond technique d'un envoi qui transite par l'API ; envoi reprenable direct vers le stockage : D-012 (à valider).
- Lecture privée par l'API uniquement, avec la session, en entier ou par plages (`Range`, réponses 206) pour les lecteurs vidéo ; aucune adresse publique.

### 4.3 Traitement en arrière-plan

- Interface `VideoProcessor` (point d'extension du fournisseur vidéo, D-010 / O-003). Implémentation actuelle : **vérification** de l'objet stocké (relu et recontrôlé), puis `DRAFT`. **Aucun transcodage, aucune compression côté serveur, aucun rendu adaptatif (HLS)** : D-010, D-011, O-003, O-025 à décider.
- Exécution dans le processus de l'API, sans attendre la réponse HTTP ; reprise des vidéos restées en traitement au démarrage et toutes les 60 s ; 3 tentatives en cas de stockage indisponible, puis `REFUSED`. File de travaux dédiée (worker, Valkey/BullMQ) : lot ultérieur.
- Compression : sur l'appareil seulement — import iOS réencodé en 720p, enregistrement iOS en qualité moyenne ; **Android : fichier envoyé tel quel**.

### 4.4 Cohérence base / stockage

Même principe que la photo (section 3.3) : clés « en attente » avant écriture, référence en transaction, anciens objets supprimés seulement après ; suppression et cascade du profil mettent les clés en file (déclencheur `video_cvs_released_keys`) ; purge progressive.

### 4.5 Hors périmètre du lot, décisions ouvertes

Sous-titres automatiques (« en évolution ») et saisie manuelle (A6, post-MVP) : non implémentés. Fournisseur vidéo, transcodage, streaming adaptatif, conservation des originaux (O-003, O-025, D-010, D-011), envoi reprenable (D-012), modération avant publication (A7, LOT 17), vidéos paysage (O-010), durée minimale (O-028), lecture par les recruteurs (visibilité, lots recruteur).

## 5. Envoi des fichiers depuis l'application (Expo SDK 57)

Expo SDK 57 remplace le `fetch` global de React Native par `expo/fetch`, qui **refuse les pièces multipart au format React Native `{ uri, name, type }`** (échec avant tout envoi, affiché « Serveur injoignable »). Constaté sur iPhone au Lot 3.D ; les tests Node ne le révèlent pas.

- Tout fichier envoyé par l'application passe par `apps/mobile/src/services/api/nativeFilePart.ts` (`appendDeviceFile`) : pièce `{ name, type, bytes() }` (`services/api/filePart.ts`), contenu lu avec `expo-file-system` au moment de l'envoi. Utilisé pour la photo, le CV PDF, la vidéo et sa miniature ; à réutiliser pour tout nouvel envoi de fichier.
- Le `fetch` d'Expo encode le nom de chaque pièce (`encodeURIComponent`) : l'API le décode pour le nom affiché du CV (`decodeTransportFilename`).
- Le contenu est lu en mémoire avant l'envoi (100 Mio au plus pour une vidéo) ; envoi reprenable direct vers le stockage : D-012.

## 6. État de validation des lots 3.D et 3.E (29/09/2026)

### 6.1 Tests automatisés (tous verts)

| Contrôle | Résultat |
|---|---|
| Tests unitaires API | 131/131 |
| Tests d'intégration API (PostgreSQL 18.6 et SeaweedFS jetables) | 224/224 (12 fichiers), dont photo et CV 21/21, CV vidéo 23/23, stockage S3 4/4, migrations 10/10 |
| Tests mobile | 86/86 |
| Tests des scripts | 22/22 |
| Format, lint, vérification des types, build API | OK |
| Licences | 761 paquets, 0 non autorisé |

### 6.2 Recette sur appareil réel (iPhone, Expo Go, API de développement et `choofcv_dev`)

Recette déroulée par l'utilisateur après la correction de l'envoi multipart (section 5). Résultats déclarés par l'utilisateur ; l'ajout de la photo et du CV PDF est en outre constaté en base et dans le stockage (vrai JPEG 1044×1024, vrai PDF de 224 Ko, objets intacts).

| Lot 3.D | Résultat | Lot 3.E | Résultat |
|---|---|---|---|
| Photo affichée | OK | Enregistrement vidéo | OK |
| Changement de photo | OK | Aperçu | OK |
| Suppression de la photo | OK | Envoi | OK |
| CV PDF affiché | OK | Traitement (`PROCESSING`) | OK |
| Ouverture du PDF | OK | Brouillon (`DRAFT`) | OK |
| Remplacement du PDF | OK | Lecture | OK |
| Suppression du PDF | OK | Remplacement / import | OK |
| Cas d'erreur | OK | Archivage | OK |
| | | Suppression | OK |
| | | Vidéo horizontale refusée | OK |
| | | Vidéo de moins de 30 s refusée | OK |

Non déroulé sur appareil : Android (couvert par les tests automatisés seulement) ; publication d'un CV vidéo (référentiels `occupations` et `skills` vides dans `choofcv_dev`, voir 6.4 ; transitions de publication couvertes par les tests d'intégration).

### 6.3 Verdicts

- **3.D VALIDÉ** — tests automatisés verts et recette iPhone confirmée.
- **3.E VALIDÉ** — tests automatisés verts et recette iPhone confirmée, avec les décisions ouvertes et limitations de la section 6.4, **non bloquantes pour le lot**.

### 6.4 Décisions ouvertes et limitations connues (non bloquantes, restent ouvertes)

| Sujet | État | Référence |
|---|---|---|
| Compression et transcodage côté serveur | Non implémentés : `VideoProcessor` vérifie seulement le fichier stocké ; fournisseur vidéo à choisir | D-010, O-003, O-025 |
| Streaming adaptatif (HLS) | Non implémenté : lecture privée par l'API, par plages (206) | D-011 |
| Compression sur l'appareil | iOS : import réencodé en 720p, enregistrement en qualité moyenne ; **Android : fichier envoyé tel quel** | D-010 |
| Envoi reprenable direct vers le stockage | Non implémenté : envoi par l'API, 100 Mio au plus, lu en mémoire | D-012 |
| Référentiels réels (`occupations`, `skills`) | Absents de `choofcv_dev` (sources non validées) : publication non testable sur appareil ; aucune donnée de test insérée | [referentials.md](referentials.md) |
| Sous-titres | Automatiques « en évolution », saisie manuelle post-MVP : non implémentés | A6 |
| Modération avant publication | Publication directe tant que non tranchée | A7 |
| Vidéos paysage, durée minimale | Paysage refusé ; minimum de départ 30 s réglable | O-010, O-028 |
| Stockage de production, antivirus des CV, conservation | Non retenus | D-009, O-020, O-014 |
