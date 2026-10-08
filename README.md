# CHOOF CV

Application mobile de recrutement par CV vidéo — monorepo du projet.

> **État : MVP local en cours de recette ; livraison non validée.**
> [Pré-livraison V1](docs/FINAL-V1-MVP-PRE-DELIVERY-REPORT.md) · [Lancement iPhone / Expo Go](apps/mobile/README.md)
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
├── apps/api/                  # API NestJS et worker (LOT 03 : squelette, sans logique métier)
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
