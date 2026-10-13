# CHOOF CV — V1 MVP : pré-livraison et recette locale

Date : 6 octobre 2026. Source de vérité : CDC CHOOF CV v1.0 du 18 septembre 2026,
lu intégralement depuis `C:\Users\omare\Desktop\Cahier_des_charges_Choof_CV (1).docx`.
Dépôt contrôlé : `C:\Users\omare\Desktop\CHOOFCV-auth`.
Les trois rapports précédents et le code actuel API/mobile/admin ont été consultés.
Aucune exigence MVP n’est supprimée, reportée ou déclarée satisfaite par une simulation.

## Actualisation documentaire finale — 6 octobre 2026

Source de la recette physique : **confirmation explicite de l’utilisateur dans cette
conversation**, après test de l’application réelle sur iPhone. Démarrage Expo Go,
inscription, parcours utilisateur, API, communication LAN, parcours vidéo, lecture
vidéo/audio et navigation générale sont désormais **VALIDÉS SUR IPHONE** dans le
périmètre déclaré. Cette validation n’est pas attribuée à une observation directe
par Codex ; aucun procès-verbal détaillé, modèle/version iOS ou matrice de gestes
supplémentaire n’a été fourni. Cela ne diminue pas la validation confirmée.

Cet audit modifie uniquement le présent rapport : aucun code produit, dépendance,
configuration, service ni autre fichier du dépôt modifié. HEAD et index inchangés ;
état Git à l’entrée : **149 tracked modifiés, 229 untracked, 0 staged**.
Les tests ci-dessous sont les preuves réellement exécutées dans les lots précédents,
non de nouvelles exécutions dans cet audit documentaire. Les contrôles actuels sont
la relecture, la comparaison du dépôt, des lectures réseau et le diff documentaire.
Les écarts CDC sont maintenus sans transfert au post-MVP.

## Historique du correctif après changement DHCP — 6 octobre 2026

**Configuration lors du correctif : `192.168.1.8:3000`, après `.161`.**
Ces mesures sont historiques. Lors de l’audit documentaire, le Wi-Fi est sur `.6`
et le `.env` mobile conserve `.8` ; voir le relevé LAN actuel ci-dessous.
Le mobile avait conservé `.161` lorsque le PC était passé sur `.8/24`.
Reproduction : ancien health LAN inaccessible, health localhost 200.

- Relais existant démarré sur `.8:3000`, vers l’API localhost ; `.env` mobile ignoré
  aligné sur `.8`, aucune IP ajoutée au code source.
- Health et documentation via `.8` : **200** ; POST login vide : **400 attendu**,
  preuve que la route est joignable, pas une validation d’identifiants ni de session.
- `RegisterScreen.tsx` : listener `beforeRemove` remplacé par `usePreventRemove`
  pour préserver le retour étape par étape dans le native-stack ; menu de retour
  natif désactivé avec `headerBackButtonMenuEnabled: false` sur ce seul écran.
- Typecheck et lint mobile : **PASS**. Première suite concurrente : échec d’un
  processus par manque de mémoire (`Zone Allocation failed`). Relance complète
  avec `node --test --test-concurrency=1 "src/**/*.test.ts"` : **283/283 PASS**,
  80 suites, aucun fail/skipped. Aucun test ni assertion désactivé.
- Premier export concurrent : échec mémoire Babel sur ReactFabric. Relance
  `expo export --platform all --clear --max-workers 1` : **Android et iOS PASS**.
  Deux fichiers Hermes inspectés : `.8:3000` présent, `.161:3000` absent.
  Sortie : `%TEMP%/choofcv-lan8-bundles-serial-20261006`. Ne pas employer les
  artefacts partiels du premier essai. Metro relancé sur `exp://192.168.1.8:8081`
  avec un worker. Bundle iOS réellement servi : **200**, `.8` présent, `.161`
  absent. `git diff --check` : **PASS**.
- Fichiers de ce correctif : `apps/mobile/.env` (ignoré),
  `apps/mobile/src/screens/auth/RegisterScreen.tsx`, le présent rapport.
- Aucun changement API/DB/admin, aucun commit/push ni nettoyage du worktree.
  La recette iPhone a depuis été confirmée par l’utilisateur, selon le périmètre
  explicité dans la section « Vrai iPhone ».

## État général

**V1 MVP LOCALE TESTÉE SUR IPHONE — ÉCARTS CDC ENCORE OUVERTS.**
La recette réelle confirmée comprend Expo Go, inscription, parcours utilisateur,
API/LAN, vidéo avec lecture/audio et navigation générale. Elle n’est plus classée
comme « non validée ». Les preuves automatisées restent distinctes de cette recette.

**Livraison intégralement conforme au CDC non validée ; production et stores non
validés.** Les RED d’implémentation, scénarios spécialisés non attestés et acceptations
juridiques/opérationnelles restent ouverts. Le changement DHCP constaté à l’instant
de l’audit est un écart de configuration actuel, pas une invalidation rétroactive
de la recette iPhone réussie. Aucune correction réseau n’entre dans cet audit.

- Branche : `main` ; HEAD : `4730be5e4510cea7cbd123b2c89e5d3d27b7fcad`, inchangé.
- Avant le lot initial de stabilisation : **144 fichiers tracked modifiés, 228 untracked, 0 staged**.
- Après ce lot initial et à l’entrée du présent audit : **149 tracked modifiés, 229 untracked, 0 staged**,
  avec `git status --porcelain=v1 --untracked-files=all`.
- Aucun commit, push, reset, stash, checkout, revert, suppression ou nettoyage du worktree.
- Le worktree antérieur est conservé. Les fichiers du lot sont identifiés par
  comparaison SHA-256 avec l’état de départ, pas par l’ensemble du diff dirty.

### Fichiers du lot initial de stabilisation (historique)

| Fichier | Action |
| --- | --- |
| `.env.example` | modifié |
| `README.md` | modifié |
| `apps/mobile/.env.example` | modifié |
| `apps/mobile/README.md` | modifié |
| `apps/mobile/tools/lan-proxy.mjs` | modifié |
| `docs/FINAL-V1-MVP-PRE-DELIVERY-REPORT.md` | créé |
| `apps/mobile/.env` | configuration locale ignorée par Git : URL LAN mise à jour |

Aucun fichier API, DB, migration, écran mobile ou application admin modifié dans
le lot initial décrit par cette table. Le correctif de retour natif ultérieur est
consigné séparément ci-dessus ; le présent audit modifie uniquement ce rapport.
Aucune dépendance ni aucun lockfile modifié. Les rapports historiques restent des
preuves datées ; leur ancienne adresse `.6` ne doit plus servir de configuration actuelle.
Les exports et journaux de test sont dans le répertoire temporaire du poste.

## Corrections et reproduction (preuves historiques)

| Problème | Reproduction / cause | Correction | Preuve |
| --- | --- | --- | --- |
| API mobile sur une ancienne IP | Wi-Fi actuel `.161/24`, `.env` mobile et ancien relais sur `.6:3000` | `.env` ignoré sur `.161:3000` ; paramètre facultatif d’adresse d’écoute ajouté au relais TCP existant, sans IP codée en dur | `/health` 200 par `.161`, DB up ; endpoints privés 401 sans session |
| Metro conserve l’ancien environnement | Après modification `.env`, le bundle iOS servi contenait encore `http://192.168.1.6:3000` | Arrêt du seul processus Expo identifié pour ce dépôt, puis redémarrage `expo start --lan --port 8081` | Bundle réellement servi : `.161:3000` présent, `.6:3000` absent |
| Export de production avec cache obsolète | Premier export Android/iOS réussi mais les deux fichiers Hermes contenaient encore `.6`, pas `.161` | Nouvel export avec `--clear`, vers un autre répertoire temporaire neuf | Deux bundles Hermes inspectés : `.161` présent et `.6` absent |
| Instructions obsolètes | README racine indiquait absence d’applications ; mobile présentait les onglets comme réservés et un ancien montage réseau | README racine/mobile corrigés ; distinction WSL/relais, redémarrage Metro et exports documentés | Commandes réseau et export exécutées dans ce lot |
| Encodage local absent de l’exemple de configuration | Le module média choisit l’adaptateur de vérification si `VIDEO_FFMPEG_PATH` est absent | Variable et prérequis documentés dans `.env.example`, sans changer la configuration API active | Configuration locale existante pointe vers l’exécutable réel ; tests d’encodage intégrés passent |

Le paramètre d’écoute du relais reste facultatif : anciens ports et adresse par défaut
conservés. Le relais courant utilise explicitement l’interface Wi-Fi, pas toutes les interfaces.
Aucun faux succès, contrôle 9:16, permission ou traitement métier n’est remplacé.

## Tests réellement exécutés dans les lots précédents

| Contrôle | Commande / méthode | Résultat |
| --- | --- | --- |
| Mobile complet | `pnpm --filter @choofcv/mobile test` | **283/283 PASS**, 80 suites, 0 fail/skipped |
| Mobile typecheck | `pnpm --filter @choofcv/mobile typecheck` | **PASS**, sortie 0 |
| Mobile lint | `pnpm --filter @choofcv/mobile lint` | **PASS**, sortie 0, max-warnings=0 |
| API unitaires | `pnpm --filter @choofcv/api test` | **223/223 PASS**, 27 fichiers |
| API intégration complète | `pnpm --filter @choofcv/api test:integration --maxWorkers=1` | **444/444 PASS**, 24 fichiers, 695,60 s |
| Admin | `pnpm --filter @choofcv/admin test` | **14/14 PASS** |
| Scripts racine | `pnpm test` | **22/22 PASS** |
| Export Android | `expo export --platform all --clear` | **PASS**, Hermes 3 350 456 octets, adresse correcte |
| Export iOS | même export | **PASS**, Hermes 3 346 729 octets, adresse correcte |
| Diff | `git diff --check` | **PASS**, sortie 0 ; avertissements CRLF existants sans reformatage |
| Compatibilité recommandée Expo | `expo install --check` | **Sortie 1**, quatre correctifs recommandés ; détail ci-dessous |
| Secrets historique | Gitleaks 8.30.1, `git --redact --no-banner` | **PASS : 21 commits, environ 3,14 Mo, aucun secret détecté** |
| Secrets worktree non ignoré | Gitleaks `dir --redact`, copie temporaire des fichiers Git/non ignorés | **Sortie 1 : un signalement**, analysé ci-dessous ; non présenté comme scan brut PASS |

API/admin typecheck, lint et build **non réexécutés dans ce lot**, car leur code n’a
pas été modifié. Leurs résultats antérieurs restent ceux du rapport précédent, pas
une nouvelle validation. Les exports mobile constituent les builds JavaScript de
recette ; aucun binaire signé Android/iOS n’a été construit.

L’intégration emploie des conteneurs PostgreSQL/S3 jetables via le pont Docker local
existant, et `CHOOFCV_TEST_FFMPEG_WSL_PATH=/home/omare/.local/opt/choofcv-video/bin/ffmpeg`.
Le pont Docker démarré pour les tests a été arrêté ensuite ; pas de manipulation de
la base de développement ou d’une base de production pour ces tests.
Les tests mobile vérifient règles/contrats et comportements sous Node ; ils ne
constituent pas une exécution native des gestes et composants sur iPhone.

### Secrets et fichiers de livraison

Gitleaks téléchargé dans `/tmp` avec SHA-256 vérifié contre l’empreinte déjà épinglée
dans la CI. Le premier essai Linux ne pouvait lire le pointeur worktree Windows et
avait analysé **0 commit** : ce résultat a été écarté. Le scan a été relancé avec
`GIT_DIR` et `GIT_WORK_TREE` explicites et a effectivement parcouru 21 commits.

Le signalement du worktree est `generic-api-key` dans
`docs/PROJECT-TECHNICAL-FRAMING.md:234`. Relecture de cette ligne : prose technique
sur BullMQ/Valkey et noms de configuration, aucune valeur de credential.
**Faux positif documentaire identifié**, conservé et non ajouté aux exclusions.
Le scan brut reste indiqué en sortie 1 pour ne pas masquer son résultat.
Les `.env` racine/mobile sont ignorés par Git ; aucun `.pem`, `.key`, `.p12`, `.pfx`,
`.dump`, `.bak`, `.sql.gz` ou `.env` réel n’a été trouvé parmi les fichiers tracked/non ignorés.
Cette vérification et Gitleaks détectent des motifs connus, pas une garantie absolue
sur chaque donnée ou chaque secret possible. Aucun secret n’a été affiché dans le rapport.

## LAN / API : recette confirmée et relevé actuel

La communication LAN et l’utilisation réelle de l’API sur iPhone sont **VALIDÉES
par l’utilisateur**. L’API répond correctement et la DB est opérationnelle selon sa
confirmation. Les lectures du présent audit vérifient séparément l’état actuel :

| Contrôle | Preuve et portée |
| --- | --- |
| Wi-Fi Windows à l’instant de l’audit | `ipconfig` : `192.168.1.6/24` ; nouvelle adresse après `.161` puis `.8` |
| API localhost actuelle | `GET http://127.0.0.1:3000/health` **200** |
| API LAN actuelle depuis Windows | `GET http://192.168.1.6:3000/health` **200** |
| Ancienne adresse `.8` lors de cet audit | `/health` indisponible avec délai de contrôle de 3 s |
| Configuration mobile conservée | `EXPO_PUBLIC_API_URL=http://192.168.1.8:3000`, fichier ignoré ; **écart avec l’IP actuelle constaté, non corrigé dans cet audit** |
| Recette LAN sur iPhone | Succès explicitement confirmé par l’utilisateur ; IP/heure exactes de son test non précisées |
| Documentation et sécurité API | Preuves antérieures : docs/OpenAPI 200 ; routes candidat/recruteur privées 401 sans session ; pas de nouveau test d’autorisation physique attesté |
| Consentements FR | Dernier contrôle antérieur : trois versions TERMS/PRIVACY/DATA_PROCESSING marquées `CHOOFCV_LOCAL_DEMO_ONLY` ; inscription réelle locale confirmée, approbation juridique HKids non démontrée |
| URLs média | Code construit les chemins API privés depuis `client.baseUrl` ; aucun accès S3 public ajouté |
| CORS | Client Expo Go natif ; proxy Vite même origine côté admin. Aucune configuration modifiée |

Les anciens contrôles `.161`/`.8` et le timeout des consentements sont des faits
historiques. La dernière vérification `.8` avant cet audit avait réussi sur 12 appels
aux consentements depuis Windows, et le bundle 8082 contenait la bonne origine `.8`.
La recette iPhone réussie confirmée ensuite ne doit plus être présentée comme bloquée
par un pare-feu ou un timeout. Aucun blocage entrant actuel sur iPhone n’est établi
par le relevé Windows ; l’écart `.6`/`.8` est explicitement conservé.

La lecture PowerShell des règles avait échoué avec AccessDenied ; une lecture
ultérieure via `netsh` a montré des règles TCP Node autorisées en profils privé et
public. Aucune règle pare-feu ni aucun réglage de routeur n’a été modifié.
Une connexion LAN réussie ne certifie pas à elle seule un audit de sécurité réseau.
Les localhost restants concernent les tests, le garde de configuration ou le relais,
jamais une destination mobile recommandée. L’adresse DHCP n’est pas garantie stable.

## Expo Go / bundles

- **Démarrage Expo Go et navigation générale VALIDÉS SUR IPHONE**, sur déclaration
  de l’utilisateur. Le constat historique d’absence de cible dans `/json/list`
  ne décrit plus la recette : une cible iPhone a ensuite été observée sur 8082.
  Une tentative de diagnostic via son débogueur n’a produit aucune validation
  supplémentaire ; la preuve fonctionnelle physique est la confirmation utilisateur.
- Dernière instance utilisée dans les logs fournis : `192.168.1.8:8082` ; son bundle
  a été contrôlé avec origine API `.8:3000`. Cela n’est pas une garantie de son
  adresse après le changement DHCP constaté aujourd’hui.
- Derniers exports réussis : `%TEMP%/choofcv-lan8-bundles-serial-20261006`, avec
  `expo export --platform all --clear --max-workers 1`. Android :
  `index-1b8d6ef8e0526843d00c9e77bf764955.hbc` ; iOS :
  `index-76f85cbdf90e56156f98e0430f4425e6.hbc`. Origine `.8` présente, `.161` absente.
  Les exports plus anciens et tentatives partielles restent des preuves historiques.
  Ces bundles JavaScript ne sont pas des builds natifs signés ou prêts pour les stores.
- Correctifs recommandés lors du précédent `expo install --check` : Expo
  `57.0.25 → ~57.0.27`, expo-constants `57.0.20 → ~57.0.21`,
  expo-document-picker `57.0.2 → ~57.0.3`, expo-notifications `57.0.21 → ~57.0.22`.
  Diagnostic en sortie 1 conservé ; aucune mise à jour ni nouvelle vérification ici.
- Chargement push protégé dans Expo Go conservé ; recette APNs/FCM réelle non attestée.
- FR : tests de catalogue réussis. AR : catalogue actuel vide avec repli FR,
  couverture arabe **RED**. Le basculement RTL et la compatibilité d’un build natif
  dédié ne sont pas prouvés par la navigation générale confirmée sur Expo Go.

## Vidéo : préparation technique et limites

Le pipeline existant est conservé : validation exacte 9:16, durée configurable
(valeurs initiales 30–90 s), ingestion privée, PROCESSING, encodage réel, DRAFT,
publication/rejet/archivage, métadonnées, miniature JPEG et échecs explicites.
`LocalVideoProcessor` encode en H.264 via libopenh264, yuv420p, 30 fps, rendu maximal
360×640, AAC si une piste audio existe, MP4 faststart. Ce n’est pas du HLS.
Le `.env` API local existant configure l’exécutable WSL FFmpeg ; aucune modification
ni fournisseur externe imposé dans ce lot.

`test/integration/local-mvp.int.test.ts` a réellement exécuté l’encodage, le décodage
de la sortie, la réduction de taille de sa fixture, la miniature, la persistance des
nouvelles clés, la suppression des anciennes, publication/archivage, accès privé,
plages 206, interdiction inter-comptes, refus d’un MP4 à en-tête seul et retry stockage.
**La fixture générée n’a pas de piste audio** : ces succès ne valident pas le son.
Un débit fixe ne garantit pas une réduction de taille pour chaque entrée possible.
L’upload interrompu conserve l’aperçu et relit l’état serveur avant retry ; aucun
transfert résumable par segments n’est revendiqué. **Parcours vidéo et lecture
vidéo/audio VALIDÉS SUR IPHONE par l’utilisateur** ; cette confirmation est distincte
de la fixture automatisée sans son. Les variantes caméra/import HEVC/MOV, permissions
refusées, interruptions/reprise, seek, fichiers invalides et statuts détaillés ne
sont pas individuellement attestés et ne sont pas ajoutés à la recette confirmée.

## Vrai iPhone

### VALIDÉ PHYSIQUEMENT — confirmation utilisateur

| Parcours | Résultat | Source / limite |
| --- | --- | --- |
| Démarrage Expo Go | **VALIDÉ** | Application réelle sur iPhone, confirmation explicite utilisateur |
| Inscription | **VALIDÉ** | Inscription réelle locale ; aucune approbation juridique production déduite |
| Parcours utilisateur | **VALIDÉ** | Périmètre général déclaré ; liste détaillée des actions non fournie |
| API et communication LAN | **VALIDÉ** | Utilisation depuis l’iPhone confirmée ; API/DB opérationnelles |
| Parcours vidéo | **VALIDÉ** | Parcours réel confirmé ; pas d’extension aux variantes non décrites |
| Lecture vidéo et audio | **VALIDÉ** | Succès physique confirmé ; pas de généralisation à tous codecs/appareils |
| Navigation générale | **VALIDÉ** | Parcours réel confirmé ; aucune matrice exhaustive de routes déduite |

Cette recette est effectuée, pas simplement « prête à effectuer ». Elle constitue
une validation utilisateur réelle, sans prétendre à une observation directe Codex.

### Scénarios spécialisés non attestés physiquement

La confirmation générale ne détaille pas les scénarios suivants. Ils restent à
attester individuellement, sans reclasser les parcours confirmés comme non validés :

- Rôles candidat/recruteur séparément, expiration/reprise de session, logout,
  codes invalides, doubles soumissions et tests négatifs de permissions.
- Chaque champ profil, recherche/filtres, favoris, recommandations, candidatures,
  statuts/retrait et persistance après relance ; gestes clavier/erreurs réseau.
- Vidéo : interruptions d’upload, refus format/durée, remplacement, variantes
  codec/import/caméra, permissions refusées, seek et transitions de statut détaillées.
- Entreprise/offres/feed, filtres responsabilité-domaine, invitations et
  candidatures reçues, dans un scénario recruteur explicitement décrit.
- Messagerie entre deux comptes, blocage/signalement/archivage, historique,
  fichiers et notifications ; refus d’accès inter-comptes.
- Speed Meetings/urgent : ordre/attente/no-show, rappels, inscription et statuts.
- Admin dans un navigateur avec compte staff réel, modération persistée,
  suppression candidat et contrôle de non-récupération, restore complet des médias.
- Android physique, autres versions iOS/appareils, charge/réseau moyen, critères
  chiffrés de performance, FR/AR/RTL et push natif réel.

## CDC : distinctions de couverture

### A. Fonctionnalités réellement testées et validées

Démarrage Expo Go, inscription locale, parcours utilisateur, API/LAN, parcours
vidéo avec lecture vidéo/audio et navigation générale : **VALIDÉS SUR IPHONE**,
sur confirmation utilisateur. La recette ne constitue pas une acceptation exhaustive
§15 des offres, candidatures, messagerie, Speed Meetings, sponsorisation,
administration, suppression et backup/restore. L’inscription et la vidéo sont
validées dans le périmètre déclaré, sans preuve ajoutée de tous les sous-critères.

### B. Preuves automatisées et scénarios non attestés physiquement

Preuves antérieures de règles/contrats locaux : auth/consents snapshots demo/rôles/
session, profil et rubriques, encodage vidéo réel et sécurité privée, offres/recherche/
favoris/candidatures/statuts/retrait, entreprise/discovery/filtres responsabilité-
domaine/invitations, messagerie autorisée/blocage/signalement/archivage, notifications
internes, Speed Meetings/urgent/rappels locaux, contrôles admin/modération,
effacement candidat ordinaire et backup/restore de DB jetable.

Ces tests restent valables comme preuves automatisées datées. Les scénarios détaillés
non attestés figurent ci-dessus ; ils ne deviennent pas physiquement acceptés parce
que leur API est testée. Les **six poids 30 / 20 / 15 / 15 / 10 / 10** sont inchangés,
explicables et administrables ; aucun changement de matching dans cet audit.
L’effacement courant ne prouve pas l’effacement universel, et un restore DB jetable
ne prouve pas une restauration production avec médias ni l’absence de réintroduction.

### C. Exigences CDC encore non implémentées ou incomplètes

### RED CDC RESTANTS

1. Streaming réellement adaptatif privé HLS/DASH et rendus multiples.
2. Entretiens directs/privés intégrés ; un lien externe ne satisfait pas l’exigence.
3. Annonces sponsorisées/campagnes et leur recette §15 ; contradiction §4/§7.5
   conservée sans supprimer le MVP.
4. Agrégats/KPI persistants complets : activation/complétion/acquisition/coût,
   conversion/vues réelles/retour hebdomadaire/campagnes/crash/disponibilité.
5. Recruteur web complet, sous arbitrage CDC ; l’admin responsive ne le remplace pas.
6. Effacement exhaustif : propriété des anciens médias orphelins/abandonnés,
   comptes membres d’entreprise/preuves, logs et sauvegardes historiques,
   non-réintroduction après restauration. L’effacement candidat courant est distinct.
7. Couverture AR complète et contenu approuvé ; repli FR/RTL insuffisant.
8. Binaires signés/livrables stores, staging HTTPS et acceptations juridiques,
   opérationnelles et fournisseurs : non livrés. Android physique et compatibilité
   élargie non attestés ; **la recette iPhone déclarée est validée**, pas un RED.

Les points 1–6 et le mécanisme de traduction peuvent encore être travaillés localement ;
ils ne sont pas artificiellement classés comme bloqués par un fournisseur production.
Leur implémentation reste obligatoire dans le périmètre CDC, hors de cet audit
documentaire ; aucune exigence n’est déplacée au post-MVP.

### D. Dépendances, blocages externes et décisions

- **Recette iPhone confirmée levée comme blocage** pour les parcours déclarés.
  Android physique, compatibilité élargie, scénarios spécialisés et acceptation
  des maquettes restent à documenter ; aucun blocage pare-feu iPhone actif affirmé.
  L’écart DHCP/configuration actuel est un constat local, pas un fournisseur externe.
- Juridique HKids : textes approuvés, conservation, preuve/base légale,
  expiration/réacceptation, propriété des données et traitement des anciennes copies.
- Métier : taxonomies responsabilité/domaine, libellés, plafond fini O-038,
  calibration existante, définitions/cibles KPI, contenus/registre AR O-015,
  contradictions sponsorisation/recruteur web/entretiens intégrés.
- Production : comptes/providers SMS/e-mail/APNs/FCM/live/media/analytics,
  hébergement HTTPS/staging, backups cloud/médias, RPO/RTO, signing/stores,
  validation de redistribution/outillage, remise des accès et ownership.
- Ces dépendances ne justifient pas de bloquer l’encodage MP4 local, ni de
  masquer les RED encore techniquement réalisables localement.

## Livraison et état V1

**V1 MVP locale réellement testée sur iPhone**, selon la confirmation utilisateur
et le périmètre A. Le statut « recette iPhone non validée » est obsolète et retiré.
Aucune nouvelle fonctionnalité ni fermeture technique de RED n’est attribuée à cet audit.

**La conformité complète au CDC, la mise en production et la livraison stores
restent non validées.** Les éléments C/D restent explicites. La recette confirmée
ne démontre ni Android physique, ni une compatibilité universelle, ni l’acceptation
intégrale §15. L’écart d’adresse réseau actuel est conservé dans LAN/API sans
modifier la configuration ni annuler le succès physique déjà obtenu.

Suivre [README mobile](../apps/mobile/README.md),
[console admin](../apps/admin/README.md), [opérations](HARDENING-OPERATIONS.md)
et [LOCAL-RUNBOOK.md](LOCAL-RUNBOOK.md) pour les procédures existantes.
La suite consiste à attester les scénarios spécialisés restants et fermer les vrais
RED CDC, notamment effacement exhaustif/restore et streaming adaptatif privé,
avec les acceptations juridiques/opérationnelles nécessaires ; pas à refaire la
recette générale iPhone déjà confirmée.

## Vérification du périmètre documentaire

Un seul fichier du dépôt modifié dans cet audit :
`docs/FINAL-V1-MVP-PRE-DELIVERY-REPORT.md`.
Aucun code produit, dépendance, lockfile, `.env`, migration ni service modifié.
Aucun test fonctionnel réexécuté ; résultats antérieurs conservés et identifiés.
Comparaison de fichiers avant/après et `git diff --check` effectués séparément.
Aucun fichier supprimé ; aucun commit ni push ; HEAD et index inchangés.
