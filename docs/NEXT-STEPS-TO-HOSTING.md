# CHOOF CV — Prochaines étapes jusqu'à l'hébergement (16/10/2026)

Rapport de passation pour la suite. Source de vérité : CDC v1.0 du 18/09/2026. À lire avec
[HANDOFF-NEXT-STEPS.md](HANDOFF-NEXT-STEPS.md), [DEPLOIEMENT-ET-REPRISE.md](DEPLOIEMENT-ET-REPRISE.md),
[PREPRODUCTION-PREPARATION.md](PREPRODUCTION-PREPARATION.md) et [CHIFFRAGE-ET-FOURNISSEURS.md](CHIFFRAGE-ET-FOURNISSEURS.md).

## 1. État au 16/10/2026

- **`main` est la référence** (GitHub `Choof-CV/choof-cv`), avec la CI verte (4/4) à chaque fusion :
  - PR #2 : application complète ;
  - PR #3 : correctif du journal de modération (migration `20261028090000000_moderation_object_types_fix`) ;
  - PR #4 : fil public des CV vidéo visible sans compte (D-067, migration `20261029090000000_guest_talents`), vraies
    « vues » des annonces, médias des annonces dans la console ;
  - PR #5 : PostgreSQL chiffré (TLS vérifié) et contrôle de préparation `dist/preflight.js`.
- Toutes les fonctions obligatoires du CDC sont codées et testées. **Le code n'attend plus que les décisions et les
  comptes de Choof CV** (sections 3 à 5).
- **Fil public (D-067)** : ajout au périmètre demandé par Choof CV ; **ne pas le mettre en ligne** avant l'accord écrit
  de Hiba et sa mention dans la politique de confidentialité.
- **Travail de l'autre copie `DesktopCHOOFCV`** : sauvegardé sur la branche `wip/codex-recruiter-web` (non fusionnée,
  lignée de code différente). Elle contient notamment l'**espace recruteur web** (`docs/RECRUITER-WEB.md`).
- **Base de développement `choofcv_dev`** : partagée par les deux copies ; elle contient des migrations de l'autre
  copie. Appliquer les migrations de `main` sans contrôle d'ordre, **sur cette base de développement uniquement**.
- **Disque C:** garder plusieurs Go libres : à 0 Go, WSL et Docker tombent en « I/O error ».

## 2. Règles de travail sur le dépôt

1. Toujours partir de `main` à jour, sur une branche (`feat/…`, `fix/…`) ; jamais de travail dans `DesktopCHOOFCV`.
2. **Ne pas commiter `apps/mobile/eas.json`** modifié localement : il contient l'adresse temporaire du tunnel de démo.
3. Toute nouvelle migration est datée **après** `20261029090000000` et ajoutée à `migrations.int.test.ts` ; les tests
   de rollback utilisent `migrationsSince()` (`test/integration/database.ts`), jamais un nombre écrit en dur.
4. On ne fusionne une PR **qu'après les 4 vérifications vertes**. Le GitHub CLI n'est pas installé : Omar crée les
   PR depuis le lien « compare ».
5. Si Hiba retient l'espace recruteur web (A5), le **reporter dans `main`** écran par écran depuis
   `wip/codex-recruiter-web`, en réutilisant l'API de `main`.

## 3. Ce qu'il faut de Choof CV avant l'hébergement (Omar et Hiba, pas l'outil)

Tous les comptes sont ouverts **au nom de Choof CV** (§12.3). Aucun secret ne passe dans la conversation ni dans le
dépôt : on les dépose dans des fichiers hors dépôt (variables `*_FILE`).

| Élément | Choix conseillé | Coût indicatif |
| --- | --- | --- |
| Hébergeur (O-001) | **Scaleway, Paris** : PostgreSQL géré, Object Storage, conteneur ou instance | ≈ 70 €/mois au départ |
| Nom de domaine | `.ma` ou `.com`, par exemple `api.<domaine>` et `admin.<domaine>` | ≈ 1–2 €/mois |
| E-mail transactionnel (O-006) | Brevo, sur le domaine de Choof CV (Gmail réservé aux tests) | 0 € au départ |
| SMS (O-005) | Twilio : compte et expéditeur autorisé | à l'usage |
| Vidéo en direct (O-004) | LiveKit Cloud : projet `choof-cv` existant, **nouvelle clé** pour la préproduction et la production | selon l'usage |
| Push iOS | Apple Developer : clé APNs `.p8` | 99 $/an |
| Push Android et publication | Google Play (25 $) et Firebase : compte de service FCM | 25 $ une fois |
| Avis juridique | Hébergement hors du Maroc (loi 09-08, CNDP), brevets H.264, textes légaux | — |

## 4. Mise en préproduction (dès que l'hébergeur et le domaine existent)

Suivre [DEPLOIEMENT-ET-REPRISE.md](DEPLOIEMENT-ET-REPRISE.md) §3–§4 et [PREPRODUCTION-PREPARATION.md](PREPRODUCTION-PREPARATION.md).
**Scaleway, pas à pas : [PREPRODUCTION-SCALEWAY.md](PREPRODUCTION-SCALEWAY.md)** (lancement du serveur par
`infra/preproduction/compose.yaml`, D-071).

1. **Créer un environnement séparé** de la future production : base PostgreSQL 18 dédiée (rôle applicatif non
   super-utilisateur), compartiment S3 **privé** dédié, et sous-domaines HTTPS.
2. **Configuration** : partir de `infra/preproduction.env.example` et `.env.example`. Points à régler :
   - `NODE_ENV=production` ;
   - `DATABASE_SSL_MODE=verify-full` avec l'autorité de l'hébergeur (`DATABASE_SSL_CA_FILE`) ;
   - S3 en HTTPS ;
   - SMTP du domaine ;
   - `TWILIO_*`, `APNS_*`, `FCM_SERVICE_ACCOUNT_FILE`, `LIVEKIT_*` ;
   - `OPENAPI_ENABLED` selon la décision prise ;
   - `TRUST_PROXY_HOPS` (nombre de relais devant l'API, en général 1) : sans lui, les limites par adresse du fil
     public bloqueraient tous les visiteurs derrière le reverse proxy.

   Tous les secrets vont en fichiers montés en lecture seule, hors dépôt.
3. **Images** : construire et pousser vers le registre de l'hébergeur :
   - `docker build -f apps/api/Dockerfile -t choofcv-api .` (API avec FFmpeg LGPL) ;
   - `docker build -f apps/api/Dockerfile --target migrate -t choofcv-migrate .` ;
   - puis valider avec `bash apps/api/scripts/validate-image.sh`.
4. **Contrôle de préparation**, dans l'environnement cible :
   - `node dist/preflight.js` ;
   - `node dist/preflight.js --connect` (TLS actif, PostgreSQL ≥ 18, rôle non super-utilisateur).

   Le code 0 est attendu. Il ne prouve pas les envois réels.
5. **Migrations** avec l'image `migrate`, **contrôle d'ordre conservé** : la base de préproduction est neuve, donc sans
   migration étrangère.
6. **Démarrer l'API** derrière HTTPS. Vérifier `/health`, la console d'administration et la création des comptes du
   personnel (`bootstrap-admin`, ADMIN et MODERATOR en ligne de commande).
7. **Sauvegardes** :
   - planifier `dist/backup.js create`, avec une copie hors site chiffrée ;
   - refaire **l'exercice de restauration** sur la préproduction, ce que le §15 « Sauvegarde » exige avant la
     production ([BACKUP-RESTORE.md](BACKUP-RESTORE.md)).
8. **Supervision** : surveiller la disponibilité de l'extérieur (`/health`) et les journaux. La console fournit déjà les
   délais et la disponibilité observée.
9. **Envois réels à attester** : e-mail du domaine, SMS Twilio, push APNs et FCM, appel LiveKit à deux. Consigner les
   preuves dans `docs/evidence/`.

## 5. Après l'hébergement

1. Mettre l'adresse HTTPS de la préproduction dans `EXPO_PUBLIC_API_URL` de l'environnement EAS, puis lancer
   `eas build --profile preview` pour iOS et Android. La vidéo en direct n'existe que dans ces versions, pas dans
   Expo Go. Il faut refaire l'APK : celui du 13/10 n'a ni les directs ni l'équipe.
2. **Recette** des 11 parcours ([PLAN-DE-RECETTE.md](PLAN-DE-RECETTE.md)) sur les appareils de
   [APPAREILS-COMPATIBLES.md](APPAREILS-COMPATIBLES.md). Aucune anomalie bloquante ou majeure ne doit rester ouverte.
3. Obtenir les décisions de Hiba et les reporter dans le code :
   - A12 (coordonnées du candidat) ;
   - O-014 (conservation et effacement) ;
   - O-038 (plafond d'offres, saisi dans la console) ;
   - O-015 (relecture de l'arabe) ;
   - maquettes signées et textes légaux.
4. Faire signer le **procès-verbal** par Hiba ; mettre en production (mêmes étapes, nouveaux secrets) ; publier sur
   l'App Store et Google Play ; **remettre les accès** ; former à l'administration
   ([GUIDE-ADMINISTRATION.md](GUIDE-ADMINISTRATION.md)) ; puis **60 jours de garantie**.

## 6. Lancer en local (poste d'Omar)

- Services : `pnpm dev:up` depuis `Desktop\CHOOFCV`, qui démarre PostgreSQL, S3 et Mailpit dans WSL.
- API : `C:\Users\omare\.choofcv\api.ps1`, qui lance `dist/main.js` de `CHOOFCV-auth` avec `Desktop\CHOOFCV\.env`.
- Mobile : relais `apps/mobile/tools/lan-proxy.mjs 3000 3000 <IP>`, puis Expo avec
  `EXPO_PUBLIC_API_URL=http://<IP>:3000` et `--go --lan`. Expo Go doit être connecté au compte Expo `choofcv`, comme
  le CLI.
- Intégration : dans WSL, **un fichier à la fois**, avec
  `CHOOFCV_TEST_FFMPEG=/home/omare/.local/opt/choofcv-video/bin/ffmpeg`. La suite complète se lance en CI.
