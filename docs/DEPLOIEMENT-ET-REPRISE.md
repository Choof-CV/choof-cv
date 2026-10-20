# CHOOF CV — Déploiement, exploitation et reprise par un tiers

Référence : CDC v1.0, §12.1, §12.3 « Le développeur fournit une procédure d'installation, de déploiement, de
sauvegarde et de reprise par un tiers », §16. Version du 12/10/2026.

Ce guide décrit **ce qu'il faut déployer et comment**, sans choisir d'hébergeur : le choix du prestataire et de la
région est **O-001, à valider par Choof CV**. L'installation locale de développement est décrite dans
[LOCAL-RUNBOOK.md](LOCAL-RUNBOOK.md) ; la sauvegarde dans [BACKUP-RESTORE.md](BACKUP-RESTORE.md).

## 1. Architecture

```
 Application mobile (iOS, Android)        Console d'administration (site web statique)
            │  HTTPS                                   │  HTTPS (même origine que /v1)
            └──────────────────┬───────────────────────┘
                     Proxy HTTPS (certificat, compression)
                               │
                 API CHOOF CV (Node.js 24, NestJS) ── FFmpeg (traitement vidéo, HLS)
                 │            │             │              │
          PostgreSQL 18   Stockage S3    SMTP (e-mails)   Twilio (SMS)   APNs / FCM (notifications push)
                          (fichiers
                           privés)
```

| Composant | Rôle | Exigence |
| --- | --- | --- |
| API (`apps/api`, `dist/main.js`) | Règles métier, droits, traitement vidéo, envoi des notifications, rappels | Node.js 24.12, 2 vCPU et 4 Go de RAM au départ (FFmpeg) |
| Worker (`dist/worker.js`) | Processus de fond (cycle de vie) | Même image que l'API |
| PostgreSQL | Données | Version **18**, sauvegardes quotidiennes, connexion chiffrée |
| Stockage S3 compatible | Photos, CV PDF, vidéos, flux HLS, pièces jointes | Compartiment **privé** (aucun accès public), compatible S3 |
| FFmpeg | Compression, miniature, streaming 360p/540p/720p | Version 8.1, **build LGPL** sans GPL ni « nonfree » (voir §7) |
| SMTP | Codes de vérification par e-mail | Fournisseur de lancement : O-006 |
| Twilio | Codes par SMS | Compte au nom de Choof CV : O-005 |
| APNs (Apple) / FCM (Google) | Notifications push : l'application enregistre le jeton natif de l'appareil ; l'API prépare et suit chaque envoi | Envoi réel **prêt** (APNs et FCM, sans bibliothèque) : actif dès que les identifiants Apple (clé .p8) et Google (compte de service) sont configurés ; sinon journal (développement) |
| Console (`apps/admin`) | Site statique (`dist/`) | Servi sur la **même origine** que `/v1`, derrière le proxy |

## 2. Environnements

| Environnement | Usage | Données |
| --- | --- | --- |
| Développement | Poste du développeur ([LOCAL-RUNBOOK.md](LOCAL-RUNBOOK.md)) | Fictives |
| **Préproduction** | Recette (§12.2, §15), séparée de la production | De test uniquement |
| Production | Utilisateurs réels | Réelles |

Chaque environnement a **sa propre base, son propre compartiment et ses propres secrets**. Jamais de données de
production en préproduction.

## 3. Configuration

La référence de toutes les variables est `.env.example` (racine du dépôt). Les **secrets ne sont jamais dans une
variable ni dans le dépôt** : la variable donne le chemin d'un fichier lisible seulement par le service.

| Domaine | Variables |
| --- | --- |
| Général | `NODE_ENV=production`, `HOST`, `PORT`, `LOG_LEVEL`, `OPENAPI_ENABLED` (désactivé en production sauf besoin) |
| Base | `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD_FILE`, `DATABASE_SSL_MODE`, `DATABASE_SSL_CA_FILE` |
| Stockage | `MEDIA_S3_ENDPOINT`, `MEDIA_S3_REGION`, `MEDIA_S3_BUCKET`, `MEDIA_S3_ACCESS_KEY_FILE`, `MEDIA_S3_SECRET_KEY_FILE` |
| Vidéo | `VIDEO_FFMPEG_PATH` |
| E-mail | `SMTP_HOST`, `SMTP_PORT`, `SMTP_TLS`, `SMTP_USER`, `SMTP_PASSWORD_FILE`, `SMTP_FROM` |
| SMS | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN_FILE`, `TWILIO_FROM` ou `TWILIO_MESSAGING_SERVICE_SID` |
| Notifications push | `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY_FILE`, `APNS_BUNDLE_ID`, `APNS_ENVIRONMENT` ; `FCM_SERVICE_ACCOUNT_FILE` |
| Vidéo en direct | `LIVEKIT_URL` (wss://…), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET_FILE` (D-064) |
| Application mobile (à la compilation) | `EXPO_PUBLIC_API_URL` = adresse **HTTPS** publique de l'API (configuration publique, jamais un secret) |

En production, l'inscription répond 503 si l'e-mail ou le SMS ne sont pas configurés (aucun code n'est écrit dans
les journaux).

### Contrôle avant préproduction

Le [contrôle de préparation](PREPRODUCTION-PREPARATION.md) vérifie la configuration sans envoi de SMS/e-mail ni migration. Pour PostgreSQL hébergé, configurer `DATABASE_SSL_MODE=verify-full` et `DATABASE_SSL_CA_FILE` ; monter la même autorité PEM pour tous les processus. Le certificat et le nom du serveur sont vérifiés, sans repli en clair. Le mode local par défaut reste `disable`.

## 4. Premier déploiement

Serveur unique (API, worker, relais HTTPS Caddy et console) : `infra/preproduction/compose.yaml` (D-071), validé par
`infra/preproduction/validate.sh` ; guide Scaleway pas à pas : [PREPRODUCTION-SCALEWAY.md](PREPRODUCTION-SCALEWAY.md).

1. **Créer les ressources** (comptes au nom de Choof CV, §12.3) : serveur ou conteneurs, PostgreSQL 18, compartiment
   S3 privé, nom de domaine, certificat HTTPS.
2. **Base** : créer la base et un rôle dédié (pas le super-utilisateur) ; placer le mot de passe dans un fichier
   de secret.
3. **Images** (depuis la racine du dépôt) :
   - API : `docker build -f apps/api/Dockerfile -t choofcv-api:<version> .` — base épinglée par empreinte,
     dépendances d'exécution seules, utilisateur non administrateur, **FFmpeg inclus** (`/opt/ffmpeg`, archive
     vérifiée par son empreinte SHA-256, avec sa licence et l'adresse de ses sources, D-063) ;
     `VIDEO_FFMPEG_PATH` est déjà réglé dans l'image ;
   - migrations (outillage, jamais lancé par l'API) :
     `docker build -f apps/api/Dockerfile --target migrate -t choofcv-migrate:<version> .`
   - contrôle des deux images : `bash apps/api/scripts/validate-image.sh choofcv-api:<version>
     choofcv-migrate:<version>` (migrations réelles, `/health`, FFmpeg, comptes du personnel).
4. **Migrations** (l'API ne les applique jamais seule), avec les mêmes variables `DATABASE_*` que l'API :
   `docker run --rm -e DATABASE_HOST=… -e DATABASE_NAME=… -e DATABASE_USER=… -e DATABASE_PASSWORD_FILE=/run/secrets/db
   -v <fichier du mot de passe>:/run/secrets/db:ro choofcv-migrate:<version> up`
   (ou `pnpm --filter @choofcv/api db:migrate` depuis une copie du dépôt à la même version). Toutes les migrations
   sont appliquées dans une transaction ; un échec annule tout.
5. **Compte administrateur**, dans l'image de l'API :
   `docker run --rm [variables DATABASE_*] -v <fichier du mot de passe du compte>:/run/secrets/staff:ro
   choofcv-api:<version> node db/staff.ts create --role ADMIN --email <adresse> --password-file /run/secrets/staff`.
6. **Démarrer** l'API avec `BACKGROUND_JOBS_ENABLED=false` si un worker séparé est lancé, puis le worker (`node dist/worker.js`) qui active lui-même les traitements de fond. Cela évite de lancer ces traitements sur chaque réplique HTTP. Vérifier `GET /health` (200).
7. **Console** : `pnpm --filter @choofcv/admin build`, publier `apps/admin/dist/` derrière le proxy ; le proxy
   transmet `/v1/*` à l'API (même origine).
8. **Contenus** : publier les textes légaux validés (G-11), la FAQ et l'aide depuis la console ; vérifier les
   référentiels.
9. **Application mobile** (comptes Expo, Apple, Google requis) :
   - fixer `EXPO_PUBLIC_API_URL` (HTTPS) dans l'environnement de compilation EAS ;
   - `eas build --profile preview` (test interne : APK Android, iPhone enregistrés) puis
     `eas build --profile production` ;
   - `eas submit --profile production` vers l'App Store et Google Play ;
   - identifiant `ma.choofcv.app`, version 1.0.0 (à incrémenter à chaque publication).
10. **Sauvegarde** : planifier `dist/backup.js create` (quotidien) et faire un **exercice de restauration** sur la
    préproduction avant la mise en production (§15) — [BACKUP-RESTORE.md](BACKUP-RESTORE.md).
11. **Supervision** : surveillance externe de `GET /health` chez l'hébergeur (alerte si indisponible), en plus du
    tableau de bord de la console (erreurs, délais, disponibilité observée).

## 5. Mise à jour (nouvelle version)

1. Lire les notes de version et les nouvelles migrations (`apps/api/db/migrations`, partie « Down » comprise).
2. **Sauvegarder** (base + fichiers).
3. Déployer d'abord en **préproduction**, rejouer les parcours touchés ([PLAN-DE-RECETTE.md](PLAN-DE-RECETTE.md)).
4. En production : appliquer les migrations, puis remplacer l'API et le worker (nouvelle image), vérifier
   `/health` et le tableau de bord.
5. Application mobile : publier la nouvelle version ; si l'ancienne n'est plus compatible, relever la **version
   minimale** dans la console (Paramètres) : les anciennes versions affichent alors un écran de mise à jour.

**Retour arrière** : redéployer l'image précédente. Si une migration doit être annulée :
`choofcv-migrate:<version> down` (ou `pnpm --filter @choofcv/api db:rollback`) annule **une** migration ; lire sa partie « Down » avant (perte possible
des données créées depuis). En cas de doute : restaurer la sauvegarde dans une nouvelle base.

## 6. Exploitation courante

| Fréquence | Tâche |
| --- | --- |
| Chaque jour | Tableau de bord : erreurs, délais, disponibilité ; signalements urgents |
| Chaque jour | Vérifier que la sauvegarde de la nuit a réussi (`backup.js verify`) |
| Chaque semaine | Modération : files vidéo, entreprises à vérifier, demandes de données |
| Chaque mois | Mises à jour de sécurité du système et des images ; revue des comptes du personnel |
| Chaque trimestre | Exercice de restauration ; revue des secrets (rotation) |
| À chaque version d'Expo | Revérifier les versions minimales ([APPAREILS-COMPATIBLES.md](APPAREILS-COMPATIBLES.md)) |

Incidents : [PROCEDURES-EXPLOITATION.md](PROCEDURES-EXPLOITATION.md).

## 7. Licences et validations à obtenir avant la production

| Élément | Licence | Statut |
| --- | --- | --- |
| Dépendances npm | Liste autorisée (`license-policy.json`), contrôlée par `pnpm licenses:check` | Validé (D-035 et suivantes) |
| Polices Archivo, IBM Plex Sans, IBM Plex Sans Arabic | OFL-1.1 | Validé par écrit (D-062) |
| **FFmpeg** (build BtbN « lgpl », H.264 par OpenH264) | **LGPL-3.0** ; exécuté comme programme séparé (non lié au code) | Licence **validée par écrit** (D-063, 12/10/2026). **Brevets H.264 à vérifier** avant la production (OpenH264 compilé dans FFmpeg ne bénéficie pas de la licence de brevets de Cisco) |
| Images Docker (Node, PostgreSQL) | Voir `license-policy.json` (`nonNpmTools`) | Couches système « à vérifier » |

## 8. Reprise par un tiers (réversibilité, §12.3)

Ce qu'un nouveau développeur ou prestataire doit recevoir, et dans quel ordre l'utiliser :

1. **Accès** (remis par Choof CV, jamais par messagerie en clair) : dépôt Git, hébergeur, base, stockage, domaine,
   comptes Expo / Apple / Google, e-mail, Twilio. Tous au nom de Choof CV.
2. **À lire, dans l'ordre** :
   - le CDC v1.0 ;
   - [MVP-SCOPE.md](MVP-SCOPE.md) (périmètre et arbitrages) et [TECHNICAL-DECISIONS.md](TECHNICAL-DECISIONS.md)
     (décisions et questions ouvertes) ;
   - [DELIVERY-CHECKLIST.md](DELIVERY-CHECKLIST.md) (état de chaque exigence) ;
   - ce guide, [LOCAL-RUNBOOK.md](LOCAL-RUNBOOK.md), [BACKUP-RESTORE.md](BACKUP-RESTORE.md) ;
   - [DOCUMENTATION-FONCTIONNELLE.md](DOCUMENTATION-FONCTIONNELLE.md) et
     [GUIDE-ADMINISTRATION.md](GUIDE-ADMINISTRATION.md).
3. **Installer le poste** ([LOCAL-RUNBOOK.md](LOCAL-RUNBOOK.md)), lancer `pnpm check` et les tests d'intégration :
   tout doit passer avant toute modification.
4. **Structure du dépôt** :

| Dossier | Contenu |
| --- | --- |
| `apps/api` | API NestJS : `src/` (un dossier par domaine), `db/migrations/` (SQL versionné), `test/` (unitaires et intégration) |
| `apps/mobile` | Application Expo : `src/screens`, `src/services` (appels API testables), `src/i18n` (français, arabe), `src/theme` |
| `apps/admin` | Console Vite/React, contrats partagés avec l'API |
| `packages/config` | Configuration partagée (TypeScript, ESLint) |
| `docs/` | Documentation, décisions, preuves |
| `scripts/` | Licences, services locaux, outils |

5. **Règles du projet** : versions de paquets exactes et publiées depuis plus de 24 h ; toute nouvelle licence
   validée par écrit ; aucun secret dans le dépôt ; chaque changement de base par une nouvelle migration (jamais
   modifier une migration déjà appliquée) ; tests pour toute règle métier.
6. **Contrat d'API** : documentation OpenAPI servie par l'API (`/docs`, `/openapi.json` quand `OPENAPI_ENABLED`).
7. **Assistance au transfert** : modalités et durée à fixer au contrat (§18 « Réversibilité »).
