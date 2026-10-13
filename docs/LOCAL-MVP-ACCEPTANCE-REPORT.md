# Lot MVP local — 6 octobre 2026

**V1 : NOT READY.** Ce lot apporte un traitement vidéo réel, un effacement applicatif candidat et les deux filtres professionnels manquants. Il ne constitue pas une recette complète du CDC sur iPhone, ni une validation juridique ou de production.

Référence : CHOOF CV CDC v1.0 du 18 septembre 2026. Aucun original du CDC n’a été trouvé dans le dépôt ; l’original lu avant modification est `C:\Users\omare\Desktop\Cahier_des_charges_Choof_CV (1).docx`. Le rapport précédent, les routes, services, migrations, écrans et tests existants ont été lus. Les mécanismes déjà couverts ont été conservés.

## Résultats et limites

| Exigence | Résultat du lot | Preuve et limite |
| --- | --- | --- |
| §6.3 / §12 : ingestion, contrôle 9:16 et traitement | Adaptateur local utilisant un véritable décodeur/encodeur ; contrôle 9:16 avant et après traitement ; MP4 H.264 OpenH264/AAC, rendu borné à 360×640 ; miniature JPEG générée à partir du rendu ; métadonnées et empreinte du nouveau fichier persistées. | Vidéo synthétique réellement encodée, compressée, téléchargée puis décodée dans `local-mvp.int.test.ts`. Un faux MP4 ne contenant que des en-têtes devient REFUSED/PROCESSING_FAILED. La durée reste celle de la configuration administrative ; seul le test utilise une limite minimale de 1 s pour une fixture de 2 s. Aucun changement des limites locales 30–90 s. Une source déjà très compressée n’est pas garantie plus petite après réencodage. |
| §6.3 : statuts, publication, archivage, échec et reprise | PROCESSING → DRAFT après persistance ; publication puis archivage par les routes existantes ; refus permanent explicite ; panne de stockage temporaire relançable ; remplacement conditionné à la clé source encore active. | Cinq tests d’intégration du nouveau lot, plus les 25 tests vidéo existants dans la recette de non-régression. Les clés remplacées restent protégées par les références des candidatures et la file de purge existantes. Pas de réécriture des vidéos déjà publiées. |
| §11 / §12 : médias privés et lecture mobile | Le rendu est servi sur les mêmes routes authentifiées que précédemment ; lecture complète, Range, miniature et no-store ; aucune URL publique de stockage. | Tests 200/206, 401 sans session et 404 pour un autre candidat ; bundles Android/iOS réussis. Les lecteurs mobiles et leurs en-têtes Authorization sont conservés. **La lecture du nouveau rendu sur le vrai iPhone reste à accepter** : un bundle/API ne prouve pas l’acceptation appareil. |
| §12 : streaming adaptatif | **RED conservé.** MP4 progressif par plages, une seule qualité ; aucun manifeste HLS/DASH ni changement adaptatif de qualité. | Ne pas confondre compression et adaptation. Peut être implémenté localement sans fournisseur externe imposé. |
| §11 / §15 : effacement définitif applicatif candidat | Nouvelle action ADMIN avec confirmation de l’identifiant de demande ; transaction de suppression de l’identité, du profil et des données liées ; dissociation des preuves de consentement ; capture des clés média, suppression physique vérifiée, reprise durable/idempotente en cas de panne, décision administrative tracée. | Test candidat avec base PostgreSQL et S3 réels : identité/profil/vidéo retirés, session/export/lecture/connexion refusés ; une panne de suppression S3 laisse completed=false et la demande PENDING ; reprise retire les deux objets puis termine ; une seule décision d’audit malgré une répétition. Le navigateur teste confirmation erronée, état incomplet et reprise. |
| §9.1 / §11 : conservation des preuves nécessaires | Un signalement impliquant le sujet ou un historique de modération identifié bloque l’effacement avant suppression. Un traitement vidéo actif bloque également l’opération. | Test de conservation du signalement et de l’identité lors du conflit. Aucun délai de conservation ou droit de destruction des preuves inventé. **L’effacement universel n’est pas fermé** : comptes membres d’entreprise, preuves et politiques de conservation nécessitent une procédure/décision distincte. |
| §11 : portée physique complète de l’effacement | Les médias actuellement référencés par le candidat, ses candidatures et ses conversations sont capturés avant suppression ; les références partagées restantes empêchent la suppression et gardent la demande en attente. | **RED local résiduel** : attribuer au sujet et traiter exhaustivement les anciens objets orphelins/abandonnés déjà présents en file de purge. Le lot ne crée pas un historique de propriété de chaque clé libérée. Les sauvegardes et copies de logs anciennes ne sont pas effacées ; aucune garantie de non-réintroduction après restauration n’est ajoutée. |
| §7.3 : responsabilité / domaine de formation | Deux référentiels administrables, deux UUID nullable persistés dans les préférences candidat ; filtres SQL exacts, cumulables ; contrats API, export, sélecteurs mobiles et console raccordés. | Test d’intégration : Alice seule pour chacun des filtres, combinaison sans correspondance vide, ID inconnu/inactif refusé à l’enregistrement, export et anciens contrats conservés. Tests mobiles des paramètres, comptage et validation. Aucun critère sensible ni changement des six poids de matching. |
| §7.3 : signification des nouveaux critères | Un niveau de responsabilité et un domaine de formation déclarés par candidat. La hiérarchie/sort_order sert à présenter le référentiel, pas à changer le score. | Le domaine n’est pas un champ par diplôme ; il désigne le domaine de formation déclaré dans les préférences. Aucun classement métier ou libellé réel inventé. L’administrateur doit créer les valeurs utilisées pour sa recette ; une liste vide est signalée dans le mobile. La taxonomie métier approuvée reste une décision. |

Les routes de filtrage utilisent les conditions partagées avec le matching. `matching.engine.ts` n’a pas été modifié dans ce lot. Les poids 30/20/15/15/10/10 sont conservés.

## Recette locale et activation

- Sauvegarde PostgreSQL validée avant migration : `/home/omare/.choofcv/backups/choofcv-before-local-mvp-20261005T235040Z.dump` ; 292824 octets ; archive lisible par `pg_restore --list`.
- Migration appliquée : `20261014090000000_local_mvp_acceptance.sql`. Deux référentiels, deux colonnes de préférences, preuve de consentement dissociable et deux tables de suivi d’effacement. Aucun effacement utilisateur déclenché sur la base locale pendant l’activation.
- `.env` local ignoré par Git complété avec MEDIA_S3_ENDPOINT/BUCKET/ACCESS_KEY_FILE/SECRET_KEY_FILE et VIDEO_FFMPEG_PATH ; clés existantes hors dépôt. SeaweedFS local, bucket privé `choofcv-dev`. Pas de provider production ajouté.
- Encodeur séparé : `/home/omare/.local/opt/choofcv-video/bin/ffmpeg`, version `n8.1.3-14-g330caae0c1-20261005`, empreinte binaire `526c6cf79f9db03ddd3ec84aea3c48aadca95e767c70c2d4a384a6ac08f3e13c`.
- API reconstruite et redémarrée ; `/health` sur **http://192.168.1.6:3000** renvoie HTTP 200, database=up. Relais LAN et Metro sur 8081 conservés. L’adresse mobile n’a pas été changée.
- Trois consentements FR de démonstration v3 toujours présents et marqués `CHOOFCV_LOCAL_DEMO_ONLY` ; aucune publication de textes juridiques HKids prétendument approuvés.
- Depuis l’iPhone : importer/enregistrer une vidéo 9:16 de 30 à 90 s, attendre DRAFT, lire le rendu et sa miniature, compléter les métadonnées puis publier. La validation réelle de ce parcours reste à faire sur l’appareil.
- Pour les filtres : créer des valeurs de recette clairement identifiées via Console → Référentiels → niveaux de responsabilité / domaines de formation ; choisir ces valeurs dans les préférences candidat puis filtrer côté recruteur. Les fixtures automatiques sont synthétiques, dans des bases jetables.
- Pour l’effacement : candidat → demande de suppression avec mot de passe ; console ADMIN → Demandes de données → effacement, confirmation de l’UUID. Une demande ayant des médias encore en attente doit être relancée ; elle ne peut pas être annulée pour réactiver une identité déjà retirée.

Le choix de l’encodeur via VIDEO_FFMPEG_PATH est explicite. Sans ce paramètre, l’ancien adaptateur de vérification reste sélectionné pour compatibilité : **sans configuration d’encodage, la compression n’est pas fermée**.

### Outillage et licence

Build LGPL uniquement, sans GPL/nonfree/libx264 ; OpenH264 pour H.264. Outil séparé installé pour la recette locale, aucune dépendance npm ajoutée et aucun binaire embarqué dans l’application/image production. Cela ne vaut pas approbation de redistribution, de licence ou de brevets pour la production. Sources : [FFmpeg — obligations de licence](https://ffmpeg.org/legal.html), [BtbN — builds](https://github.com/BtbN/FFmpeg-Builds).

La CI d’intégration obtient une archive datée, vérifiée par SHA-256, et définit CHOOFCV_TEST_FFMPEG. Elle n’utilise pas un latest mutable : tag `autobuild-2026-10-05-13-07`, archive `ffmpeg-n8.1.3-14-g330caae0c1-linux64-lgpl-8.1.tar.xz`, empreinte `b4975b9bd90b09dbb176ce0b0cf6efc4b0a2ecbed0d035a66f16ed8ec69f1c70`. **Aucun run GitHub CI lancé** ; la recette locale est le résultat observé.

## Vérifications exécutées

| Commande / contrôle | Résultat observé |
| --- | --- |
| pnpm --filter @choofcv/api test | 27 fichiers, 223 tests réussis |
| pnpm --filter @choofcv/mobile test | 274 tests réussis, 0 échec/skip |
| pnpm --filter @choofcv/admin test | 14 tests réussis |
| pnpm test:root | 22 tests réussis |
| Intégration API : auth, candidate-video, candidate-media, recruiter-discovery, matching, lot10, local-mvp, migrations, consent-versions, --maxWorkers=1 | 9 fichiers, 134 tests réussis ; dernier renforcement du fichier local-mvp ensuite vérifié séparément |
| Intégration local-mvp après ajout décodage/publication/archivage/reprise | 5 tests réussis ; 135 tests uniques couverts par les neuf suites et cette dernière invocation, sans compter deux fois les reprises |
| pnpm typecheck -- --concurrency=1 | 5 tâches réussies ; API et console revérifiées après derniers ajouts |
| pnpm lint -- --concurrency=1 | 5 tâches réussies ; API et console revérifiées après derniers ajouts |
| pnpm --filter @choofcv/api build | Réussi |
| pnpm --filter @choofcv/admin build | Réussi ; dernier build inclut le contrôle de confirmation de l’effacement |
| pnpm --filter @choofcv/admin test:browser avec ADMIN_BROWSER_EXECUTABLE installé | Réussi ; confirmation incorrecte, attente des médias et reprise testées en plus des parcours existants. Réponses interceptées ; la persistance réelle est prouvée séparément par l’intégration API, pas par ce script. |
| expo export --platform all | Android : 1278 modules ; iOS : 1282 modules ; deux bundles Hermes ~3.3 MB, dans `%TEMP%/choofcv-local-mvp-bundles-20261006` |
| git diff --check | Réussi ; avertissements CRLF/LF préexistants, aucune correction/reformatage global |
| Syntaxe CI YAML | Document parsé et étape d’installation de l’encodeur identifiée ; workflow distant non exécuté |
| API LAN / consentements après redémarrage | HTTP 200 / base disponible ; 3 documents FR v3, marqueur démonstration présent |

Les premières tentatives ne sont pas masquées : erreurs de types corrigées (imports/méthode/dépendance zod non déclarée dans la console, remplacée par le contrat existant) ; fixture de profil sans visibilité corrigée ; lint initial des assertions non-null corrigé ; contrôle global concurrent arrêté après saturation mémoire Windows, relancé séquentiellement avec succès. Premier navigateur introuvable pour la version attendue : exécutable déjà installé fourni explicitement. Les sélecteurs/retours d’erreur de la nouvelle recette navigateur ont été corrigés, puis la recette finale est passée.

Le passage Prettier sur les fichiers du lot a été rejeté par le contrôle automatique en référence à l’ancienne interdiction de reformater. Il n’a pas été exécuté ni contourné. Aucun résultat format:check global ou CI distante n’est revendiqué.

## RED restants et dépendances

### Peut encore être fermé localement

1. Streaming réellement adaptatif, rendus multiples et lecture privée des manifestes/segments ; conserver le MP4 compatible pendant la recette appareil.
2. Historique de propriété/purge complète des objets média anciens ou abandonnés et procédure anti-réintroduction des données effacées après restauration. Effacement universel des comptes liés à une entreprise et procédure de traitement des preuves après décision explicite.
3. Entretiens privés intégrés / médias temps réel : les liens externes existants ne prouvent pas le parcours intégré. Un adaptateur local de recette ne nécessite pas de compte fournisseur production.
4. Annonces sponsorisées/campagnes, ciblage, priorité, fenêtre temporelle, exposition et mesure, conformément à §7.5/§15 ; pas de report post-MVP fondé sur la contradiction de §4.
5. Agrégats/KPI complets et persistants : activation, complétion, acquisition/conversion/coût, vues et rendu réels, retours hebdomadaires, campagnes, crash/disponibilité et résultats de traitement vidéo.
6. Recruteur web complet si exigé par le CDC ; une console ADMIN responsive ne le remplace pas.

### Blocages ou décisions réellement externes

- Textes juridiques HKids approuvés, politique de conservation, base légale et durée des preuves, gestion des sauvegardes/logs historiques, règles d’expiration/réacceptation ; aucun délai inventé.
- Taxonomies et libellés approuvés des référentiels, contenus AR validés ; le mécanisme FR/RTL ne prouve pas la couverture linguistique FR/AR.
- Choix contradictoires sponsorisation/recruteur web/entretiens privés à arbitrer sans supprimer les exigences MVP ; définition des KPI, plafonds commerciaux, calibration métier existante.
- Providers et accès production SMS/e-mail/APNs/FCM/live/media/analytics, hébergement HTTPS/staging, comptes stores/signing, validations légales de redistribution/outillage, maquettes validées, recette appareils et opérateurs, remise des accès et ownership.
- La disponibilité de ces providers n’est **pas** un obstacle technique imposé pour l’encodage MP4 local. HLS, KPI, campagnes, effacement/restore et adaptateur live local restent du travail local, pas des blocages fournisseurs.

Priorité suivante : effacement exhaustif/restore et HLS privé, puis entretiens locaux intégrés et campagne sponsorisée ; reprendre ensuite agrégats/KPI et recette complète §15 sur appareils. L’approbation juridique et l’acceptation appareil restent séparées des preuves automatisées.

## Fichiers du lot

La liste distingue ce lot du worktree volontairement dirty, par empreintes prises avant modification. Les fichiers déjà untracked restent untracked ; aucun nettoyage effectué.

Fichiers créés par ce lot :

- `apps/api/db/migrations/20261014090000000_local_mvp_acceptance.sql`
- `apps/api/src/account/account-erasure.service.ts`
- `apps/api/src/media/local-video-processor.ts`
- `apps/api/test/local-video-processor.test.ts`
- `apps/api/test/real-video-fixture.ts`
- `apps/api/test/integration/local-mvp.int.test.ts`
- `docs/LOCAL-MVP-ACCEPTANCE-REPORT.md`

Fichiers préexistants modifiés par ce lot :

- `.github/workflows/ci.yml`
- `apps/admin/src/Referentials.tsx`
- `apps/admin/src/ResourceScreen.tsx`
- `apps/admin/src/resources.ts`
- `apps/admin/test/browser-smoke.mjs`
- `apps/api/src/account/account.controller.ts`
- `apps/api/src/account/account.module.ts`
- `apps/api/src/account/account.repository.ts`
- `apps/api/src/admin-platform/admin-platform.schemas.ts`
- `apps/api/src/candidate-profile/candidate-profile.repository.ts`
- `apps/api/src/candidate-profile/candidate-video.repository.ts`
- `apps/api/src/candidate-profile/candidate-video.service.ts`
- `apps/api/src/candidate-profile/search-preferences.schemas.ts`
- `apps/api/src/config/app-config.ts`
- `apps/api/src/media/media.module.ts`
- `apps/api/src/media/video-processor.ts`
- `apps/api/src/recruiter/recruiter-discovery.repository.ts`
- `apps/api/src/recruiter/recruiter-discovery.schemas.ts`
- `apps/api/src/referentials/referentials.controller.ts`
- `apps/api/src/referentials/referentials.repository.ts`
- `apps/api/test/integration/migrations.int.test.ts`
- `apps/api/test/integration/recruiter-discovery.int.test.ts`
- `apps/mobile/src/i18n/resources/fr.ts`
- `apps/mobile/src/screens/candidate/SearchPreferencesCard.tsx`
- `apps/mobile/src/screens/recruiter/discovery/DiscoveryFiltersPanel.tsx`
- `apps/mobile/src/services/candidateProfile/preferences.ts`
- `apps/mobile/src/services/candidateProfile/preferences.test.ts`
- `apps/mobile/src/services/discovery/discovery.ts`
- `apps/mobile/src/services/discovery/types.ts`
- `apps/mobile/src/services/referentials/referentialsApi.ts`
- `docs/LOCAL-CDC-GAPS-REPORT.md`

38 fichiers du dépôt : 7 créés, 31 préexistants modifiés. Hors inventaire Git : `.env` local ignoré (5 paramètres non secrets ajoutés), encodeur LGPL séparé sous WSL, sauvegarde préalable et bundles temporaires. Aucun commit/push/reset/stash/checkout/revert, aucune suppression de fichiers du worktree. HEAD conserve `4730be5`, branche `main`, index vide. État final : 140 fichiers tracked modifiés, 223 untracked, 0 staged ; état initial réellement observé : 134 tracked modifiés, 216 untracked, 0 staged.
