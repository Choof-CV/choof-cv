# Stabilisation mobile iPhone / Expo Go

Date : **6 octobre 2026**. Dépôt : `C:\Users\omare\Desktop\CHOOFCV-auth`.
Source de vérité : **CDC CHOOF CV v1.0 du 18 septembre 2026**, document original `Cahier_des_charges_Choof_CV (1).docx` du Desktop ; rapports `LOCAL-CDC-GAPS-REPORT.md` et `LOCAL-MVP-ACCEPTANCE-REPORT.md` lus avant modification.

**V1 : NOT READY. Aucun REAL IPHONE PASS revendiqué.** Aucun iPhone connecté à Metro pendant cette session. La lecture native du nouveau rendu vidéo reste à accepter physiquement. L’adresse API LAN demandée n’est actuellement pas joignable.

## Départ, périmètre et Git

- HEAD/branche initiaux : `4730be5e4510cea7cbd123b2c89e5d3d27b7fcad`, `main`.
- État initial mesuré : **140 tracked modifiés, 223 untracked, 0 staged**. Ces nombres décrivent ce lot, après le durcissement précédent ; le contexte historique 134/205 n’est pas repris comme mesure actuelle.
- Empreintes SHA-256 de 576 fichiers au départ, utilisées pour isoler ce lot du worktree déjà dirty.
- État final mesuré avant clôture : **144 tracked modifiés, 228 untracked, 0 staged**, HEAD/branche inchangés.
- Aucun commit, push, changement de branche, reset, stash, revert, suppression de fichier ou nettoyage du worktree.

Inspectés : navigation par rôle ; inscription/lecture des documents/consentements ; connexion/vérification/session ; profils candidat et entreprise ; picker/multipart/lecture vidéo ; jobs/candidatures/favoris ; feed recruteur et filtres responsabilité/domaine ; messagerie ; erreurs, permissions, push et FR/AR/RTL.
Code métier API, DB/migrations, six poids de matching, catalogue AR et configuration Expo/native conservés. Poids inchangés : skills 30 %, métier/secteur 20 %, location/mobility 15 %, experience 15 %, availability 10 %, languages/education 10 %. Seules quatre fixtures API corrigées après échec de la régression complète ; aucune règle métier assouplie. Aucun HLS, campagne, KPI, live ou recruteur web ajouté.

## Problèmes reproduits, causes et corrections

| Problème | Preuve / reproduction | Cause | Correction et limite de validation |
| --- | --- | --- | --- |
| Timeout inefficace après réception des headers | Serveur HTTP réel : headers immédiats, corps retardé 500 ms, budget 100 ms. Avant correction : 12 PASS / 1 FAIL ; succès reçu après environ 534 ms. | Timer annulé après `fetch`, avant lecture du corps. | Timer maintenu pendant `response.text()` ; interruption classée `timeout`, non `parse`. Test après correction : timeout vers 103 ms ; suite ciblée alors 13/13 PASS. |
| Recherche métier/skills vidéo répétée | Callback recréé à chaque rendu, dépendance de l’effet ; exécution du véritable TSX avec ordonnanceur de hooks déterministe. | Résultat → rendu → nouvelle fonction → nouvelle recherche. | `useCallback([token])` ; une seule requête, résultat conservé, spinner arrêté. Deux tests métadonnées passent. Ordonnanceur/vues natifs substitués, pas de preuve iPhone. |
| Recherche échouée présentée comme aucun résultat | Réponse API en erreur convertie en `[]`. Test du composant avec erreur réseau. | Fallback trompeur. | Erreur FR explicite, pas de faux état vide, loading terminé ; nouvelle saisie pour réessayer. Même distinction ajoutée aux villes/skills/métiers des formulaires et filtres examinés. |
| Spinner ville après effacement rapide | Saisir deux lettres puis effacer avant 300 ms ; test du vrai `CityPicker` compilé. | Cleanup annule le timer, branche courte ne remet pas `searching` à false. | Loading arrêté, requête annulée. Deux tests ville : annulation et erreur distincte de « aucune ville ». |
| Actions simultanées avant rendu React | Deux appels synchrones pendant une requête contrôlée encore en attente. | État `loading` seul ne verrouille pas immédiatement les callbacks. | Verrou synchrone par écran pour auth, profils/visibilité/logo, candidature, picker/upload/actions vidéo, texte/fichier, sauvegarde offre/Speed Meeting existants. Deux tests : un seul appel pendant l’attente ; retry possible après succès/rejet. Pas une preuve de double tap physique. |
| Retry vidéo rejeté sans gestion | Test du vrai `FeedVideo` avec `replaceAsync` natif substitué et rejeté. | Promesse lancée sans handler ; effet de lecture non déclenché au retour prêt. | Échec visible, retry concurrent empêché, nouvelle tentative possible ; reprise selon état du feed lorsque le lecteur est prêt. Erreurs d’un ancien lecteur ignorées. Un test passe ; AVPlayer non exécuté. |
| Relectures concurrentes ou obsolètes | Inspection intervalles 4 s/5 s sans invalidation des réponses après navigation/nouveau chargement. | Polling indépendant et aucune génération. | Relectures concurrentes vidéo/messagerie évitées ; générations invalidées au cleanup ; ancienne réponse de candidature ignorée. Intégration typecheck/lint ; gestes de navigation arrière restent manuels. |
| Lecture messagerie non réessayée après échec | `lastSeen` modifié avant confirmation de `/read`. | État optimiste empêche une nouvelle tentative pour le même message. | Mise à jour après succès uniquement ; erreur de polling/read visible, historique conservé. Badges sur iPhone à accepter manuellement. |
| Référentiels échoués présentés comme vides | Régions/secteurs et choix de filtres convertis en tableaux vides malgré erreur API. | Fallbacks d’affichage. | Erreur avec retry pour profil/entreprise, préférences, formulaires offre/Speed Meeting, contrats et référentiels de découverte ; recherches affichent l’échec. Les véritables taxonomies vides restent vides. UI physique restante. |
| Destination API locale au téléphone | Test localhost, variantes IPv4/IPv6 loopback et wildcard, sans requête réseau. | Client générique utile aussi aux tests/console. | Politique activée uniquement sur singleton mobile ; configuration refusée avant appel, URLs média indisponibles si refus. Client générique/console conservés. `.6` accepté et inchangé. |
| Régression complète : 4 fixtures échouent au setup | Première exécution : 24 fichiers, 377 tests PASS, 67 SKIPPED, 4 suites FAIL ; publication retourne 409, attendu 200. | Entreprises non vérifiées, plafond non configuré : refus API conforme à O-038. **Pas une panne Docker.** | Plafond **synthétique 100**, uniquement dans quatre bases de test jetables. Aucune configuration de l’application réelle ou décision commerciale modifiée. Résultat de réexécution ci-dessous. |
| API LAN `.6` inaccessible | Localhost HTTP 200 `database:up` ; `.6:3000/health` expire ; IP Wi-Fi réelle `.161/24`. | DHCP du PC changé, relais resté lié à `.6`. | **NON RÉSOLU ici.** URL conservée. Windows refuse l’activation de coexistence DHCP/adresse secondaire : opération nécessitant administrateur ; token Windows non admin. Aucun réglage réseau modifié. |

Le verrou ne remplace pas l’idempotence après réponse perdue. La contrainte API existante de candidature et la réconciliation d’upload existante sont conservées. Aucune déduplication durable de messages après timeout ajoutée.

## Expo, réseau, médias, langues : preuves et limites

- `apps/mobile/.env` inchangé : `EXPO_PUBLIC_API_URL=http://192.168.1.6:3000` ; aucun fallback localhost dans le chemin mobile.
- API health localhost : HTTP 200, base up. Metro `/status` : actif. `/json/list` : **aucun appareil**.
- Manifeste iOS Metro servi via l’adresse actuelle du PC : `hostUri=192.168.1.161:8081`, SDK `57.0.0`, launch asset LAN `.161`. Preuve serveur local, pas preuve de téléchargement/exécution iPhone.
- Expo installé `57.0.25`, React Native `0.86.3`, React `19.2.3`, expo-video `57.0.5`. `expo install --check` **exit 1** : patchs recommandés Expo `~57.0.26` et document-picker `~57.0.3` (installé `57.0.2`). Aucune dépendance changée sans panne runtime reproduite ; version Expo Go du téléphone non observable.
- Garde push Expo Go déjà présente : pas d’initialisation distante expo-notifications dans StoreClient. Aucun faux token/succès push. APNs/FCM à accepter hors Expo Go.
- Upload conserve `File.bytes()` SDK 57, validation 9:16/durée et réconciliation existantes. Aucun retour au multipart URI incompatible.
- URLs vidéo dérivées du singleton LAN ; headers Bearer conservés. Traitement MP4/H.264/AAC/faststart/thumbnail réel du lot précédent conservé. Bundle iOS ne prouve ni decoder, son, seek ni lecture privée native.
- Catalogue FR : messages d’échec ajoutés et vérifiés en UTF-8. AR volontairement vide, repli FR (O-015) conservé ; **FR/AR complet non acquis**. RTL Expo Go dépend aussi de la langue native iPhone, limite déjà documentée.

Rétablissement LAN : réserver/rétablir `.6` pour ce PC via routeur ou administrateur, vérifier l’absence de conflit IP, puis tester `/health` depuis Safari iPhone. Ne pas changer la destination mobile en localhost. Le mécanisme temporaire examiné est décrit par [Microsoft netsh interface](https://learn.microsoft.com/windows-server/networking/technologies/netsh/netsh-interface-portproxy) ; son application a été refusée par Windows. Cette session ne garantit pas que `.6` est libre.

## Tests exécutés

| Vérification | Résultat exact de ce lot |
| --- | --- |
| Test HTTP avant correction | 12 PASS, 1 FAIL attendu ; défaut reproduit. |
| TSX métadonnées vidéo + CityPicker | 4 PASS ; hooks/vues substitués. |
| TSX FeedVideo | 1 PASS ; promesse native substituée. |
| Suite mobile finale | **283/283 PASS**, 80 suites, aucun test ignoré (baseline 274 → +9). |
| Mobile typecheck | PASS, sources et tests. |
| Mobile lint | PASS après correction des assertions non-null du test. |
| Export Android et iOS final | **PASS**, exit 0, Hermes Android 3,4 Mo / iOS 3,3 Mo ; artefacts dans `%TEMP%/choofcv-iphone-final-utf8-20261006`. |
| API unitaires, réexécutés | 223/223 PASS, 27 fichiers. |
| API typecheck / lint / build | PASS, exit 0 ; seules fixtures intégration modifiées. |
| Console | 14/14 PASS. |
| Scripts racine | 22/22 PASS. |
| Intégration API complète, PostgreSQL/S3 jetables, vrai FFmpeg | **444/444 PASS, 24 fichiers**, aucun skip, exit 0 ; durée 698,82 s après correction des fixtures. Première exécution conservée ci-dessus : 4 suites FAIL / 67 SKIPPED. |
| `git diff --check` | PASS ; avertissements CRLF, aucune erreur de whitespace. |
| API health localhost | LOCAL PASS, HTTP 200 `database:up`. |
| API health LAN `.6` | FAIL timeout ; pas de validation iPhone. |
| Metro status / liste appareils / manifeste iOS LAN | LOCAL PASS serveur ; aucun appareil connecté. |
| `expo install --check` | FAIL diagnostic patchs ; pas une preuve de crash natif. |

Commandes principales : `pnpm --filter @choofcv/mobile test`, `typecheck`, `lint`, `exec expo export --platform all`; `pnpm --filter @choofcv/api test`, `test:integration --maxWorkers=1`, `typecheck`, `lint`, `build`; `pnpm --filter @choofcv/admin test`; `pnpm test:root`; `git diff --check`.
Intégration via pont Docker loopback temporaire `23755`, host override localhost et `CHOOFCV_TEST_FFMPEG_WSL_PATH=/home/omare/.local/opt/choofcv-video/bin/ffmpeg`. Bases jetables, pas de mutation de la base de l’application par les tests. Le chiffre historique 135 n’est pas celui de cette suite complète actuelle (444 cas).

## REAL IPHONE / EXPO GO

**Toutes les validations physiques : MANUAL VALIDATION REQUIRED.** Les résultats automatisés ci-dessous ne remplacent pas une recette appareil.

| Parcours | Résultat | Automatique/Manuel | Problème | Correction |
| --- | --- | --- | --- | --- |
| Expo startup | Serveur/bundles locaux ; MANUAL VALIDATION REQUIRED | Local + manuel | Aucun iPhone connecté, API `.6` inaccessible | Rétablir LAN ; ouvrir Expo Go et observer démarrage/crash/écran blanc. |
| Auth | Tests session/contrats ; MANUAL VALIDATION REQUIRED | Auto + manuel | Timeout et actions simultanées, LAN | Délai complet/verrou ; tester inscription, code, mauvais identifiants, relance/logout. |
| Profil | Types/contrats ; MANUAL VALIDATION REQUIRED | Auto + manuel | Mutations simultanées, recherches/référentiels masqués | Verrou et erreurs/retry ; sauvegarder/rouvrir toutes rubriques. |
| Vidéo import | Règles/contrats ; MANUAL VALIDATION REQUIRED | Auto + manuel | Picker/caméra non observés, recherche répétée | Verrou, recherche stable ; import/aperçu/refus vidéo invalide. |
| Vidéo lecture | Bundles/test retry ; MANUAL VALIDATION REQUIRED | Auto lecteur substitué + manuel | Codec/audio/URI/auth/ranges non acceptés | Lire **vidéo transformée par nouveau pipeline**, son, pause/reprise, seek, retry. |
| Jobs | Contrats ; MANUAL VALIDATION REQUIRED | Auto + manuel | Pagination/refresh/offline non observés | Erreurs de filtres visibles ; exercer recherche/filtres/vide/retry. |
| Application | Verrou testé ; MANUAL VALIDATION REQUIRED | Auto + manuel | Envois simultanés/réponse obsolète | Verrou/génération ; vérifier une candidature persistée, statuts/retrait. |
| Favoris | Contrats existants ; MANUAL VALIDATION REQUIRED | Auto + manuel | Persistance après gestes/navigation non observée | Ajouter/revenir/retirer/relancer ; pas de réimplémentation. |
| Recruiter | Contrats/rôles ; MANUAL VALIDATION REQUIRED | Auto + manuel | Entreprise/lookup/feed/taxonomies | Verrous/erreurs ; offres, filtres responsabilité/domaine, favoris/invitation. |
| Messaging | Contrats ; MANUAL VALIDATION REQUIRED | Auto + manuel | Poll/read/envoi | Verrou, read confirmé, erreurs visibles ; historique, fichier, blocage/archive/report. |
| FR | Catalogue typé ; MANUAL VALIDATION REQUIRED | Auto + manuel | Clavier/débordement non observés | Messages UTF-8 ; tester formulaires/erreurs/modales et taille de texte. |
| AR/RTL | AR absent ; MANUAL VALIDATION REQUIRED | Inspection/tests direction + manuel | Repli FR, limite RTL Expo Go | Aucun contenu inventé ; bascule langue et téléphone arabe à accepter. |

## Recette manuelle : action, attendu, observé

Pour chacune des étapes suivantes, résultat réellement observable ici : **NON EFFECTUÉ**, iPhone non connecté. À réaliser sur le même Wi-Fi, après rétablissement de `.6` ; vérifier autorisation Réseau local Expo Go/pare-feu.

1. Safari `http://192.168.1.6:3000/health` : attendre `status:ok`, `database:up`. Tant que cela échoue, ne pas attribuer le blocage aux formulaires.
2. Expo Go via adresse LAN Metro (actuellement `exp://192.168.1.161:8081`) : écran initial sans erreur JS/navigation ; passage arrière-plan et retour. Si l’adresse PC change après réparation, utiliser la nouvelle adresse Metro joignable.
3. Inscription candidat/recruteur : champs invalides, trois documents effectivement lus, consentements, code valide/invalide, double action, mauvais mot de passe. Attendre le bon espace ; documents demo ne prouvent pas validation juridique HKids.
4. Connexion, fermeture/réouverture : attendre session retrouvée. Couper réseau : erreur bornée, jeton conservé ; rétablir/retry. Logout et relance : aucun espace protégé accessible.
5. Profil : ville/mobilité/titre/expérience/formation/certifications/skills/langues/disponibilité/visibilité ; sauvegarder/rouvrir, valeurs persistées. API indisponible : erreur et retry, pas faux succès. Entreprise : mêmes contrôles nom/secteur/logo/offres.
6. Refuser puis autoriser caméra/micro ; enregistrer/importer 9:16 selon limites admin. Attendre aperçu/son/thumbnail ; ratio/durée invalides refusés. Métier/skills : requête stable, effacement stoppe loading.
7. Upload une fois : statut réel PROCESSING puis issue réelle ; publication/modération selon règles. **Lire la vidéo encodée par le pipeline précédent** avec son, seek, pause/reprise, retour, fermeture/réouverture ; candidat puis recruteur autorisé. Session absente/tierce : accès refusé.
8. Couper réseau pendant upload/lecture : erreur bornée/retry, absence de doublon et statut réconcilié. Upload conserve délai 10 minutes, pas de nouveau protocole par morceaux.
9. Jobs : pagination/refresh/recherche/filtres/zéro résultat/favoris persistants. Candidature profil/vidéo/PDF disponible : double confirmation, une entrée persistée, statuts/retrait.
10. Recruteur : entreprise et offre persistantes, publication conforme à vérification/plafond, candidats, responsabilités/domaines sur fixtures renseignées, invitation/candidatures reçues ; rôles séparés.
11. Messagerie autorisée : texte/PDF/image/historique/offline/retry/unread ; bloquer/signaler/archiver. Session tierce avec ID changé : refus. Gestes mobile et preuve API à distinguer.
12. FR puis AR/RTL : aucune clé brute, lisibilité/clavier/back/modales/erreurs ; tester téléphone arabe. Le repli FR ne valide pas une traduction arabe complète.

## RED CDC, blocages et risques conservés

RED du lot précédent : streaming adaptatif réel ; entretiens privés intégrés ; campagnes/annonces sponsorisées ; KPI complets persistants ; recruteur web complet ; effacement exhaustif des anciens objets orphelins, sauvegardes/logs, anti-réintroduction après restore, comptes liés à entreprise et preuves à conserver.

Blocages/décisions : traductions AR et nomenclatures approuvées ; textes juridiques HKids/rétention/base légale ; plafonds commerciaux et arbitrages sans réduire le MVP ; providers production, HTTPS/staging, stores/signing, recette appareils/opérateurs et ownership/access. Ils ne rendent pas HLS/live/campagnes/KPI/effacement local techniquement impossibles.

Blocage immédiat : adresse PC passée de `.6` à `.161`, droits Windows insuffisants pour rétablir `.6`. Aucune nécessité de fournisseur externe. Taxonomies réellement vides à renseigner/valider. Version physique Expo Go, permissions, décodage MP4 iPhone, performance/crash et comportement clavier/RTL non acceptés. Push distant hors Expo Go ; AR en repli FR ; aucune garantie d’idempotence durable des messages après timeout.

Conclusion : **preuves AUTOMATED PASS et LOCAL PASS distinguées ; REAL IPHONE PASS non établi ; MANUAL VALIDATION REQUIRED ; CDC RED REMAINING ; V1 NOT READY**. Ne pas certifier tous les parcours stabilisés sur appareil sans la recette restante.

## Fichiers exacts du lot

**5 créés, 27 préexistants modifiés (32 fichiers)**, liste isolée par empreintes avant/après, pas par le diff global dirty.

Créés :

- `apps/mobile/src/services/singleFlight.ts`
- `apps/mobile/src/services/singleFlight.test.ts`
- `apps/mobile/src/screens/candidate/video/VideoCvParts.test.ts`
- `apps/mobile/src/screens/recruiter/discovery/FeedVideo.test.ts`
- `docs/REAL-IPHONE-EXPO-GO-STABILIZATION-REPORT.md`

Préexistants modifiés :

- `apps/api/test/integration/admin.int.test.ts`
- `apps/api/test/integration/messaging.int.test.ts`
- `apps/api/test/integration/invitations.int.test.ts`
- `apps/api/test/integration/operations-hardening.int.test.ts`
- `apps/mobile/src/services/api/client.ts`
- `apps/mobile/src/services/api/client.test.ts`
- `apps/mobile/src/services/api/config.ts`
- `apps/mobile/src/services/api/index.ts`
- `apps/mobile/src/i18n/resources/fr.ts`
- `apps/mobile/src/screens/auth/LoginScreen.tsx`
- `apps/mobile/src/screens/auth/RegisterScreen.tsx`
- `apps/mobile/src/screens/auth/VerifyScreen.tsx`
- `apps/mobile/src/screens/auth/ForgotPasswordScreen.tsx`
- `apps/mobile/src/screens/candidate/CandidateProfileScreen.tsx`
- `apps/mobile/src/screens/candidate/ProfileFields.tsx`
- `apps/mobile/src/screens/candidate/SearchPreferencesCard.tsx`
- `apps/mobile/src/screens/candidate/sections/SkillsSection.tsx`
- `apps/mobile/src/screens/candidate/jobs/ApplyScreen.tsx`
- `apps/mobile/src/screens/candidate/jobs/JobFiltersPanel.tsx`
- `apps/mobile/src/screens/candidate/video/VideoCvCard.tsx`
- `apps/mobile/src/screens/candidate/video/VideoCvParts.tsx`
- `apps/mobile/src/screens/recruiter/CompanyScreen.tsx`
- `apps/mobile/src/screens/recruiter/RecruiterJobEditorScreen.tsx`
- `apps/mobile/src/screens/recruiter/discovery/DiscoveryFiltersPanel.tsx`
- `apps/mobile/src/screens/recruiter/discovery/FeedVideo.tsx`
- `apps/mobile/src/screens/messaging/ConversationScreen.tsx`
- `apps/mobile/src/screens/speedMeetings/SpeedMeetingEditorScreen.tsx`
