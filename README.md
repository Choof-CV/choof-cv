# CHOOF CV

Application mobile de recrutement par CV vidéo — monorepo du projet.

> **État : LOT 01 — socle technique.** Le dépôt ne contient encore aucune application ni logique métier.
> Cadrage : [`docs/`](docs/) — périmètre, décisions et roadmap.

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
| `pnpm test`                         | Tests des scripts d'outillage (`node:test`)                                      |
| `pnpm secrets:scan`                 | gitleaks sur tout l'historique Git                                               |
| `pnpm secrets:scan:staged`          | gitleaks sur les fichiers indexés, à lancer avant chaque commit                  |
| `pnpm licenses:check`               | Contrôle des licences + fraîcheur de l'inventaire                                |
| `pnpm licenses:inventory`           | Régénère [`docs/LICENSE-INVENTORY.md`](docs/LICENSE-INVENTORY.md)                |
| `pnpm dev:up` / `pnpm dev:down`     | Démarre / arrête les services locaux (PostgreSQL, S3, e-mail), volumes conservés |

Environnement local (WSL2, Docker Engine, secrets hors dépôt, services) : [`docs/LOCAL-RUNBOOK.md`](docs/LOCAL-RUNBOOK.md).

## Structure

```text
.
├── .github/workflows/ci.yml   # CI : qualité + détection de secrets
├── packages/config/           # tsconfig strict, ESLint et Prettier partagés
├── scripts/                   # outillage du dépôt (licences)
├── docs/                      # cadrage, décisions, roadmap, inventaire des licences
└── license-policy.json        # licences autorisées (CDC §12.3, D-035)
```

Les applications (`apps/api`, `apps/mobile`, `apps/admin`) arrivent aux lots suivants ; voir [`docs/DEVELOPMENT-ROADMAP.md`](docs/DEVELOPMENT-ROADMAP.md).

## Règles du dépôt

- Conventions Git : [`CONTRIBUTING.md`](CONTRIBUTING.md).
- **Licences** : seules MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause et ISC sont autorisées d'avance ; BlueOak-1.0.0 uniquement pour l'outillage de développement. Toute autre licence ou tout service payant exige une validation écrite (CDC §12.3).
- **Secrets** : jamais dans le dépôt ; `.env` est ignoré, seul un `.env.example` sans valeurs sera versionné.
- **Périmètre** : aucune fonctionnalité post-MVP n'est développée ni préparée (D-033).
- Compatibilité React Native / pnpm : [`docs/REACT-NATIVE-PNPM.md`](docs/REACT-NATIVE-PNPM.md).
