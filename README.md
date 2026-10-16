# CHOOF CV

Partage interne des profils et invitations des recruteurs dans une même entreprise : [TEAM-SHARING.md](docs/TEAM-SHARING.md).

Annonces entreprise avec image ou vidéo, aperçu, fil candidat et modération : [CAMPAIGNS-MEDIA.md](docs/CAMPAIGNS-MEDIA.md).

Application mobile de recrutement par CV vidéo — monorepo du projet.

> **État : API, comptes vérifiés, profils de base, Speed Meetings PostgreSQL et parcours mobile de recette.** Le MVP complet du CDC reste en cours ; le fil de CV vidéo est encore un POC.
> Cadrage : [`docs/`](docs/) — périmètre, décisions et roadmap.

### Espace recruteur web

`pnpm dev:recruiter-web` compile et sert l’espace recruteur sur <http://127.0.0.1:4173>, connecté à l’API locale. Même compte que sur mobile, navigation adaptée à l’ordinateur, français/arabe, offres, candidatures, messages, équipe et Speed Meetings. Configuration et recette : [RECRUITER-WEB.md](docs/RECRUITER-WEB.md).

### Tester les Speed Meetings et le recrutement urgent

```bash
pnpm demo:speed-meetings
```

Ouvrir <http://127.0.0.1:3100/speed-meeting-demo> et choisir un compte fictif. Deux fenêtres permettent de tester recruteur et candidat : création, invitation, inscription, attente, entretien vidéo WebRTC et décision. Français/arabe et RTL sont disponibles. La démonstration utilise un fichier local persistant, sans Docker ni compte fournisseur ; elle est désactivée dans l'API normale et interdite en production.

Guide, recette et limites de livraison : [`docs/SPEED-MEETINGS.md`](docs/SPEED-MEETINGS.md).

### Comptes inscrits et stockage PostgreSQL

Le module d'identité peut être activé avec `AUTH_ENABLED=true` et les variables de `.env.example`. Il fournit inscription e-mail avec code, connexion/récupération, profils de base, validation entreprise par admin et Speed Meetings persistés dans le schéma `choofcv_v1`.

Sous Windows, garder `pnpm dev:keepalive` ouvert, puis lancer `pnpm dev:identity` dans un second terminal. Application : <http://127.0.0.1:3000/recruitment> ; codes de test dans Mailpit : <http://127.0.0.1:8025>. Cette livraison est une recette locale, avec fournisseur e-mail de production encore à approuver.

Configuration, accès admin et recette : [`docs/IDENTITY-POSTGRES.md`](docs/IDENTITY-POSTGRES.md).

### Parcours mobile connecté

Le design original de Claude a été retrouvé dans `CHOOFCV-auth/apps/mobile` et restauré dans `apps/mobile` : accueil, inscription en trois étapes, documents, OTP et navigation FR/AR. `pnpm --filter @choofcv/feed-poc start` ouvre cette application depuis le point d'entrée habituel ; `pnpm dev:mobile` lance directement le projet original restauré. Voir [`docs/DESIGN-RESTORATION.md`](docs/DESIGN-RESTORATION.md) pour la compatibilité API et les limites des écrans métier.

Le client minimal des comptes/profils/Speed Meetings demeure accessible avec `EXPO_PUBLIC_APP_MODE=recipe` : [`docs/MOBILE-RECRUITMENT.md`](docs/MOBILE-RECRUITMENT.md). Pour retrouver le POC de mesure, définir `EXPO_PUBLIC_APP_MODE=feed-poc` avant de lancer ou construire.

## Prérequis

| Outil    | Version                 | Remarque                                                                 |
| -------- | ----------------------- | ------------------------------------------------------------------------ |
| Node.js  | 24.12.0 (voir `.nvmrc`) | LTS ; imposée par `engines`                                              |
| pnpm     | 11.27.1                 | Fournie par Corepack (inclus avec Node 24) via le champ `packageManager` |
| gitleaks | 8.30.1                  | Détection de secrets — installation ci-dessous                           |
| Git      | récent                  | Fins de ligne LF imposées par `.gitattributes`                           |

## Installation

```bash
corepack enable
```

```bash
pnpm install
```

Sans droits pour `corepack enable`, préfixer les commandes par `corepack` (ex. `corepack pnpm install`).

### Désactiver la télémétrie Turborepo (une fois par poste)

```bash
pnpm exec turbo telemetry disable
```

Le cache distant Turborepo est désactivé dans `turbo.json` : aucun compte externe n'est utilisé.

### Installer gitleaks

Télécharger l'archive de votre plateforme depuis la [release officielle v8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1), vérifier son empreinte avec `gitleaks_8.30.1_checksums.txt`, puis placer l'exécutable dans le `PATH`.

## Commandes

| Commande                            | Rôle                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| `pnpm check`                        | Tous les contrôles ci-dessous, dans l'ordre de la CI                             |
| `pnpm format` / `pnpm format:check` | Formatage Prettier (écriture / vérification)                                     |
| `pnpm lint`                         | ESLint sur tous les paquets et la racine (via Turborepo)                         |
| `pnpm typecheck`                    | TypeScript strict sur tous les paquets et la racine (via Turborepo)              |
| `pnpm test`                         | Tests des scripts d'outillage (`node:test`) et de l'API (Vitest, sans Docker)    |
| `pnpm secrets:scan`                 | gitleaks sur tout l'historique Git                                               |
| `pnpm secrets:scan:staged`          | gitleaks sur les fichiers indexés, à lancer avant chaque commit                  |
| `pnpm licenses:check`               | Contrôle des licences + fraîcheur de l'inventaire                                |
| `pnpm licenses:inventory`           | Régénère [`docs/LICENSE-INVENTORY.md`](docs/LICENSE-INVENTORY.md)                |
| `pnpm dev:up` / `pnpm dev:down`     | Démarre / arrête les services locaux (PostgreSQL, S3, e-mail), volumes conservés |

Environnement local (WSL2, Docker Engine, secrets hors dépôt, services) et API locale (démarrage, tests d'intégration, image Docker) : [`docs/LOCAL-RUNBOOK.md`](docs/LOCAL-RUNBOOK.md).

## Structure

```text
.
├── .github/workflows/ci.yml   # CI : qualité, secrets, intégration PostgreSQL, image Docker de l'API
├── apps/api/                  # API NestJS, worker et démonstration locale Speed Meeting
├── packages/config/           # tsconfig strict, ESLint et Prettier partagés
├── scripts/                   # outillage du dépôt (licences, services locaux)
├── docs/                      # cadrage, décisions, roadmap, inventaire des licences, runbook
└── license-policy.json        # licences autorisées (CDC §12.3)
```

Les applications mobile et d'administration (`apps/mobile`, `apps/admin`) arrivent aux lots suivants ; voir [`docs/DEVELOPMENT-ROADMAP.md`](docs/DEVELOPMENT-ROADMAP.md).

## Règles du dépôt

- Conventions Git : [`CONTRIBUTING.md`](CONTRIBUTING.md).
- **Licences** : liste autorisée dans [`license-policy.json`](license-policy.json) (générale, outillage de développement uniquement, exception nominative ; décisions D-035, D-036, D-040, D-046 à D-049). Toute autre licence ou tout service payant exige une validation écrite (CDC §12.3).
- **Secrets** : jamais dans le dépôt ; `.env` est ignoré, seul un `.env.example` sans valeurs sera versionné.
- **Périmètre** : aucune fonctionnalité post-MVP n'est développée ni préparée (D-033).
- Compatibilité React Native / pnpm : [`docs/REACT-NATIVE-PNPM.md`](docs/REACT-NATIVE-PNPM.md).
