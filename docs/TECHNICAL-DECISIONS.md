# CHOOF CV — Décisions techniques

| Élément | Valeur |
|---|---|
| **Version** | **0.2** |
| **Source fonctionnelle** | **CDC Choof CV v1.0 du 18/09/2026** |
| **Statut** | **Cadrage technique — non définitif** |
| Date | 23 septembre 2026 |
| Source utilisée | `Cahier_des_charges_Choof_CV (1).docx` (hors dépôt, non modifié) |
| Références | [PROJECT-TECHNICAL-FRAMING.md](PROJECT-TECHNICAL-FRAMING.md) (analyses et comparatifs) · [MVP-SCOPE.md](MVP-SCOPE.md) (arbitrages A1–A14) |

> **Décisions acceptées à ce jour : D-001, D-004, D-005, D-006, D-024, D-033, D-035, D-036, D-037, D-038, D-039, D-040, D-041, D-042, D-043, D-044, D-045, D-046, D-047, D-048, D-049, D-007 ; O-027 (moteur clé-valeur local uniquement) ; O-002 et O-021 résolues ; acceptations partielles pour le LOT 03 : D-021 (API), D-026 (logs JSON), D-028 (Vitest, Supertest, Testcontainers)** (validations écrites des 23, 24, 25 et 27/09/2026 : lancement et exécution du LOT 01, pré-cadrage et installation Docker du LOT 02, choix du magasin clé-valeur local, décisions du LOT 03 — section 4 octies —, décisions du LOT 08 — section 4 nonies). Toutes les autres entrées sont des propositions ou des questions ouvertes en attente de validation écrite de Choof CV (CDC §12.3, §17.1).

## Règles d'autorité et statuts

**Un sujet = un seul identifiant autoritaire.**
- **D-xxx** : propositions techniques (ce document).
- **O-xxx** : décisions techniques ouvertes (ce document).
- **Axx** : arbitrages de périmètre produit — **source autoritaire : [MVP-SCOPE.md §4](MVP-SCOPE.md#4-arbitrages-de-périmètre-source-autoritaire)** ; ce document ne fait qu'y renvoyer.

**Statuts :**
| Statut | Signification |
|---|---|
| `PROPOSÉE — À VALIDER` | Recommandation du cadrage, sans information manquante connue ; exige une validation écrite avant le lot concerné. **N'est pas une décision prise.** |
| `PROPOSITION — DÉCISION OUVERTE` | Une proposition existe, mais la décision dépend d'une mesure (POC), d'un avis ou d'un arbitrage non encore disponible. |
| `OUVERTE` | Options identifiées, aucune proposition retenue. |
| `ACCEPTÉE` | Validée par écrit (date + source de la validation). À ce jour : D-001, D-004, D-005, D-006, D-007, D-024, D-033, D-035 à D-049 ; O-027 (moteur clé-valeur local uniquement) ; partiellement, pour le LOT 03 : D-021, D-026, D-028 (section 4 octies). |
| `RETIRÉE (v0.2)` | Entrée v0.1 supprimée ; le sujet est porté par l'identifiant indiqué. |

**Colonnes « Exigence CDC »** : ce que le CDC impose (avec §). Une proposition n'est jamais une exigence du CDC.

---

## 1. Propositions techniques (D-xxx)

| ID | Proposition | Exigence CDC liée | Statut | Lien |
|---|---|---|---|---|
| D-001 | Monorepo TypeScript (pnpm workspaces + Turborepo), **sans cache distant Turborepo** ; compatibilité React Native / pnpm documentée au LOT 01, vérifiée au LOT 05 (R30) | Code complet dans un dépôt contrôlé par Choof CV (§16) — pas d'organisation imposée | **ACCEPTÉE — 23/09/2026** | LOT 01 |
| D-002 | Application mobile unique React Native + Expo, deux espaces par rôle | Android + iOS, base maintenable, technologie à justifier (§12.1) | PROPOSITION — DÉCISION OUVERTE | POC LOT 05 |
| D-003 | Service de build Expo optionnel ; builds possibles via la CI Choof CV | Aucune dépendance payante sans validation (§12.3) | PROPOSÉE — À VALIDER | — |
| D-004 | API NestJS en monolithe modulaire ; worker dans la même base de code | API documentée, règles métier, droits (§12.1) | **ACCEPTÉE — 25/09/2026** (LOT 03 : `apps/api`, deux points d'entrée — API HTTP et worker —, adaptateur HTTP Express ; section 4 octies) | LOT 03 |
| D-005 | REST + OpenAPI 3 ; client généré ; WebSocket pour messagerie et présence | API documentée (§12.1) | **ACCEPTÉE — 25/09/2026** (LOT 03 : REST, OpenAPI 3 accessible localement, versionnement `/v1`, `/health` hors version ; WebSocket et client généré : lots ultérieurs ; section 4 octies) | LOT 03 |
| D-006 | PostgreSQL managé avec PITR. PostgreSQL local (conteneur) dès le LOT 02 ; licence : D-040 ; hébergeur de production : O-001 ; version majeure fixée au LOT 02 : **PostgreSQL 18** (18.6 installé et validé le 24/09/2026, section 4 quater) | Schéma documenté, sauvegarde et restauration (§12.1) | **ACCEPTÉE — 23/09/2026** | LOT 02 (local), LOT 03+ |
| D-007 | Migrations SQL versionnées dans le dépôt | Migrations versionnées (§12.1, §16) | **ACCEPTÉE — 27/09/2026** (up et down testables, commande séparée, jamais au démarrage de l'API, rollback testé sur base isolée ; section 4 nonies) | LOT 08 |
| D-008 | Magasin clé-valeur au **protocole Redis standard** pour files, rate limiting, présence, pub/sub — **produit et licence : O-027** | Non exigé ; support de §6.3, §9.4, §11 | PROPOSITION — DÉCISION OUVERTE | O-027 |
| D-009 | Stockage objet compatible S3 privé + URLs présignées (documents, images, pièces jointes) | Stockage privé, liens limités dans le temps (§11) | PROPOSÉE — À VALIDER | Avant LOT 14 |
| D-010 | Fournisseur vidéo spécialisé derrière `VideoProvider` (les originaux ne sont **plus** inclus : voir O-025) | Import, encodage, compression, miniature, streaming adaptatif, contrôle d'accès (§12.1) | PROPOSÉE — À VALIDER | Fournisseur : O-003 |
| D-011 | HLS adaptatif, lecture signée courte, rendu max 720p | Streaming adaptatif (§12.1), réseau moyen (§5) | PROPOSÉE — À VALIDER | POC LOT 06 |
| D-012 | Upload reprenable (tus/multipart) directement vers le point d'ingestion (fournisseur ou stockage Choof CV selon O-025), sans transit par l'API | Reprise d'upload (§12.2) | PROPOSÉE — À VALIDER | O-025 |
| D-013 | SFU WebRTC derrière `LiveProvider`, LiveKit proposé ; logique métier dans l'API | Temps réel (§12.1), direct central (§9.3, §19 « à confirmer techniquement ») | PROPOSITION — DÉCISION OUVERTE | O-004, POC LOT 07 |
| D-014 | Live 1:1 uniquement, sans enregistrement | Maîtrise du coût et protection des participants (§9.3) | PROPOSÉE — À VALIDER | A3 |
| D-015 | Push via FCM HTTP v1 + APNs, jetons natifs | Push mobile (§12.1, §9.2) | PROPOSÉE — À VALIDER | Avant LOT 25 |
| D-016 | *(v0.1 : authentification développée en interne)* | — | **RETIRÉE (v0.2)** | → **O-026** |
| D-017 | MFA (TOTP) obligatoire pour admin/modérateur ; admin sur domaine séparé | Accès sécurisé (§11) — MFA **non exigé** explicitement | PROPOSÉE — À VALIDER | Avant LOT 11 |
| D-018 | Recherche PostgreSQL via module `search` remplaçable | Indexation profils, offres, compétences, filtres (§12.1) | PROPOSÉE — À VALIDER | — |
| D-019 | Matching déterministe (`packages/matching`), pondérations versionnées, raisons stockées | §8 | PROPOSÉE — À VALIDER | — |
| D-020 | Console admin React + Vite séparée | Console responsive (§12.1) | PROPOSÉE — À VALIDER | Avant LOT 11 |
| D-021 | i18next, styles logiques RTL, aucune chaîne en dur | FR/AR + RTL (§12.2) | **ACCEPTÉE — 25/09/2026 pour l'API (LOT 03)** : aucune dépendance de l'API à des textes traduits, codes d'erreur stables et indépendants de la langue ; i18next et RTL pour les applications clientes : **ACCEPTÉE — 27/09/2026 pour `apps/mobile`** (branche `feat/mobile-expo-go`) : i18next + react-i18next, clés typées, français par défaut, RTL natif par `I18nManager` avec rechargement ; catalogue arabe vide tant que O-015 est ouverte (repli sur le français) ; admin web : à valider | LOT 03 (API), socle mobile |
| D-022 | Interfaces internes obligatoires pour chaque fournisseur (vidéo, live, stockage, e-mail, SMS, push, recherche ; authentification si O-026 = B) | Réversibilité (§12.3) | PROPOSÉE — À VALIDER | — |
| D-023 | Environnements local / test / staging minimal / staging complet / production séparés | Préproduction séparée (§12.2) | PROPOSÉE — À VALIDER | — |
| D-024 | GitHub (organisation Choof CV) + GitHub Actions | Dépôt contrôlé par Choof CV (§16) | **ACCEPTÉE — 23/09/2026** | LOT 01 |
| D-025 | Conteneurs + IaC (OpenTofu/Terraform) | Procédure de déploiement et de reprise (§12.3) | PROPOSÉE — À VALIDER | Avant LOT 12 |
| D-026 | Sentry (service payant) + logs JSON sans PII + OpenTelemetry | Mesure : erreurs, performance (§12.1) | **Logs JSON corrélés sans PII : ACCEPTÉS — 25/09/2026** (LOT 03, `pino` / `nestjs-pino` sous réserve de licence) ; Sentry et OpenTelemetry : PROPOSÉE — À VALIDER (service payant, licence à vérifier) | LOT 03 (logs) ; avant LOT 12 |
| D-027 | Analytics maison (événements pseudonymisés en base, pseudonyme stable par HMAC) ; outil tiers optionnel (O-019) | §13, §14 | PROPOSÉE — À VALIDER | — |
| D-028 | Outils de test : Vitest/Jest, Testcontainers, Supertest, RN Testing Library, Maestro, Playwright, k6 | Tests automatisés (§12.2) | **ACCEPTÉE — 25/09/2026 pour le LOT 03** : Vitest (exécuteur), Supertest (HTTP), Testcontainers (intégration PostgreSQL) ; RN Testing Library, Maestro, Playwright, k6 : PROPOSÉE — À VALIDER | LOT 03 |
| D-029 | *(v0.1 : pré-modération)* | — | **RETIRÉE (v0.2)** | → **A7** |
| D-030 | *(v0.1 : un compte = un rôle)* | — | **RETIRÉE (v0.2)** | → **A11** |
| D-031 | *(v0.1 : mot de passe + code)* | — | **RETIRÉE (v0.2)** | → **O-008** |
| D-032 | *(v0.1 : vidéos paysage refusées)* | — | **RETIRÉE (v0.2)** | → **O-010** |
| D-033 | Aucune fonctionnalité post-MVP développée ni préparée par des tables/champs futurs | §4 | **ACCEPTÉE — 23/09/2026** | Tous lots |
| D-034 | POC isolés (branches `poc/*`, jamais fusionnées ; rapports dans `docs/poc/`) avant de figer les fournisseurs | Chiffrage vidéo/live (§18), « à confirmer techniquement » (§19) | PROPOSÉE — À VALIDER | LOTS 05–07 |
| D-035 | Inventaire automatisé des licences en CI et liste d'autorisations : **MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC autorisées d'avance** ; toute autre licence (GPL, AGPL, SSPL, BSL, source-available, etc.) ou tout service payant exige une validation écrite | Aucune licence restrictive sans validation écrite (§12.3) | **ACCEPTÉE — 23/09/2026** | LOT 01 |
| D-036 | Licence **BlueOak-1.0.0 autorisée uniquement pour les dépendances d'outillage de développement** (cas d'origine : `minimatch`, dépendance d'ESLint). Interdite dans les dépendances de production des applications : `scripts/licenses.mjs` la refuse si le paquet figure dans les dépendances de production de `apps/*`. Consignée dans `license-policy.json` (`allowedForDevTooling`) | Aucune licence restrictive sans validation écrite (§12.3) | **ACCEPTÉE — 23/09/2026** | LOT 01 |
| D-037 | **Détection de secrets par gitleaks 8.30.1**, en remplacement de secretlint (écarté : 10 dépendances sous licences hors liste — WTFPL, Python-2.0, Artistic-2.0, CC-BY-3.0, CC0-1.0, BlueOak-1.0.0). **Licence** : MIT, vérifiée via l'API GitHub du dépôt `gitleaks/gitleaks` le 23/09/2026. **Vérification d'intégrité** : binaire téléchargé uniquement depuis la release officielle v8.30.1, empreinte SHA-256 contrôlée avant exécution (Linux x64 `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`, épinglée dans la CI ; Windows x64 `d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e`). **Usage** : CI = analyse de l'historique Git complet ; postes = installation manuelle avec contrôle de l'empreinte (`gitleaks_8.30.1_checksums.txt`), `pnpm secrets:scan:staged` avant commit | Sécurité (§11) ; licences (§12.3) | **ACCEPTÉE — 23/09/2026** | LOT 01 |
| D-038 | **Conteneurs locaux : Docker Engine + plugin Docker Compose, installés dans une distribution WSL2** (D-039). **Licence** : Apache-2.0 (dépôts `moby/moby`, `docker/cli`, `docker/compose`, vérifiée via l'API GitHub le 23/09/2026). **Écartés** : Docker Desktop (licence propriétaire — accord d'abonnement Docker ; gratuit seulement sous conditions de taille d'entreprise ; écarté pour éviter toute dépendance à cette licence) ; Podman sur ce poste (sa documentation officielle exige Windows 11 ; le poste est sous Windows 10). Même moteur que les runners Ubuntu de la CI. **Installé et validé le 24/09/2026** depuis le dépôt officiel `download.docker.com` : Docker Engine 29.8.1, Docker Compose 5.5.1 (versions et validations : section 4 ter) | Préproduction et environnements reproductibles (§12.2) ; licences (§12.3) | **ACCEPTÉE — 23/09/2026** | LOT 02 ; LOT 03 (tests d'intégration) |
| D-039 | **Distribution WSL2 : Ubuntu 24.04 LTS** (identifiant WSL `Ubuntu-24.04`), version fixée le 23/09/2026 (LOT 02, étape 1). Docker Engine + Docker Compose (D-038) y sont installés depuis le 24/09/2026 (section 4 ter). Constat du 23/09/2026 : Ubuntu 26.04 LTS et 24.04 LTS sont proposées par `wsl --list --online` et prises en charge par Docker Engine selon `docs.docker.com/engine/install/ubuntu` ; **Ubuntu 26.04 LTS est écartée pour cette première installation**. **Licence / conditions** : pas de licence unique ; selon la politique de propriété intellectuelle de Canonical (`ubuntu.com/legal/intellectual-property-policy`), Ubuntu est une œuvre agrégée dont chaque paquet reste sous sa propre licence ; la modification pour un usage interne commercial est permise ; seule la redistribution de versions non modifiées est permise ; l'usage des marques requiert une autorisation écrite. Usage prévu : outil du poste de développement, **non redistribué** par Choof CV. Licences des paquets individuels : **À VÉRIFIER** si un paquet devait être intégré ou redistribué. **Installée le 24/09/2026** : Ubuntu 24.04.5 LTS (WSL2, systemd actif) | Licences (§12.3) | **ACCEPTÉE — 23/09/2026** (version fixée : Ubuntu 24.04 LTS) | LOT 02 |
| D-040 | **Ajout de la « PostgreSQL License » (identifiant SPDX `PostgreSQL`) à la liste générale des licences autorisées de D-035.** Sources officielles : `postgresql.org/about/licence` (« PostgreSQL is released under the PostgreSQL License ») ; liste SPDX (`spdx.org/licenses/PostgreSQL.json` : nom « PostgreSQL License », approuvée par l'OSI). La licence permet l'utilisation, la copie, la modification et la distribution à toute fin et sans frais, à condition de conserver l'avis de copyright et les paragraphes de la licence (texte intégral : source officielle). Consignée dans `license-policy.json` | Aucune licence restrictive sans validation écrite (§12.3) | **ACCEPTÉE — 23/09/2026** | LOT 02 ; tous lots |
| D-041 | **Stockage objet local compatible S3 : SeaweedFS** (Apache-2.0, version stable 4.47 au 23/09/2026). **Alternative documentée : VersityGW** (Apache-2.0, v1.8.0). Usage : **développement local uniquement** ; ne préjuge pas du stockage de production (D-009, toujours à valider). **Tests prévus au LOT 02** : URLs présignées (upload et lecture) et CORS ; en cas d'échec, bascule vers l'alternative. **Écartés** : MinIO (dépôt archivé, annoncé « no longer maintained » ; AGPL-3.0), LocalStack (dépôt archivé ; offre gratuite limitée à l'usage non commercial), RustFS (préversion). **Installé et validé le 25/09/2026** : SeaweedFS 4.47, image épinglée par empreinte, `compose.s3.yaml` (section 4 quinquies) ; tests URLs présignées et CORS réussis, pas de bascule vers l'alternative | Stockage privé et liens temporaires (§11) ; licences (§12.3) | **ACCEPTÉE — 23/09/2026** | LOT 02 ; LOT 14 |
| D-042 | **E-mail local : Mailpit** (MIT, v1.31.2 au 23/09/2026) : serveur SMTP local, interface web de consultation et API HTTP pour les tests. **Alternative documentée : smtp4dev** (BSD-3-Clause, version stable 3.15.0). **Écartés** : MailHog (dernière version en 2020), MailDev (version 3.0.0 publiée le 23/09/2026, en deçà du délai minimal de 24 h ; version précédente de 2024). Aucun envoi réel. **Installé et validé le 25/09/2026** : Mailpit v1.31.2, image épinglée par empreinte, `compose.mailpit.yaml`, sans relais ni persistance (section 4 sexies) ; pas de bascule vers l'alternative | Notifications et messages transactionnels (§9.2, §12.1) ; licences (§12.3) | **ACCEPTÉE — 23/09/2026** | LOT 02 ; LOT 09 ; LOT 25 |
| D-043 | **Politique des images de conteneurs** : registres autorisés définis par O-030 ; **versions épinglées** (tag exact, jamais `latest`) ; **empreinte `@sha256:`** pour les images critiques (au minimum PostgreSQL ; proposée aussi pour S3 et e-mail) ; licence de chaque image (logiciel + couches de base) relevée au LOT 02 et inventoriée — **À VÉRIFIER** image par image. Images effectivement téléchargées et validées : documentées dans les sections 4 ter, 4 quater, 4 quinquies et 4 sexies ; images du projet inventoriées dans [LICENSE-INVENTORY.md](LICENSE-INVENTORY.md) (outils hors npm) | Réversibilité et reproductibilité (§12.2, §12.3) ; licences (§12.3) | **ACCEPTÉE — 23/09/2026** (registres : D-044) | LOT 02 |
| D-044 | **Registres d'images (résout O-030).** (1) **Registre principal : Docker Hub (`docker.io`)**, seul registre publiant les 5 images retenues : `library/postgres` (programme Docker Official Images), `chrislusf/seaweedfs`, `versity/versitygw`, `axllent/mailpit`, `rnwood/smtp4dev` (constaté par métadonnées publiques le 23/09/2026 ; publication par l'éditeur de chaque projet **À VÉRIFIER** dans la documentation officielle du projet au LOT 02). (2) **Provenance autorisée** : images officielles (`library/`) ou dépôt publié par l'éditeur du logiciel ; aucune image de tiers non identifié. (3) **Registre de secours : GHCR (`ghcr.io`)**, uniquement pour les images que l'éditeur y publie (Mailpit, SeaweedFS, VersityGW ; ni PostgreSQL ni smtp4dev n'y sont publiés). (4) Références complètes avec registre explicite, par ex. `docker.io/library/postgres:<version>@sha256:<empreinte>` ; jamais `latest` (D-043). (5) **Sans compte ni connexion** par défaut. **Limites** : Docker Hub, par tranche de 6 h, 100 téléchargements par adresse IPv4 (ou sous-réseau IPv6 /64) en anonyme, 200 avec un compte Personal gratuit, illimité avec un abonnement payant (usage raisonnable) ; un téléchargement = un manifeste. GHCR : images publiques accessibles anonymement, GitHub Packages gratuit pour les paquets publics ; limite de débit non documentée — **À VÉRIFIER**. (6) **Conditions** : selon les conditions d'utilisation de Docker, tout téléchargement depuis Docker Hub, même anonyme, relève du niveau « Free Hub Access » et vaut acceptation de ces conditions → **acceptation à valider par écrit par Choof CV avant le premier téléchargement** (LOT 02). **Suite donnée** : utilisation de Docker Hub autorisée explicitement par écrit par Choof CV le 24/09/2026, avant le premier téléchargement (« J'autorise explicitement l'utilisation de Docker Hub (`docker.io`) comme registre principal pour les images nécessaires au LOT02, conformément à D-044, avec provenance vérifiée et respect de D-043 ») ; les images du LOT 02 ont ensuite été téléchargées anonymement (sections 4 ter à 4 sexies). Cette autorisation ne mentionne pas expressément les conditions d'utilisation de Docker : une revue formelle de ces conditions n'est pas documentée — **À VÉRIFIER**. (7) **GitHub Actions** : les téléchargements anonymes depuis les runners hébergés sont comptés par adresse IP ; exemption éventuelle de ces runners — **À VÉRIFIER**. Solutions de secours en CI, chacune soumise à validation : GHCR pour les images qui y sont publiées ; compte Docker Hub de l'organisation Choof CV (créé par le propriétaire, identifiant en secret CI) ; miroir `public.ecr.aws/docker/library/postgres` (présence constatée par métadonnées, conditions AWS **À VÉRIFIER**, non autorisé à ce jour). (8) **Coût** : aucun (accès anonyme ; aucun abonnement Docker retenu). (9) **Conséquences sur D-043** : seuls `docker.io` et `ghcr.io` sont autorisés ; toute autre source exige une validation écrite ; licence de chaque image vérifiée avant utilisation. Sources : `docs.docker.com/docker-hub/usage/pulls/`, `docs.docker.com/docker-hub/image-library/trusted-content/`, `docker.com/legal/docker-terms-service/`, `docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry`, `docs.github.com/en/billing/concepts/product-billing/github-packages` | Réversibilité et reproductibilité (§12.2, §12.3) ; aucun service payant sans validation (§12.3) | **ACCEPTÉE — 23/09/2026** ; utilisation de Docker Hub pour les images du LOT 02 autorisée par écrit le 24/09/2026, avant le premier téléchargement (voir point 6 ; revue formelle des conditions d'utilisation de Docker : À VÉRIFIER) ; aucune connexion à un compte | LOT 02 ; LOT 03 (CI) |
| D-045 | **Accès à Docker sans sudo pour l'utilisateur `omare` via le groupe `docker`**, selon la procédure officielle de post-installation (`docs.docker.com/engine/install/linux-postinstall/` : `groupadd docker`, `usermod -aG docker`). **Point de sécurité** : selon cette documentation, l'appartenance au groupe `docker` donne des **privilèges équivalents à root** ; c'est un **choix de sécurité connu et accepté** pour le poste de développement. Alternative non retenue : mode rootless de Docker | Accès sécurisé (§11) | **ACCEPTÉE — 24/09/2026** | LOT 02 |
| D-046 | **Ajout de la licence `0BSD` à la liste générale des licences autorisées de D-035.** Licence permissive ; cas d'origine : `tslib` (0BSD), dépendance d'exécution de NestJS (D-004) et de `rxjs`. Consignée dans `license-policy.json` (`allowed`) | Aucune licence restrictive sans validation écrite (§12.3) | **ACCEPTÉE — 25/09/2026** | LOT 03 ; tous lots |
| D-047 | **Licence `Python-2.0` autorisée uniquement pour le paquet `argparse`**, chaîne `argparse` → `js-yaml` → `@nestjs/swagger` (OpenAPI, D-005) ; **aucune généralisation** à d'autres paquets ou usages. Consignée dans `license-policy.json` (`allowedForPackages`, exception nominative contrôlée par `scripts/license-policy.mjs`) | Aucune licence restrictive sans validation écrite (§12.3) | **ACCEPTÉE — 25/09/2026** | LOT 03 |
| D-048 | **Licence `MPL-2.0` autorisée uniquement pour les dépendances d'outillage de développement** (cas d'origine : `lightningcss`, dépendance de Vite requise par Vitest, D-028), sur le principe de D-036 ; refusée dans les dépendances de production des applications. Consignée dans `license-policy.json` (`allowedForDevTooling`) | Aucune licence restrictive sans validation écrite (§12.3) | **ACCEPTÉE — 25/09/2026** | LOT 03 |
| D-049 | **Licence `Unlicense` autorisée uniquement pour les dépendances d'outillage de développement** (cas d'origine : `tweetnacl`, chaîne `ssh2` de Testcontainers, D-028) ; refusée dans les dépendances de production des applications. Consignée dans `license-policy.json` (`allowedForDevTooling`) | Aucune licence restrictive sans validation écrite (§12.3) | **ACCEPTÉE — 25/09/2026** | LOT 03 |
| D-050 | **Racines d'outillage pour le contrôle de licences** (`license-policy.json` → `toolingRoots`) : `@babel/core`, `@expo/cli`, `@expo/config`, `@expo/config-plugins`, `@expo/fingerprint`, `@expo/metro-config`, `babel-preset-expo`. **Chaque racine reste elle-même contrôlée comme dépendance d'exécution** (liste générale) ; **seul son sous-arbre est classé outillage**, et **un paquet de ce sous-arbre atteint aussi par un chemin d'exécution reste une dépendance d'exécution**. Cas technique Metro documenté : le bundle embarque `@expo/cli/build/metro-require/require.js` (système de modules de Metro, sans import, MIT), constaté par `expo export` Android et iOS ; aucune autre dépendance de `@expo/cli` n'est embarquée. Fermeture calculée sur `pnpm-lock.yaml` (format 9.0 seul, sinon échec) et garde-fou : sans racines, elle doit correspondre à `pnpm licenses list --prod`. Liste fermée : tout ajout exige une validation | Aucune licence restrictive sans validation écrite (§12.3) | **ACCEPTÉE — 25/09/2026, précisée le même jour (racines contrôlées), branche `poc/feed-perf`** ; **reportée sur la branche `feat/mobile-expo-go` le 27/09/2026** (application `apps/mobile`, validation écrite de Choof CV) ; à reprendre pour `main` au LOT 10 | LOT 05 |
| D-051 | **Licence `CC-BY-4.0` autorisée uniquement pour l'outillage** (cas d'origine : `caniuse-lite`, données de compatibilité navigateurs lues par `browserslist` pour Babel à la compilation, sous les racines D-050) ; jamais dans les dépendances d'exécution des applications. Consignée dans `license-policy.json` (`allowedForDevTooling`) | Aucune licence restrictive sans validation écrite (§12.3) | **ACCEPTÉE — 25/09/2026, branche `poc/feed-perf`** ; **reportée sur la branche `feat/mobile-expo-go` le 27/09/2026** (application `apps/mobile`, validation écrite de Choof CV) ; à reprendre pour `main` au LOT 10 | LOT 05 |
| D-052 | **Navigation mobile : React Navigation 7** (`@react-navigation/native` 7.4.1, `native-stack` 7.19.2, `bottom-tabs` 7.19.2 ; `react-native-screens` 4.26.2 et `react-native-safe-area-context` 5.7.0, versions du SDK Expo 57) ; configuration explicite en code (pile racine : accueil, authentification, espaces candidat et recruteur à onglets, paramètres). Expo Router écarté (dépendances et surface de licences plus larges). Préférence de langue persistée par `@react-native-async-storage/async-storage` 2.2.0 (le changement de sens d'écriture recharge l'app). Toutes licences MIT | Application mobile Android + iOS (§12.1) | **ACCEPTÉE — 27/09/2026** (validation écrite de Choof CV, branche `feat/mobile-expo-go` ; suppose D-002, encore ouverte) | Socle mobile |

---

## 2. Décisions ouvertes (O-xxx)

| ID | Question | Proposition éventuelle | Informations nécessaires | Qui décide | Statut | Bloque |
|---|---|---|---|---|---|---|
| O-001 | Hébergeur et région de **production** (et staging complet) | Conteneurs + IaC, région UE proche ou Maroc | Avis juridique 09-08 / CNDP sur les transferts ; offres managées ; latence ; `TARIF À RELEVER` | Choof CV + juriste | OUVERTE | LOT 12 (souhaitable), LOT 38 (bloquant) |
| O-002 | ORM / outil de migrations | **node-pg-migrate 9.0.0** (migrations SQL), pilote `pg` conservé ; ni Prisma, ni ORM complet pour le moment ; section 4 nonies | Comparatif (migrations SQL lisibles, typage, licence) — cadrage LOT 08 du 27/09/2026 | Technique | **RÉSOLUE — 27/09/2026** (migrations) ; couche de requêtes typées : à décider quand un lot en aura besoin | — |
| O-003 | Fournisseur vidéo | — | POC LOT 06 : upload reprenable, lecture signée, diffusion depuis le Maroc, webhooks, suppression, export des originaux, région, `TARIF À RELEVER` | Choof CV (payant) | OUVERTE | LOT 15 |
| O-004 | Fournisseur live et région SFU | LiveKit (D-013) | POC LOT 07 sur réseaux marocains, `TARIF À RELEVER`, licence | Choof CV (payant) | PROPOSITION — DÉCISION OUVERTE | LOT 29 |
| O-005 | Fournisseur SMS | — | Délivrabilité Maroc, identifiant expéditeur, anti-fraude, `TARIF À RELEVER` | Choof CV | OUVERTE | Envois réels (LOT 25) ; pilote journal avant |
| O-006 | Fournisseur e-mail | — | Région, délivrabilité, `TARIF À RELEVER` | Choof CV | OUVERTE | Envois réels (LOT 25) |
| O-007 | *(v0.1 : espace recruteur web)* | — | — | — | RETIRÉE (v0.2) → **A5** | — |
| O-008 | **Mode de connexion** (source autoritaire) : mot de passe + code (vérification, récupération, actions sensibles) **ou** code à chaque connexion | Mot de passe + code (cohérent avec §11 qui mentionne des mots de passe hachés ; coût SMS moindre) | Préférence UX, coût SMS | Choof CV | **RETENUE POUR LE MVP TESTABLE — 27/09/2026** (instruction écrite du Lot 2 : implémentation minimale, sans fournisseur) : mot de passe + code de vérification à l'inscription ; récupération et actions sensibles hors périmètre ; section 4 decies | LOT 09 |
| O-009 | Versions Android/iOS minimales, matrice d'appareils | ≥ 1 Android entrée de gamme, 1 milieu de gamme, 1 iPhone ancien supporté, 1 récent | Données de parc au Maroc, SDK retenu | Technique + Choof CV | PROPOSITION — DÉCISION OUVERTE | LOT 10 |
| O-010 | **Vidéos paysage** (source autoritaire) | Refus avec message clair au MVP | Arbitrage produit | Choof CV | PROPOSITION — DÉCISION OUVERTE | LOT 16 |
| O-011 | **Organisation de la modération** (effectifs, délais cibles) — le moment (avant/après) relève de **A7** | — | Organisation Choof CV | Choof CV | OUVERTE | LOT 17 |
| O-012 | *(v0.1 : arbitrages A1–A11)* | — | — | — | RETIRÉE (v0.2) → [MVP-SCOPE §4](MVP-SCOPE.md) | — |
| O-013 | Objectifs RPO/RTO, fréquence des tests de restauration | Restauration trimestrielle après lancement | Tolérance de perte/indisponibilité | Choof CV | PROPOSITION — DÉCISION OUVERTE | LOT 38 |
| O-014 | Politique de conservation par catégorie (dont délai de grâce de suppression, export des notes internes) | — | Avis juridique | Choof CV + juriste | OUVERTE | LOT 35 |
| O-015 | Arabe standard et/ou darija ; chiffres en arabe | — | Choix de contenu | Choof CV | OUVERTE | LOT 10 |
| O-016 | Entité titulaire des comptes, D-U-N-S, e-mail d'organisation | **Démarrage local du LOT 01 autorisé (23/09/2026)**. **Dépôt de code : le dépôt `choof-cv` est détenu par l'organisation GitHub Choof CV** (`https://github.com/Choof-CV/choof-cv`), après création sur le compte du propriétaire puis transfert vers l'organisation (23/09/2026) | Situation juridique (autres comptes) | Choof CV | **RÉSOLUE pour le dépôt GitHub (23/09/2026)** ; reste à traiter pour les autres comptes (stores, cloud, D-U-N-S) | LOT 04, 05–07 (autres comptes) |
| O-017 | *(v0.1 : âge minimal)* | — | — | — | RETIRÉE (v0.2) → **A10** | — |
| O-018 | Gestionnaire de secrets / mots de passe d'équipe | — | Préférence, `TARIF À RELEVER`, licence | Choof CV | OUVERTE | LOT 12 |
| O-019 | Outil d'analytics tiers ou aucun | Aucun au MVP | Besoin, conformité | Choof CV | PROPOSITION — DÉCISION OUVERTE | LOT 34 |
| O-020 | Antivirus sur pièces jointes et CV PDF | — | Risque accepté, coût, licence | Technique + Choof CV | OUVERTE | LOT 14 |
| O-021 | Stockage des traductions des référentiels | **Colonnes `label_fr` et `label_ar`**, NOT NULL et non vides ; ni JSONB de traductions, ni table générique ; anglais : migration dédiée ultérieure si nécessaire ; section 4 nonies | Comparatif — cadrage LOT 08 du 27/09/2026 | Technique | **RÉSOLUE — 27/09/2026** | — |
| O-022 | Bibliothèque de capture ; compression côté client | — | POC | Technique | OUVERTE | LOT 16 |
| O-023 | Identifiant légal entreprise (ICE) pour la vérification | — | Processus de vérification | Choof CV | OUVERTE | LOT 18 |
| O-024 | Pentest externe avant lancement | Recommandé | Budget | Choof CV | PROPOSITION — DÉCISION OUVERTE | LOT 36 |
| O-025 | **Conservation des vidéos originales** : A chez Choof CV / B chez le fournisseur avec export / C hybride | **Aucune option retenue** | POC LOT 06 (capacités d'export), tarifs relevés, O-001, O-014 — comparatif : cadrage C.4.1 | Choof CV | OUVERTE | LOT 15 |
| O-026 | **Fourniture de l'authentification** : A interne / B fournisseur spécialisé (SaaS ou open source auto-hébergé) | **Aucune option retenue** | Tarifs, capacités téléphone et export des hachages, avis juridique (localisation), budget sécurité — comparatif : cadrage C.7 | Choof CV | **Option A (interne) RETENUE POUR LE MVP TESTABLE — 27/09/2026** (instruction écrite du Lot 2 : aucun fournisseur SaaS supplémentaire) ; réversible derrière l'interface `AuthService` ; choix définitif (tarifs, avis juridique) toujours à confirmer par Choof CV ; section 4 decies | LOT 09 |
| O-027 | **Magasin clé-valeur** : Redis / Valkey / service managé compatible | **Moteur local retenu : Valkey 9.1.x** (BSD-3-Clause, autorisée par D-035), via le **protocole Redis standard** uniquement ; image `docker.io/valkey/valkey`, secours `ghcr.io/valkey-io/valkey` ; décision, conditions et risques acceptés : section 4 septies | Licences vérifiées le 25/09/2026 (cadrage C.3.1) : Redis 8.x RSALv2/SSPLv1/AGPLv3 et Redis 7.4.x RSALv2/SSPLv1 (hors D-035), Redis ≤ 7.2.x BSD-3-Clause (branche ancienne), Valkey BSD-3-Clause. Restent à traiter : version exacte et empreinte (LOT 09) ; validation BullMQ avec Valkey 9.x (LOT 09) ; **production non couverte** (moteur ou service managé : **LICENCE À VÉRIFIER**, `TARIF À RELEVER`, décision séparée ultérieure) | Choof CV (licence) | **ACCEPTÉE — 25/09/2026** (moteur **local** uniquement ; validation écrite de Choof CV) | LOT 09 (installation locale ; premier besoin : rate limiting) |
| O-028 | **Durée minimale vidéo** (source autoritaire) — paramètre admin, valeur de départ | Valeur de départ à fixer avec Choof CV (CDC : recommandation 30–90 s, pas de minimum imposé) | Arbitrage produit | Choof CV | PROPOSITION — DÉCISION OUVERTE | LOT 16 |
| O-029 | **Hébergeur provisoire du staging minimal** (données fictives uniquement) | Hébergement conteneurisé simple, compte au nom de Choof CV | `TARIF À RELEVER`, compte (O-016) | Choof CV | OUVERTE | LOT 04 |
| O-030 | **Registres d'images de conteneurs autorisés** (D-043) | **D-044** : Docker Hub (`docker.io`) registre principal ; GHCR (`ghcr.io`) en secours pour les seules images qui y sont publiées ; aucun autre registre sans validation écrite | Utilisation de Docker Hub autorisée par écrit le 24/09/2026, avant le premier téléchargement (D-044, point 6). Restent **À VÉRIFIER** (voir D-044) : revue formelle des conditions d'utilisation de Docker ; publication par l'éditeur de chaque image ; limite de débit de GHCR ; exemption éventuelle des runners GitHub | Choof CV | **RÉSOLUE par D-044 (23/09/2026)** | — |
| O-031 | **Statut de support du poste Windows 10** (22H2, build 19045) : mises à jour de sécurité étendues **À VÉRIFIER** | Vérifier avant de dépendre d'un outil lié au support de Windows. Docker ne prend en charge Docker Desktop que sur les versions de Windows encore dans le calendrier de support Microsoft ; Docker Desktop reste écarté de toute façon (D-038) | Statut ESU du poste ; plan d'évolution (Windows 11 ou autre poste) | Choof CV | OUVERTE | Aucun lot bloqué (D-038 n'utilise pas Docker Desktop) ; sécurité du poste |
| O-032 | **Nouvelle candidature après un retrait** (même candidat, même offre) | Le cadrage (F.6 n° 28) propose « unicité (candidat, offre) hors retrait » | Arbitrage produit (CDC §6.4 muet) | Choof CV | OUVERTE — **règle conservatrice appliquée au Lot 3.F** : refusée (contrainte `applications_candidate_job_key`) ; [database/jobs-applications.md](database/jobs-applications.md) | Aucun lot bloqué |
| O-033 | **Statuts permettant au candidat de retirer sa candidature** | Tant qu'aucune décision finale n'est prise | Arbitrage produit | Choof CV | OUVERTE — **règle conservatrice appliquée au Lot 3.F** : retrait depuis `SENT`, `VIEWED`, `SHORTLISTED`, `INTERVIEW` ; refusé après `HIRED` ou `REJECTED` ; définitif | Aucun lot bloqué |
| O-034 | **CV vidéo utilisable pour postuler** : publié uniquement, ou aussi un brouillon traité (lien A7) | — | Arbitrage produit ; A7 | Choof CV | OUVERTE — **règle conservatrice appliquée au Lot 3.F** : publié uniquement | Candidature sur appareil tant que les référentiels réels ne permettent pas de publier (voir database/referentials.md) |
| O-035 | **Conservation des fichiers envoyés avec une candidature** après suppression, par le candidat, de son CV vidéo ou de son CV PDF (lien O-014) | — | Avis juridique (09-08), politique de conservation | Choof CV + juriste | OUVERTE — **mise en œuvre au Lot 3.F** : fichiers figés conservés tant que la candidature existe, purgés ensuite | LOT 35 |
| O-036 | **Modèle de l'offre** à confirmer au lot recruteur : statut `ARCHIVED` (exigé par le Lot 3.F, absent du CDC), champs obligatoires, expérience en années, télétravail oui/non, sens de « mobilité », niveau de responsabilité (§7.3) | Modèle du Lot 3.F ([database/jobs-applications.md](database/jobs-applications.md) sections 1 et 2) | Maquettes et parcours recruteur (§7.4) | Choof CV | OUVERTE | Lot recruteur (offres) |
| O-037 | **Candidature avec un profil masqué** (`HIDDEN`) : autorisée ? visible par l'entreprise ? (lien A12) | — | Arbitrage produit | Choof CV | OUVERTE — **Lot 3.F** : candidature autorisée ; visibilité côté entreprise : lot recruteur | Lot recruteur (candidatures reçues) |
| O-038 | **Plafond d'offres ouvertes d'une entreprise non vérifiée** (§7.1 « publication illimitée » après vérification) | — | Valeur (nombre d'offres), politique pour les statuts refusée et restreinte | Choof CV | OUVERTE — **Lot 4** : mécanisme en place (`recruiter_settings.unverified_max_open_offers`), **aucun plafond appliqué** tant que la valeur n'est pas décidée | Aucun lot bloqué (plafond activable sans redéploiement) |
| O-039 | **Transitions de statut de candidature permises à l'entreprise** | Vers l'avant ; « consultée » à la première ouverture | Arbitrage produit | Choof CV | OUVERTE — **règle conservatrice appliquée au Lot 4** : retenue, refusée, retirée définitives ; aucun retour en arrière ; [database/recruiter-company.md](database/recruiter-company.md) | Aucun lot bloqué |
| O-040 | **Tranches de taille d'entreprise** (§7.1 « taille ») | 1–9, 10–49, 50–249, 250+ | Référentiel attendu par Choof CV | Choof CV | OUVERTE — **tranches provisoires au Lot 4** (changement : nouvelle migration) | Aucun lot bloqué |
| O-041 | **Candidature retirée : informations encore visibles de l'entreprise** | — | Avis juridique (09-08), lien O-014 | Choof CV + juriste | OUVERTE — **règle conservatrice appliquée au Lot 4** : statut et historique seulement ; ni profil, ni fichiers, ni export | LOT 35 |
| O-042 | **Profil « visible uniquement après candidature » dans le fil recruteur** | Cadrage : visible des entreprises auprès desquelles le candidat a postulé | Arbitrage produit | Choof CV | OUVERTE — **Lot 3.H** : visible de l'entreprise ayant reçu une candidature non retirée | Aucun lot bloqué |
| O-043 | **Secteur et télétravail recherchés par le candidat** (filtres §7.3) : champs absents du profil (§6.2) | Ajout au profil candidat | Arbitrage produit ; saisie côté candidat | Choof CV | OUVERTE — **Lot 3.H** : filtres non proposés | Filtres secteur et télétravail du fil |
| O-044 | **Expérience du candidat** : calcul des années et « niveau de responsabilité » (§7.3) | Somme des durées déclarées | Arbitrage produit | Choof CV | OUVERTE — **Lot 3.H** : somme des expériences (arrondie à l'année) ; niveau de responsabilité non modélisé | Aucun lot bloqué |
| O-045 | **Favoris de profils** : propres au recruteur ou partagés dans l'entreprise | Propres au recruteur au MVP (A4 : partage post-MVP) | Arbitrage produit | Choof CV | OUVERTE — **Lot 3.H** : propres au recruteur | Collaborateurs multiples |
| O-046 | **Limite anti-spam des invitations** (§9.1 « protection contre le spam », §10 « limites ») : valeur, fenêtre, portée | Par recruteur, 24 heures glissantes, tous types et statuts | Arbitrage produit | Choof CV | OUVERTE — **Lot 3.I** : mécanisme en place (`recruiter_settings.daily_invitation_limit`, 429 au-delà), **valeur PROVISOIRE 20**, non exigée par le CDC ; NULL = aucune limite | Aucun lot bloqué |

---

## 3. Index des sujets → identifiant autoritaire

| Sujet | Identifiant autoritaire | Document |
|---|---|---|
| Modération avant / après publication | **A7** | MVP-SCOPE |
| Organisation de la modération | O-011 | Ce document |
| Un compte = un rôle | **A11** | MVP-SCOPE |
| Mode de connexion (mot de passe / code) | **O-008** | Ce document |
| Fourniture de l'authentification (interne / fournisseur) | **O-026** | Ce document |
| MFA admin | D-017 | Ce document |
| Vidéos paysage | **O-010** | Ce document |
| Durée minimale vidéo | **O-028** | Ce document |
| Durée maximale vidéo | CDC §19 (« à confirmer »), paramètre admin | MVP-SCOPE §4.1 |
| Originaux vidéo | **O-025** | Ce document |
| Magasin clé-valeur / licence Redis | **O-027** | Ce document |
| Entretien vidéo privé | **A2** | MVP-SCOPE |
| Annonces / publicité | **A1** | MVP-SCOPE |
| Espace recruteur web | **A5** | MVP-SCOPE |
| Âge minimal | **A10** | MVP-SCOPE |
| Visibilité des coordonnées | **A12** | MVP-SCOPE |
| Hébergement production | O-001 | Ce document |
| Hébergement staging minimal | O-029 | Ce document |
| Politique de licences | D-035 (liste générale) · D-036 (BlueOak, outillage) · D-040 (PostgreSQL License) | Ce document |
| Détection de secrets | D-037 | Ce document |
| Base de données (PostgreSQL) | D-006 | Ce document |
| Conteneurs locaux | D-038 | Ce document |
| Distribution WSL2 | D-039 | Ce document |
| Stockage objet local (S3) | D-041 (production : D-009) | Ce document |
| E-mail local | D-042 (fournisseur réel : O-006) | Ce document |
| Images de conteneurs | D-043 · registres : D-044 (O-030 résolue) | Ce document |
| Poste de développement Windows 10 | O-031 | Ce document |
| Accès à Docker sans sudo (groupe `docker`) | D-045 | Ce document |
| Limite anti-spam des invitations | O-046 | Ce document |

---

## 4. Validations nécessaires avant le LOT 01

| # | Élément | Identifiant |
|---|---|---|
| V1 | Monorepo pnpm + Turborepo (ou alternative) | D-001 — ✅ acceptée le 23/09/2026 |
| V2 | Plateforme de dépôt et de CI (GitHub ou GitLab) au nom de Choof CV | D-024 — ✅ GitHub + Actions, acceptée le 23/09/2026 |
| V3 | Entité titulaire et e-mail d'organisation pour créer le dépôt | O-016 — ✅ dépôt détenu par l'organisation GitHub Choof CV (23/09/2026) |
| V4 | Principe d'inventaire des licences et liste d'autorisations initiale | D-035 — ✅ acceptée le 23/09/2026 |
| V5 | Principe « aucune fonctionnalité post-MVP préparée » | D-033 — ✅ acceptée le 23/09/2026 |
| V6 | Validation globale du cadrage v0.2 (ou demandes de correction) | ✅ validé le 23/09/2026 |

Les autres décisions sont nécessaires **au lot indiqué** et ne bloquent pas le LOT 01.

## 4 bis. Décisions de pré-cadrage du LOT 02 (23/09/2026)

| Sujet | Décision | Reste ouvert |
|---|---|---|
| Conteneurs locaux | D-038 — Docker Engine + Compose dans WSL2 | — |
| Distribution WSL2 | D-039 — Ubuntu 24.04 LTS (26.04 LTS écartée pour cette première installation) | — |
| PostgreSQL | D-006 acceptée ; D-040 — PostgreSQL License autorisée ; PostgreSQL 18.6 installé et validé (section 4 quater) | — |
| Stockage S3 local | D-041 — SeaweedFS (alternative VersityGW) ; SeaweedFS 4.47 installé et validé, URLs présignées et CORS réussis (section 4 quinquies) | D-009 (production) |
| E-mail local | D-042 — Mailpit (alternative smtp4dev) ; Mailpit v1.31.2 installé et validé, sans envoi externe (section 4 sexies) | O-006 (fournisseur réel) |
| Images | D-043 — versions épinglées, empreintes pour les images critiques | Registres : D-044 acceptée (Docker Hub principal, GHCR en secours) ; utilisation de Docker Hub autorisée par écrit le 24/09/2026 ; revue formelle des conditions d'utilisation de Docker : À VÉRIFIER |
| Magasin clé-valeur local | O-027 acceptée — Valkey 9.1.x (section 4 septies) ; installation au LOT 09 | Production : décision séparée ultérieure |
| Poste Windows 10 | — | O-031 (statut de support) |

Mise en œuvre : Ubuntu 24.04.5 LTS et Docker Engine + Docker Compose installés le 24/09/2026 (section 4 ter) ; PostgreSQL 18.6 installé le 24/09/2026 (section 4 quater) ; stockage S3 local SeaweedFS 4.47 installé le 25/09/2026 (section 4 quinquies) ; e-mail local Mailpit v1.31.2 installé le 25/09/2026 (section 4 sexies).

---

## 4 ter. Installation Docker vérifiée — LOT 02 (24/09/2026)

Résultats constatés lors de l'installation ; aucune autre installation (ni PostgreSQL, ni SeaweedFS / VersityGW, ni Mailpit / smtp4dev).

| Élément | Constat |
|---|---|
| Distribution | Ubuntu 24.04.5 LTS (noble) dans WSL2 (WSL 2.7.14, noyau 6.18.33.2-microsoft-standard-WSL2), systemd actif (D-039) |
| Source des paquets | Dépôt officiel `https://download.docker.com/linux/ubuntu` (`noble/stable`), clé `/etc/apt/keyrings/docker.asc`, procédure de `docs.docker.com/engine/install/ubuntu/` ; aucun paquet `docker.io`, aucun dépôt tiers |
| Docker Engine | 29.8.1 (paquets `docker-ce` et `docker-ce-cli` 5:29.8.1-1~ubuntu.24.04~noble) |
| Docker Compose | 5.5.1 (plugin officiel `docker-compose-plugin`) |
| Buildx | 0.37.1 (`docker-buildx-plugin`) |
| containerd | 2.3.5 (`containerd.io`) |
| runc | 1.5.1 |
| Autre paquet Docker installé par la commande officielle | `docker-ce-rootless-extras` 5:29.8.1 (paquet recommandé) |
| Démarrage | Service `docker` activé et démarré par systemd (`enabled`, `active`) |
| Accès | Sans sudo pour `omare` (membre du groupe `docker`) — voir D-045 |
| Exclusions vérifiées | Docker Desktop et Podman absents (D-038) |
| Registre | Docker Hub (`docker.io`), accès anonyme, sans connexion (D-044) |
| Image de test | `docker.io/library/hello-world@sha256:5e22040d441e5fb3aed38368acbe8486b575d7018df38dbdfbc7311fbb2ef3a9` — image officielle (`library`), dépôt source `docker-library/hello-world` sous licence MIT ; empreinte résolue avant téléchargement pour le tag `linux` ; **jamais `latest`** (D-043) ; seule image téléchargée |
| Validation | `docker --version`, `docker compose version`, `docker info`, `systemctl is-system-running` (`running`), `systemctl is-enabled docker` (`enabled`) et test de l'image épinglée : réussis **avant et après `wsl --shutdown`** |

**Points à vérifier (constats, sans modification des décisions) :**
- Clé `docker.asc` : deux empreintes présentes — `9DC858229FC7DD38854AE2D88D81803C0EBFCD88` (empreinte publiée historiquement par Docker) et `D3306A018370199E527AE7997EA0A9C3F273FCD8` ; la documentation actuelle ne publie plus d'empreinte : rattachement de la seconde clé à une source officielle **À VÉRIFIER**.
- Limite de téléchargement Docker Hub : l'en-tête de réponse du registre indiquait `ratelimit-limit: 100;w=3600` (fenêtre d'une heure), alors que la documentation reprise dans D-044 mentionne une fenêtre de 6 heures — **À VÉRIFIER** ; D-044 n'est pas modifiée.

---

## 4 quater. PostgreSQL local vérifié — LOT 02 (24/09/2026)

Mise en œuvre de D-006 avec Docker Engine (D-038), selon D-040, D-043 et D-044. Aucune migration applicative, aucun autre service installé.

| Élément | Constat |
|---|---|
| Version | **PostgreSQL 18.6** (`PG_VERSION=18.6-1.pgdg13+2`, Debian 13 « trixie ») ; version mineure courante de la branche 18, supportée jusqu'au 14/11/2030 selon `postgresql.org/support/versioning` (constaté le 24/09/2026) ; PostgreSQL 19 écarté (bêta) |
| Registre et image | Docker Hub (`docker.io`, D-044), image officielle `library/postgres` (Docker Official Images) ; Dockerfiles `docker-library/postgres` sous licence MIT |
| Tag exact | `18.6-trixie` (jamais `latest`, D-043) |
| Empreinte de l'index du tag | `sha256:5a5a84b19854a9ffaa54082c166ff4ec27473a361e496e5ea167f298f2da9722` (vérifiée par requête HEAD sur le registre) |
| Empreinte `linux/amd64` utilisée | `sha256:0377e72c5289ed2f98cf61b1a9c2db9eb9d300317fe14244492fbc94343b3d04` (présente dans l'index du tag, vérifiée avant téléchargement) |
| Référence complète | `docker.io/library/postgres:18.6-trixie@sha256:0377e72c5289ed2f98cf61b1a9c2db9eb9d300317fe14244492fbc94343b3d04` |
| Licence | Logiciel PostgreSQL : PostgreSQL License (D-040). L'image contient aussi d'autres logiciels (distribution Debian, etc.) sous leurs propres licences — **À VÉRIFIER** (D-043) |
| Conteneur | `choofcv-postgres` (service `postgres` du projet Compose `choofcv`), politique de redémarrage `unless-stopped`, non privilégié, aucune capacité ajoutée |
| Volume | `choofcv-postgres-data` monté sur `/var/lib/postgresql` (`PGDATA=/var/lib/postgresql/18/docker`, changement de chemin propre à PostgreSQL 18 documenté par l'image officielle) |
| Port | `127.0.0.1:5432` uniquement ; relayé vers `127.0.0.1:5432` sous Windows par WSL ; non joignable depuis l'adresse réseau du poste |
| Base et rôles | Base `choofcv_dev`, propriété du rôle `choofcv_dev` (LOGIN, sans superutilisateur, sans CREATEDB, CREATEROLE, REPLICATION ni BYPASSRLS) ; superutilisateur d'administration `postgres` distinct ; mots de passe chiffrés en `scram-sha-256` |
| Secrets | Mots de passe aléatoires générés **hors dépôt** dans Ubuntu (`~/.choofcv/postgres/secrets`, répertoire parent en mode 700), transmis par fichier (`POSTGRES_PASSWORD_FILE`, montage en lecture seule) ; jamais affichés ; absents de `docker inspect` et du dépôt |
| Initialisation | Script versionné **sans secret** `infra/docker/postgres/initdb/10-choofcv-dev.sh` (création du rôle et de la base ; mot de passe lu dans le secret `/run/secrets/choofcv_dev_password`), monté en lecture seule et exécuté une seule fois, à l'initialisation d'un volume vide ; validé le 25/09/2026 sur un volume temporaire, supprimé ensuite |

**Tests réalisés (tous réussis) :** conteneur actif ; connexion de `choofcv_dev` en `scram-sha-256`, depuis le conteneur et de bout en bout via `127.0.0.1:5432` ; mot de passe erroné refusé ; version réelle `PostgreSQL 18.6` ; base et rôle présents ; création de base refusée à `choofcv_dev` ; table de test créée, alimentée, lue puis supprimée ; journaux sans `PANIC` ni `WARNING` (seuls `ERROR` et `FATAL` : tests négatifs volontaires) ; volume de 48,4 Mo ; persistance vérifiée après `docker restart`, après suppression et recréation du conteneur sur le même volume, puis après `wsl --shutdown` et relance d'Ubuntu (systemd `running`, Docker actif, conteneur relancé automatiquement, données présentes). Tables de test supprimées ; volume conservé.

**Configuration Compose versionnée (25/09/2026)** : `compose.yaml` (racine du dépôt) reproduit la configuration ci-dessus — même image épinglée par empreinte, conteneur `choofcv-postgres`, volume `choofcv-postgres-data`, port `127.0.0.1:5432`, `restart: unless-stopped`, `PGDATA=/var/lib/postgresql/18/docker`, mots de passe transmis comme secrets Compose (montés en lecture seule). Les secrets ne sont **jamais versionnés** : `compose.yaml` lit le répertoire indiqué par `CHOOFCV_POSTGRES_SECRETS_DIR` (hors dépôt), documenté dans `.env.example` (le fichier `.env` réel est ignoré par Git) ; sans cette variable, Compose s'arrête avec un message explicite.

Commandes (depuis Ubuntu / WSL, à la racine du dépôt) : `docker compose up -d` (démarrer), `docker compose ps` (état), `docker compose stop` (arrêter en conservant le conteneur), `docker compose down` (supprimer le conteneur en **conservant** le volume). Ne pas utiliser `docker compose down -v`, qui supprime le volume et les données.

Validation Compose (25/09/2026) : `docker compose config` conforme (image résolue épinglée, aucun `latest`) ; mêmes tests que ci-dessus réussis avec le conteneur géré par Compose ; persistance vérifiée après `docker compose down` puis `up -d`, puis `down` et `up -d --force-recreate` ; après `wsl --shutdown`, conteneur relancé automatiquement et connexion fonctionnelle ; `127.0.0.1:5432` joignable depuis Windows, adresse réseau du poste non joignable.

**Compromis du poste de développement (constats) :**
- WSL arrête la distribution une dizaine de secondes après la fermeture de la dernière session `wsl.exe` (arrêt propre de Docker et de PostgreSQL) ; PostgreSQL n'est donc disponible que lorsqu'une session WSL est ouverte, puis repart automatiquement (`unless-stopped`).
- La configuration `pg_hba.conf` de l'image fait confiance (`trust`) aux connexions en boucle locale **à l'intérieur du conteneur** ; toute connexion venant de l'extérieur du conteneur exige un mot de passe (`scram-sha-256`). L'accès au conteneur suppose l'accès à Docker (D-045).
- Les fichiers de mots de passe sont en mode 644 dans des répertoires en 755, pour être lisibles par l'utilisateur `postgres` du conteneur ; le répertoire parent `~/.choofcv` reste en mode 700.
- Le volume `choofcv-postgres-data`, créé avant la configuration Compose, déclenche un avertissement de Compose (« not created by Docker Compose ») ; il est bien utilisé. Il n'est pas déclaré `external`, afin que Compose le crée sur un poste neuf.

---

## 4 quinquies. Stockage S3 local SeaweedFS vérifié — LOT 02 (25/09/2026)

Mise en œuvre de D-041 (développement local uniquement ; D-009 non préjugée) avec Docker Engine (D-038), selon D-043 et D-044. Aucun autre service installé ; PostgreSQL (section 4 quater) non modifié.

| Élément | Constat |
|---|---|
| Version | **SeaweedFS 4.47** (`weed version` : `4.47 c50733600 linux amd64`) ; version stable retenue par D-041 |
| Registre et image | Docker Hub (`docker.io`, D-044), dépôt `chrislusf/seaweedfs` ; la même empreinte d'index est publiée sur GHCR (`ghcr.io/chrislusf/seaweedfs`), registre de secours de D-044 |
| Provenance | Image publiée par le projet : le workflow officiel `.github/workflows/container_release_unified.yml` du dépôt `github.com/seaweedfs/seaweedfs` construit l'image sur GHCR puis la copie (`crane copy`) vers Docker Hub `chrislusf/seaweedfs` ; étiquettes OCI `source=https://github.com/seaweedfs/seaweedfs`, `version=4.47`, `revision=c5073360007d28385a33426a42ac3e4ec504c5a3` (commit de l'étiquette Git `4.47`) |
| Tag exact | `4.47` (jamais `latest`, D-043) |
| Empreinte de l'index du tag | `sha256:ce9e796f1fe6f06968f4c04bdaf8f678dad9c8acdfef3d244133d71bfa6bf882` (identique sur Docker Hub et GHCR, vérifiée avant téléchargement) |
| Empreinte `linux/amd64` utilisée | `sha256:f83509b0721dfd8e2e07faf76c0a899f67a8a889c89abe2fa0a5227ba1320362` (présente dans l'index, vérifiée avant téléchargement ; image de 729 Mo) |
| Référence complète | `docker.io/chrislusf/seaweedfs:4.47@sha256:f83509b0721dfd8e2e07faf76c0a899f67a8a889c89abe2fa0a5227ba1320362` |
| Licence | Logiciel SeaweedFS : Apache-2.0 (fichier `LICENSE` du dépôt, étiquette OCI `licenses=Apache-2.0`). L'image contient aussi d'autres logiciels (Alpine Linux 3.24.1, etc.) sous leurs propres licences — **À VÉRIFIER** (D-043) |
| Configuration versionnée | `compose.s3.yaml` (racine du dépôt, projet Compose `choofcv-s3`, distinct de `compose.yaml`) ; générateur de configuration sans secret `infra/docker/seaweedfs/generate-local-s3-config.sh` ; variable documentée dans `.env.example` |
| Conteneur | `choofcv-s3`, mode `weed mini` (maître, volume, filer et passerelle S3 dans un seul processus), `restart: unless-stopped`, non privilégié, aucune capacité ajoutée, processus exécuté par l'utilisateur `seaweed` (UID 1000 ; l'entrée de l'image abandonne les droits root) ; contrôle de santé Docker sur `/healthz` ; arrêt propre en 2 à 4 s (code de sortie 0, sous le délai de 10 s de Docker) |
| Services désactivés | WebDAV, interface web d'administration, API IAM, ports Iceberg et Lance. Le serveur d'administration et le « worker » de maintenance de `weed mini` restent démarrés en interne (`-admin.ui=false` ne désactive que l'interface web) ; non publiés |
| Options persistées | `weed mini` enregistre les options de lancement dans `/data/mini.options` (volume) et les relit au démarrage ; une option de la ligne de commande n'est remplacée que si sa valeur est celle par défaut (code 4.47, `applyConfigFileOptions`). Contenu constaté identique à `compose.s3.yaml` ; aucune clé (seul le chemin `/run/secrets/choofcv_s3_config` y figure) |
| Volume | `choofcv-s3-data` monté sur `/data` (déclaré dans `compose.s3.yaml`, créé par Compose) |
| Port | `127.0.0.1:8333` uniquement (API S3) ; relayé vers `127.0.0.1:8333` sous Windows par WSL ; aucun autre port publié |
| Endpoint S3 | `http://127.0.0.1:8333`, adressage par chemin (path-style), signature AWS SigV4, région indifférente (tests avec `us-east-1`) |
| Bucket de développement | `choofcv-dev`, créé au démarrage (`-bucket=choofcv-dev`) ; création implicite de buckets désactivée (`-s3.autoCreateBucket=false`) |
| Identifiants | Aucun accès anonyme. Deux identités, clés aléatoires générées **hors dépôt** (`~/.choofcv/s3`, répertoire parent en mode 700) et jamais affichées : `choofcv-admin` (administration et tests : buckets, CORS) et `choofcv-app` (Read, List, Write, Tagging limités au bucket `choofcv-dev`). La configuration `s3.json` est transmise comme secret Compose (monté en lecture seule sur `/run/secrets/choofcv_s3_config`) ; sans `CHOOFCV_S3_SECRETS_DIR`, Compose s'arrête avec un message explicite ; le générateur refuse un répertoire situé dans le dépôt et n'écrase jamais une configuration existante |
| CORS | Politique globale versionnée : `-s3.allowedOrigins=http://localhost:5173` (remplace la valeur par défaut `*`). Des règles CORS par bucket (`PutBucketCors`) sont prises en charge et prioritaires ; elles ne sont pas versionnées à ce jour (voir compromis) |

**Tests réalisés (25/09/2026) :**
- **API S3** : connexion et liste des buckets ; bucket temporaire créé ; objet créé, relu, contenu vérifié, supprimé ; bucket temporaire supprimé. Identité `choofcv-app` : écriture, lecture et suppression dans `choofcv-dev` autorisées ; création de bucket et lecture hors `choofcv-dev` refusées (403) ; accès anonyme refusé (403).
- **URLs présignées (SigV4)** : GET présigné valable 5 s → téléchargement réussi, puis refus (403 `AccessDenied`) après expiration ; PUT présigné → téléversement réussi et objet relu ; URL à signature altérée refusée (403). Avec l'identité `choofcv-app` : PUT, GET (3 s, puis refus après expiration) et DELETE présignés dans `choofcv-dev` réussis ; PUT présigné hors `choofcv-dev` refusé (403).
- **Générateur de configuration** : 22 contrôles réussis — refus (code 1, rien créé, dépôt inchangé) de la racine du dépôt, d'un sous-répertoire existant ou non, d'un chemin relatif, d'un chemin avec `..`, d'un lien symbolique vers le dépôt et du chemin du dépôt écrit en minuscules (`/mnt/c` ignore la casse ; le refus compare l'identité périphérique:inode des répertoires, et non le texte du chemin) ; répertoire externe accepté ; clés de 20 et 40 caractères, distinctes, sans saut de ligne ; `s3.json` valide et concordant ; aucune clé affichée ; configuration existante jamais écrasée ; `~/.choofcv` non modifié pour une cible externe.
- **CORS** : préflights `OPTIONS` évalués selon les règles d'un navigateur. Politique globale (`choofcv-dev`) : origine `http://localhost:5173` acceptée (PUT avec `Content-Type`, GET) ; autre origine refusée (403, sans en-tête CORS). Politique de bucket explicite (bucket temporaire : origine `http://localhost:5173`, méthodes GET, PUT et HEAD, en-tête `Content-Type`, `ETag` exposé, 600 s) : `PutBucketCors` et `GetBucketCors` réussis ; PUT avec `Content-Type` accepté ; méthode DELETE, en-tête non listé et autre origine refusés (pour la méthode et l'en-tête non listés, le serveur répond 200 avec `Access-Control-Allow-Origin` mais sans `Access-Control-Allow-Methods` ni `Access-Control-Allow-Headers` : le navigateur rejette le préflight) ; requête GET réelle avec `Origin` : en-têtes CORS présents ; règles puis bucket temporaire supprimés.
- **Persistance** : objet témoin conservé après `docker compose -f compose.s3.yaml restart`, après `down` puis `up -d`, après `down` puis `up -d --force-recreate` (volume conservé, jamais `down -v`), puis après `wsl --shutdown` et relance d'Ubuntu (conteneur relancé automatiquement, sain en quelques secondes). Objet témoin supprimé ensuite ; bucket `choofcv-dev` vide.
- **Sécurité locale** : écoute sur `127.0.0.1:8333` uniquement (`docker-proxy -host-ip 127.0.0.1` ; aucune écoute `0.0.0.0` ou `[::]` dans WSL) ; sous Windows, relais WSL sur `127.0.0.1:8333` uniquement ; adresse WSL `eth0` et adresses réseau du poste Windows (dont l'adresse du réseau local) refusées ; aucune clé dans le dépôt, l'historique Git, `docker logs`, `docker inspect`, `docker compose config` ou le volume `/data` ; aucun fichier `.env` versionné.
- **Journaux** : aucune ligne de niveau `E` (erreur) ou `F` (fatale). Les lignes contenant « error » ou « failed » sont de niveau `I` (information) et correspondent aux démarrages et arrêts : élection Raft pas encore terminée au démarrage (`raft.Server: Not current leader`), socket gRPC du filer pas encore créée (`dial unix /tmp/seaweedfs-filer-grpc-18888.sock`), flux gRPC fermés à l'arrêt (`graceful_stop`, `transport is closing`) ; une fois, à l'arrêt, écriture du journal des métadonnées refusée car la base du filer était déjà fermée (`metadata log write failed … leveldb: closed`), sans effet sur les objets (objet témoin intact après chaque cycle). Avertissements `W` : `skipping default store dir` (le fichier `/etc/seaweedfs/filer.toml` de l'image fixe le même stockage `leveldb2` dans `/data/filerldb2`) et déconnexion des abonnés internes à l'arrêt. Aucune correction nécessaire.
- **PostgreSQL** : conteneur `choofcv-postgres` et volume `choofcv-postgres-data` inchangés, connexions acceptées après les tests.

Commandes (depuis Ubuntu / WSL, à la racine du dépôt, `CHOOFCV_S3_SECRETS_DIR` défini) : `bash infra/docker/seaweedfs/generate-local-s3-config.sh` (une fois), `docker compose -f compose.s3.yaml up -d`, `… ps`, `… stop`, `… down` (conserve le volume). Ne pas utiliser `docker compose -f compose.s3.yaml down -v`, qui supprime le volume et les données.

**Compromis du poste de développement (constats) :**
- La politique CORS globale n'autorise qu'une origine, mais accepte pour celle-ci les méthodes GET, PUT, POST, DELETE et HEAD et renvoie tout en-tête demandé ; seules des règles par bucket limitent méthodes et en-têtes. Les requêtes restent soumises à la signature S3.
- L'origine `http://localhost:5173` (port par défaut de Vite, pour l'interface d'administration web) est une hypothèse de développement — **À VÉRIFIER** quand le cadre web sera fixé (D-020).
- Les règles CORS par bucket ne sont pas appliquées à `choofcv-dev` : aucun outil versionné ne les applique à ce jour (proposition à valider).
- Les ports internes de `weed mini` (maître, filer, gRPC, et ports d'administration malgré `-admin.ui=false`) écoutent dans le conteneur, sur le réseau Docker du projet ; ils ne sont pas publiés.
- `/data/mini.options` conserve les options d'un lancement à l'autre : retirer une option de `compose.s3.yaml`, ou la remettre à sa valeur par défaut, laisse s'appliquer la valeur enregistrée dans le volume. Toute modification des options doit être suivie d'un contrôle de `/data/mini.options`.
- L'utilisateur `seaweed` du conteneur (UID 1000) a le même UID que l'utilisateur Ubuntu `omare` ; sans effet hors du conteneur (volume Docker, secret en lecture seule).
- Les fichiers de clés et `s3.json` sont en mode 644 dans un répertoire en 755 (lecture par l'utilisateur du conteneur) ; le répertoire parent `~/.choofcv` reste en mode 700.
- Comme PostgreSQL, le service n'est disponible que lorsqu'une session WSL est ouverte, puis repart automatiquement (`unless-stopped`).

---

## 4 sexies. E-mail local Mailpit vérifié — LOT 02 (25/09/2026)

Mise en œuvre de D-042 (développement local uniquement, aucun envoi réel ; fournisseur réel : O-006) avec Docker Engine (D-038), selon D-043 et D-044. PostgreSQL (section 4 quater) et SeaweedFS (section 4 quinquies) non modifiés.

| Élément | Constat |
|---|---|
| Version | **Mailpit v1.31.2** (`/mailpit version` : `v1.31.2 compiled with go1.27.1 on linux/amd64`) ; dernière version stable (`releases/latest`), publiée le 19/09/2026 (plus de 24 h avant l'installation) |
| Registre et image | Docker Hub (`docker.io`, D-044), dépôt `axllent/mailpit`, désigné comme image officielle par la documentation du projet (`mailpit.axllent.org/docs/install/docker/`, qui cite GHCR comme miroir) ; même empreinte d'index sur `ghcr.io/axllent/mailpit` |
| Provenance | Workflow officiel `.github/workflows/build-docker.yml` du dépôt `github.com/axllent/mailpit`, déclenché par la publication de la version, qui pousse vers Docker Hub et GHCR. Attestation SLSA (provenance v1) jointe à l'image `linux/amd64` : exécution `actions/runs/35439891043` de ce workflow (événement `release`, étiquette `v1.31.2`, commit `8e4973ec4f11ebf4e61fd5e34941634d46f01017` = commit de l'étiquette Git, argument `VERSION=v1.31.2`, réussie). Étiquettes OCI `source=https://github.com/axllent/mailpit`, `licenses=MIT` |
| Tag exact | `v1.31.2` (jamais `latest`, D-043) |
| Empreinte de l'index du tag | `sha256:74d609a42ec279aa63c6b4622a6fa9b5408d1ad5b1d76a1c4be40a265ce0863d` (identique sur Docker Hub et GHCR, vérifiée avant téléchargement) |
| Empreinte `linux/amd64` utilisée | `sha256:45e5823c8e8f4b948f62e7fac4558490b36992e25f4a8e9e8a8647eecba35624` (présente dans l'index, vérifiée avant téléchargement ; image de 51 Mo) |
| Référence complète | `docker.io/axllent/mailpit:v1.31.2@sha256:45e5823c8e8f4b948f62e7fac4558490b36992e25f4a8e9e8a8647eecba35624` |
| Licence | Logiciel Mailpit : MIT (fichier `LICENSE` de l'étiquette `v1.31.2`, API GitHub, étiquette OCI). L'image contient aussi Alpine Linux 3.24.2 et les dépendances Go de Mailpit, sous leurs propres licences — **À VÉRIFIER** (D-043) |
| Configuration versionnée | `compose.mailpit.yaml` (racine du dépôt, projet Compose `choofcv-mailpit`, distinct de `compose.yaml` et `compose.s3.yaml`) ; aucun secret, aucune variable locale requise |
| Conteneur | `choofcv-mailpit`, `restart: unless-stopped`, non privilégié ; l'image s'exécute par défaut en root : la configuration impose l'utilisateur `65534:65534` (`nobody`), aucune capacité (`cap_drop: ALL`), `no-new-privileges`, système de fichiers racine en lecture seule ; contrôle de santé `/mailpit readyz` (celui de l'image, repris explicitement) |
| Options | `MP_DISABLE_VERSION_CHECK=true` (aucun appel à GitHub) ; `MP_ALLOWED_HOSTS=localhost:8025,127.0.0.1:8025` (protection contre le « DNS rebinding » ; Mailpit ajoute d'office les formes de boucle locale `localhost`, `127.0.0.1`, `::1`) ; `MP_MAX_MESSAGES=500` (valeur par défaut, rendue explicite) |
| SMTP | `127.0.0.1:1025` (port par défaut de Mailpit), sans authentification ni TLS, tout destinataire accepté ; messages conservés dans Mailpit, jamais relayés |
| Interface web et API | `http://localhost:8025` (ou `http://127.0.0.1:8025`) ; API REST `http://127.0.0.1:8025/api/v1/` ; sondes `/readyz` et `/livez` ; sans authentification |
| Autres ports | POP3 (`1110`, déclaré par l'image) non démarré (exige un fichier d'authentification) et non publié |
| Stockage | **Aucune persistance, par choix** : base SQLite temporaire de Mailpit (valeur par défaut, supprimée à l'arrêt) dans un `tmpfs` de 256 Mo monté sur `/tmp` ; aucun volume |
| Envoi externe | Aucun relais (`MP_SMTP_RELAY_*`), transfert (`MP_SMTP_FORWARD_*`) ni webhook configuré ; seules variables du conteneur : les trois options ci-dessus et `PATH` |

**Pourquoi sans persistance** : Mailpit ne sert qu'à intercepter les e-mails émis en développement et par les tests, qui lisent puis suppriment leurs messages par l'API dans la même session ; aucune donnée utile ne doit survivre à un redémarrage. L'absence de volume évite de conserver sur le poste des e-mails de test (liens, codes à usage unique) et permet le système de fichiers en lecture seule avec un utilisateur non root. Conséquence : la boîte est vidée à chaque redémarrage du conteneur ou de WSL. Une persistance (volume et `MP_DATABASE`) pourra être ajoutée sur validation si un besoin apparaît.

**Tests réalisés (25/09/2026) :**
- **Image** : version, tag, empreintes d'index et `linux/amd64`, provenance (workflow et attestation) et licence vérifiés **avant** le téléchargement ; image téléchargée conforme à l'empreinte ; aucun `latest` dans `docker compose config`.
- **SMTP** : e-mail réel envoyé sur `127.0.0.1:1025` (From `no-reply@choofcv.test`, To `candidat.test@choofcv.test`, sujet et corps texte) : EHLO et message acceptés, aucun destinataire refusé ; envoi également réussi depuis Windows.
- **API** : liste des messages, recherche par sujet, lecture du message (sujet, expéditeur, destinataire et corps texte identiques à l'envoi), source brute, suppression (`DELETE /api/v1/messages`), puis message absent (404) et boîte vide.
- **Interface web** : `GET /` (HTML Mailpit), page du message, `/readyz` et `/livez` en 200 ; affichage réel dans un navigateur depuis Windows (`http://localhost:8025`) : message listé et ouvert (expéditeur, destinataire, sujet, corps), aucun bouton « Release » ; en-têtes `Host` `localhost:8025` et `127.0.0.1:8025` acceptés, `evil.example` refusé (403).
- **Aucun envoi externe** : `GET /api/v1/webui` → `MessageRelay.Enabled=false`, serveur vide ; tentative de « release » par l'API vers une adresse externe refusée (400 : aucun hôte de relais) ; `GET /api/v1/info` → `LatestVersion: disabled` ; aucune connexion sortante observée dans le conteneur (seulement la sonde de santé locale et les requêtes de test).
- **Sans persistance** : message présent, puis boîte vide après `docker compose -f compose.mailpit.yaml restart`, et après `down` puis `up -d` (comportement attendu) ; aucun volume créé.
- **Redémarrage WSL** : après `wsl --shutdown` et relance, `choofcv-mailpit` relancé automatiquement et sain ; batterie complète SMTP, API et web réussie (26/26) ; PostgreSQL (connexion `choofcv_dev`) et SeaweedFS (santé, écriture, lecture et suppression d'un objet) opérationnels.
- **Réseau** : écoute sur `127.0.0.1:1025` et `127.0.0.1:8025` uniquement (`docker-proxy -host-ip 127.0.0.1` ; aucune écoute `0.0.0.0` ou `[::]` dans WSL) ; sous Windows, relais WSL (`wslrelay`) sur `127.0.0.1` uniquement ; `localhost:8025` et `127.0.0.1:1025` joignables depuis Windows ; adresse WSL `eth0` et adresses réseau du poste (dont l'adresse du réseau local) refusées sur 1025 et 8025.
- **Sécurité** : processus `/mailpit` exécuté par `nobody` (UID 65534), capacités effectives nulles, `NoNewPrivs=1`, écriture refusée hors `/tmp` ; aucun secret dans la configuration ni le dépôt ; journaux limités au démarrage, aux refus d'en-tête `Host` et à l'erreur attendue du test de « release ».

Commandes (depuis Ubuntu / WSL, à la racine du dépôt) : `docker compose -f compose.mailpit.yaml up -d`, `… ps`, `… stop`, `… down`. Configuration SMTP à utiliser par les applications en développement : hôte `127.0.0.1`, port `1025`, sans authentification ni TLS.

**Compromis du poste de développement (constats) :**
- SMTP, interface web et API sont sans authentification ; ils ne sont accessibles que depuis la boucle locale du poste, et l'API filtre les en-têtes `Host`.
- Les fonctions « Link Check », « HTML Check » et capture d'écran de l'interface peuvent, sur action explicite de l'utilisateur, envoyer des requêtes HTTP vers les liens et ressources distantes du message ; elles ne transmettent pas l'e-mail. Les adresses internes sont bloquées par défaut (`MP_ALLOW_INTERNAL_HTTP_REQUESTS=false`) et la vérification des liens est limitée en débit. Aucune option **documentée** ne désactive ces fonctions (documentation des options d'exécution). Le code v1.31.2 lit une variable **non documentée**, `MP_DEMO_MODE` (`cmd/root.go`), qui désactive « Link Check », la « release » et l'API d'envoi HTTP, mais ni « HTML Check » (téléchargement des feuilles de style distantes) ni le relais de ressources de la capture d'écran, et qui modifie la rétention (1 000 messages) ; non retenue, car non documentée et destinée à la démonstration publique de Mailpit. À ne pas utiliser sur des messages contenant des liens sensibles (liens de connexion, codes).
- L'API de « release » reste présente : sans relais configuré, elle échoue (connexion à un hôte vide) et journalise une erreur.
- Le `tmpfs` de 256 Mo limite le volume total des messages conservés (Mailpit accepte par défaut des messages jusqu'à 50 Mo et en garde 500).
- Les ports 1025 et 8025 sont les ports par défaut de Mailpit ; un conflit avec un autre outil local imposerait de changer le port publié côté hôte.
- Comme PostgreSQL et SeaweedFS, le service n'est disponible que lorsqu'une session WSL est ouverte, puis repart automatiquement (`unless-stopped`).

---

## 4 septies. Magasin clé-valeur local — décision O-027 (25/09/2026)

Décision acceptée par écrit par Choof CV le 25/09/2026. **Aucune installation, aucun téléchargement d'image à ce stade** ; la feuille de route n'est pas modifiée. Faits vérifiés : PROJECT-TECHNICAL-FRAMING, section C.3.1.

| Élément | Décision |
|---|---|
| Moteur | **Valkey 9.1.x** (licence BSD-3-Clause, autorisée par D-035 ; aucune modification de `license-policy.json`) |
| Périmètre | **Magasin clé-valeur du développement local uniquement.** Le choix de production (moteur auto-hébergé ou service managé) n'est pas couvert et reste à décider séparément, ultérieurement |
| Usage | **Protocole Redis standard** uniquement (D-008) : aucune fonctionnalité propre à un moteur, afin de pouvoir en changer sans modifier le code |
| Installation | **LOT 09** (DEVELOPMENT-ROADMAP), pas avant |
| Image prévue | `docker.io/valkey/valkey` (image publiée par le projet, dépôt `valkey-io/valkey-container`) ; secours : `ghcr.io/valkey-io/valkey` (même empreinte constatée le 25/09/2026) — D-044 |
| Version | Branche 9.1 ; **version exacte à confirmer au LOT 09** (9.1.2 au 25/09/2026), jamais `latest` (D-043) |
| Empreinte | **À confirmer au moment de l'installation** (D-043) : les étiquettes stables peuvent être republiées par le projet (« CVE rebuild »), l'empreinte relevée le 25/09/2026 n'est donc qu'indicative |
| Configuration imposée | `maxmemory-policy noeviction` fixé explicitement (exigé par BullMQ) ; processus non root ; publication sur `127.0.0.1` uniquement ; aucun secret dans le dépôt |
| Persistance | **À décider au LOT 09** |

**Risques explicitement acceptés** (ils ne bloquent pas le choix local mais imposent une validation supplémentaire au LOT 09) :
1. **BullMQ et Valkey 9.x** : la CI de BullMQ ne teste que Valkey 8 ; Valkey 9.x est vérifié techniquement (les 50 commandes des scripts Lua de BullMQ 6.3.8 existent dans Valkey 9.1.2, bibliothèques Lua `cjson`, `cmsgpack` et `bit` chargées, moteur Lua lié statiquement par défaut, détection de Valkey par BullMQ) mais **officiellement non testé par BullMQ**. Validation au LOT 09 : tests réels de files (ajout, traitement, reprise, tâches différées) contre l'image Valkey épinglée.
2. **Image sans signature ni attestation de build** (`provenance: false` dans l'action de build du projet ; ni signature cosign, ni attestation GitHub). Provenance vérifiée autrement : Dockerfile du dépôt `valkey-io/valkey-container`, empreinte SHA-256 de l'archive source identique à celle du dépôt officiel `valkey-io/valkey-hashes`, publication par la CI du projet, même empreinte sur Docker Hub et GHCR. Validation au LOT 09 : relecture de ces éléments pour la version installée, empreinte vérifiée avant téléchargement, contrôle du SBOM SPDX embarqué (`/usr/local/valkey.spdx.json`).

---

## 4 octies. Décisions du LOT 03 — squelette API (validées le 25/09/2026)

Validation écrite de Choof CV du 25/09/2026, **limitée au périmètre du LOT 03** (DEVELOPMENT-ROADMAP : API NestJS vide et industrialisée). Aucune logique métier.

| # | Sujet | Décision |
|---|---|---|
| 1 | Cadre et architecture (D-004) | NestJS, monolithe modulaire, application `apps/api`, deux points d'entrée dans la même base de code (API HTTP, worker), adaptateur HTTP Express |
| 2 | Contrat (D-005) | API REST, contrat OpenAPI 3 accessible localement ; WebSocket et client généré hors LOT 03 |
| 3 | Tests (D-028) | Vitest (exécuteur), Supertest (tests HTTP), Testcontainers (intégration PostgreSQL) ; tests unitaires du format d'erreur, tests API (`/health`, 404, validation), test d'intégration PostgreSQL |
| 4 | Textes et erreurs (D-021, volet API) | Aucune dépendance de l'API à des textes métier traduits ; codes d'erreur stables, format structuré, aucune donnée personnelle, aucune dépendance FR/AR côté serveur à ce stade |
| 5 | Format d'erreur HTTP | RFC 9457, `application/problem+json`, stable et exploitable par les futurs clients ; codes indépendants de la langue |
| 6 | Journalisation (D-026, volet logs) | Logs JSON corrélés sans données personnelles, `pino` / `nestjs-pino` sous réserve de licence ; Sentry et OpenTelemetry hors LOT 03 |
| 7 | Validation des entrées | Zod + OpenAPI, sous réserve de licence ; validation centralisée et réutilisable ; pas de `class-validator` sauf nécessité démontrée ; en cas d'incompatibilité réelle : arrêt et signalement |
| 8 | Versionnement | Préfixe `/v1` pour l'API ; `/health` non versionné |
| 9 | Accès PostgreSQL | Pilote minimal `pg`, **uniquement** pour le contrôle de santé de la base et le test d'intégration Testcontainers ; ni ORM, ni dépôt métier, ni migration, ni modèle métier (O-002, D-007 : LOT 08) |
| 10 | Tests d'intégration en local | Node.js et pnpm également disponibles dans Ubuntu/WSL pour les tests nécessitant Docker/Testcontainers ; le démon Docker de WSL n'est pas exposé à Windows ; la CI (runner Ubuntu) reste fonctionnelle |
| 11 | Image Docker de l'API | Base Node.js 24.12.0 `bookworm-slim`, sous réserve d'existence exacte de l'étiquette et de vérification de l'empreinte ; jamais `latest`, empreinte exacte, provenance et licence vérifiées et inventoriées, registre D-044, image construite et validée en CI |
| 12 | Licences | Chaque nouvelle dépendance et image : licence vérifiée selon D-035, D-036, D-040, D-043, D-044, inventaire mis à jour ; aucune licence non autorisée acceptée automatiquement. Licences hors liste rencontrées puis validées le 25/09/2026 : D-046 (0BSD), D-047 (Python-2.0, `argparse` seul), D-048 (MPL-2.0, outillage), D-049 (Unlicense, outillage) |
| 13 | Version de NestJS | NestJS 12 (confirmé le 25/09/2026) avec `@nestjs/swagger` compatible ; **pas de `nestjs-zod`** (limité à NestJS ≤ 11) : validation par Zod 4 directement et schémas OpenAPI issus de son export JSON Schema |

**Hors LOT 03** (validation du 25/09/2026) : authentification, RBAC métier, ORM, migrations, Redis/Valkey, BullMQ et files de travaux, WebSocket, client généré, Sentry, OpenTelemetry, stockage S3, fournisseur vidéo, logique candidat/recruteur, matching, messagerie, Speed Meeting, notifications, fonctions d'administration métier, staging, production, fonctionnalités post-MVP.

**Mise en œuvre constatée (25/09/2026)** :

| Élément | Constat |
|---|---|
| Versions | NestJS 12.1.0 (`@nestjs/common`, `core`, `platform-express`, `testing`), `@nestjs/swagger` 12.0.2, Zod 4.6.5, `nestjs-pino` 5.2.0, `pino` 10.3.1, `pino-http` 11.0.0, `helmet` 8.3.0, `pg` 8.23.0, Vitest 5.0.1, Supertest 7.3.0, Testcontainers 12.1.0 ; versions exactes publiées depuis plus de 24 h (`minimumReleaseAge`) |
| Structure | `apps/api` en ESM (NestJS 12 est distribué en ESM) : `src/main.ts` (API HTTP), `src/worker.ts` (worker sans traitement), modules `health`, `logging`, `config`, `common/errors`, `common/validation`, `openapi` ; injection explicite (`@Inject`), sans `emitDecoratorMetadata` |
| Points d'accès | `GET /health` (200 `{"status":"ok","checks":{"database":"up"}}`, 503 RFC 9457 si la base est indisponible) ; `/v1/*` pour l'API (aucune route métier) ; `/openapi.json` et `/docs` (hors production par défaut, `OPENAPI_ENABLED`) |
| Erreurs | `application/problem+json` : `type` (URN `urn:choofcv:problem:<code>`), `title` (phrase de statut HTTP), `status`, `code` stable, `instance` (chemin sans chaîne de requête), `requestId`, `errors` (chemin et code Zod, jamais la valeur) ; aucune `detail` libre ; toute exception inattendue → 500 `INTERNAL_ERROR` sans fuite |
| Logs | JSON (`pino`), champ `service`, `requestId` (repris de `x-request-id` s'il est valide, sinon UUID, renvoyé dans la réponse) ; requête réduite à la méthode, au chemin sans chaîne de requête et au statut (ni en-têtes, ni IP, ni corps) |
| Sécurité | `helmet` (CSP, HSTS, `nosniff`, `X-Frame-Options`…), `X-Powered-By` retiré ; écoute sur `127.0.0.1` par défaut ; mot de passe PostgreSQL lu depuis un fichier (`DATABASE_PASSWORD_FILE`), jamais en variable ; Swagger UI sans validateur en ligne (aucun appel externe) |
| Image Docker | `apps/api/Dockerfile` multi-étapes ; base `docker.io/library/node:24.12.0-bookworm-slim@sha256:6d8047885b91084ceff824c02950be237dafcbfd3d1b6e69d49c919868e806be` (linux/amd64 ; index `sha256:7326fb2dbdce998edd72140946851be64ef4a643e8715e138ca467e8e9d92c99`) ; provenance : Docker Official Images, attestation SLSA (source `github.com/nodejs/docker-node@ac625c3b`, `24/bookworm-slim`) et SBOM ; image finale : dépendances d'exécution seulement, utilisateur `node` (uid 1000), `CMD node dist/main.js` (worker : `node dist/worker.js`) |
| CI | `pnpm test` exécute aussi les tests de l'API ; nouveaux jobs « API — intégration PostgreSQL (Testcontainers) » et « API — image Docker (construction et validation) » (`apps/api/scripts/validate-image.sh`) |
| Poste local | Node.js 24.12.0 installé dans Ubuntu (`~/.local/opt/node`, binaire officiel vérifié par SHA-256) ; `pnpm-workspace.yaml` : `supportedArchitectures` (binaires natifs Linux x64 aussi installés depuis Windows) et `allowBuilds` (refus explicite des scripts d'installation de `@scarf/scarf`, `cpu-features`, `protobufjs`, `ssh2`, inutiles) |
| Tests | Vitest : 32 tests unitaires et API (format d'erreur, classification, validation Zod, configuration, `/health`, 404, validation, JSON mal formé, 500, en-têtes, corrélation, logs sans donnée personnelle, OpenAPI, worker) ; intégration Testcontainers : 3 tests contre PostgreSQL 18.6 (même image épinglée que `compose.yaml`, conteneur Ryuk désactivé : aucune image supplémentaire) ; validation de l'image : non root, `/health` 200 avec base réelle, OpenAPI 3.0.0, 404 RFC 9457, logs corrélés |

**Compromis constatés** :
- L'étiquette `24.12.0-bookworm-slim` n'est plus reconstruite par Docker Official Images (image du 13/01/2026, sans correctifs Debian ultérieurs) ; une montée de version de Node.js (`.nvmrc`, image) est à décider dans un lot ultérieur.
- `typescript` 6.0.3 (Apache-2.0) figure dans l'image finale : dépendance de pair déclarée par `@nestjs/swagger`, installée par pnpm avec les dépendances d'exécution.
- Dans Ubuntu, `pnpm` ne doit pas être lancé sur le dépôt partagé (il réinstallerait le `node_modules` de Windows) : les commandes Ubuntu appellent `node` directement ; lecture des modules lente depuis `/mnt/c` (démarrage de l'API et tests d'intégration de l'ordre de plusieurs minutes).
- Les erreurs inattendues sont journalisées avec leur pile (message technique interne), jamais dans la réponse HTTP.

## 4 nonies. Décisions du LOT 08 — référentiels (validées le 27/09/2026)

Validation écrite de Choof CV du 27/09/2026, **limitée au socle du LOT 08** (structure des 8 référentiels, sans import de données tant que la source et la licence ne sont pas validées).

| # | Sujet | Décision |
|---|---|---|
| 1 | Migrations (D-007) | Migrations SQL versionnées ; chaque migration a un up et un down testables ; exécution par commande séparée, **jamais au démarrage de l'API** ; migration idempotente ; rollback testé sur base isolée (Testcontainers) |
| 2 | Outil (O-002) | node-pg-migrate **9.0.0** épinglé ; pilote `pg` conservé ; pas de Prisma ; pas d'ORM complet pour le moment ; licences transitives vérifiées avant installation, arrêt immédiat si une licence inattendue apparaît |
| 3 | Traductions (O-021) | `label_fr` et `label_ar`, NOT NULL et non vides ; pas de JSONB de traductions ; pas de table générique ; anglais par migration dédiée si nécessaire |
| 4 | Périmètre | Les 8 référentiels du cadrage (F.3) : `occupations`, `sectors`, `regions`, `cities`, `skills`, `languages`, `contract_types`, `education_levels`. **Hors périmètre** : provinces/préfectures, pays, endpoints API de référentiels, `pg_trgm`, `unaccent`, recherche avancée |
| 5 | Données | Aucune donnée fictive ou inventée ; aucune source dont la licence n'est pas vérifiée ; import uniquement avec provenance, SHA-256 et licence ; sinon, blocage documenté ([database/referentials.md](database/referentials.md)) |
| 6 | Structure | UUID, `timestamptz` (UTC), tables `snake_case` au pluriel, `code` stable et unique, `label_fr`, `label_ar`, `is_active`, `sort_order`, `created_at`, `updated_at`, suppression logique, clés étrangères `ON DELETE RESTRICT` ; `cities` : région + coordonnées ; `skills` : statut `APPROVED`/`PENDING`/`REJECTED` + synonymes ; `occupations` : famille/métier + synonymes ; `languages` : code ISO |
| 7 | Branche | `feat/lot08-referentials`, créée depuis `main` @ `17a9098` |

**Mise en œuvre constatée (27/09/2026)** :

| Élément | Constat |
|---|---|
| Outil | `node-pg-migrate` 9.0.0 (MIT, attestation de provenance npm) en **devDependencies** de `apps/api` : ses dépendances transitives `glob` 13.0.6, `path-scurry` 2.0.2, `lru-cache` 11.5.3, `minimatch` 10.2.6 et `minipass` 7.1.3 sont sous BlueOak-1.0.0, autorisée **pour l'outillage uniquement** (D-036) ; l'outil reste donc hors des dépendances d'exécution et de l'image de l'API ; aucune nouvelle licence, aucun script d'installation. Les autres dépendances ajoutées (`jiti`, `yargs`, `cliui`, `string-width`, `wrap-ansi`, `emoji-regex`, `get-east-asian-width`, `yargs-parser`) sont sous MIT ou ISC |
| Effet de bord pnpm | `jiti` 2.7.0 est aussi lié comme dépendance de pair optionnelle d'ESLint et de Vite (même mécanisme que `terser` au LOT 05) ; il n'est chargé que pour des fichiers de configuration TypeScript, absents ici : lint, typecheck et tests inchangés |
| Commande | `apps/api/db/cli.ts` (`pnpm --filter @choofcv/api db:migrate` / `db:rollback`) : mêmes variables de connexion que l'API, mot de passe lu depuis `DATABASE_PASSWORD_FILE` ; `up` applique toutes les migrations en attente, `down` n'annule que la dernière ; exécutée par Node.js directement (suppression des types TypeScript), sans compilation |
| Garanties | Table de suivi `schema_migrations` ; ordre vérifié (`checkOrder`) ; toutes les migrations d'une exécution dans une seule transaction ; verrou consultatif PostgreSQL (une exécution simultanée échoue immédiatement) ; `src/` n'importe jamais l'outil (vérifié par test) |
| Migration | `apps/api/db/migrations/20260927120000000_lot08_referentials.sql` : 8 tables, contraintes nommées, index des clés étrangères, déclencheurs d'horodatage, section de retour arrière complète ; aucune donnée, aucune extension |
| UUID | `gen_random_uuid()` (UUID v4, natif depuis PostgreSQL 13, sans extension) ; vérifié sur l'image 18.6 épinglée, qui fournit aussi `uuidv4()` et `uuidv7()` ; `uuidv7()` écarté pour ne pas exposer d'horodatage dans les identifiants |
| Tests | Vitest : fichiers de migration, séparation API/outil, commande (arguments, configuration) ; Testcontainers (PostgreSQL 18.6) : base vide, second up sans effet, verrou, rollback complet, échec en cours de migration sans objet partiel, nouvelle migration après rollback (schéma identique), commande en processus séparé, contraintes PK/UNIQUE/FK/CHECK, horodatages, suppression logique, FR/AR, codes |

**Référentiels sans données à ce stade** : aucune source n'est encore validée par Choof CV ; le détail des blocages par référentiel est consigné dans [database/referentials.md](database/referentials.md).

## 4 decies. Authentification MVP — Lot 2 (27/09/2026)

Instruction écrite de Choof CV du 27/09/2026 : premier parcours réel INSCRIPTION → VÉRIFICATION → CONNEXION → SESSION →
DÉCONNEXION pour les rôles CANDIDAT et RECRUTEUR, implémentation minimale, sans fournisseur SaaS supplémentaire.
Branche d'intégration `feat/lot2-auth` (socle LOT 08 + socle mobile + authentification).

| Élément | Choix retenu |
|---|---|
| Fourniture (O-026) | Interne (option A) : module NestJS `auth`, tables PostgreSQL, aucune dépendance ajoutée côté API |
| Mode de connexion (O-008) | Identifiant (e-mail ou téléphone, CDC §6.1) + mot de passe ; code à 6 chiffres pour vérifier le compte |
| Mots de passe | `scrypt` natif de Node.js (N = 2^17, r = 8, p = 1, sel 16 octets), 8 à 128 caractères (CDC §11) |
| Codes | Empreinte SHA-256 liée au compte, 10 min, 5 essais, nouvel envoi après 60 s, un seul code valide à la fois |
| Sessions | Jeton opaque de 256 bits (`Authorization: Bearer`), empreinte SHA-256 en base, 30 jours, révoqué à la déconnexion ; mobile : trousseau du système (`expo-secure-store` 57.0.4, MIT) |
| Limitation des tentatives (§11) | Verrouillage du compte 15 min après 5 échecs de connexion ; pas de limitation par adresse IP (magasin clé-valeur O-027 : LOT 09 complet) |
| Envoi des codes | « Pilote journal » (roadmap LOT 09) : code écrit dans le journal de l'API, destinataire masqué ; **refusé en production** (503 `VERIFICATION_DELIVERY_UNAVAILABLE`) tant qu'O-005 / O-006 ne sont pas tranchées |
| Rôles | `CANDIDATE` / `RECRUITER`, un compte = un rôle (A11) ; le mobile n'affiche que l'espace du rôle de la session |
| Consentements (§6.1) | Conditions, confidentialité, traitement des données : obligatoires, enregistrés avec la version `provisoire-2026-09-27` (textes juridiques **à rédiger**) |
| Énumération des comptes | Connexion : même réponse pour un compte inconnu et un mauvais mot de passe ; renvoi de code neutre ; inscription : 409 si l'identifiant est déjà vérifié (risque accepté pour le MVP) |

**Non traité (hors périmètre du Lot 2)** : âge minimal (A10, avis juridique), récupération de mot de passe, limitation
par adresse IP, envoi réel des codes (O-005, O-006), textes juridiques, MFA (D-017), suppression de compte.

---

## 5. Historique

| Date | Version | Changement |
|---|---|---|
| 2026-09-23 | 0.1 | Création du journal (LOT 00). |
| 2026-09-23 | 0.2 | Statuts clarifiés (aucune décision prise) ; règle « un sujet = un identifiant » ; D-016, D-029, D-030, D-031, D-032 retirées ; O-007, O-012, O-017 retirées au profit de A5, MVP-SCOPE §4, A10 ; D-008, D-009, D-010, D-012 reformulées ; ajout D-034, D-035, O-025 à O-029 ; section des validations avant LOT 01. |
| 2026-09-23 | 0.2 (validations) | D-001, D-024, D-033, D-035 → ACCEPTÉE ; O-016 : démarrage local autorisé ; cadrage v0.2 validé ; lancement du LOT 01. |
| 2026-09-23 | 0.2 (LOT 01) | Ajout D-036 (BlueOak-1.0.0 pour l'outillage de développement uniquement) et D-037 (gitleaks 8.30.1 remplace secretlint), acceptées pendant l'exécution du LOT 01. |
| 2026-09-23 | 0.2 (dépôt) | O-016 résolue pour le dépôt GitHub : `choof-cv` transféré vers l'organisation GitHub Choof CV ; les autres comptes (stores, cloud, D-U-N-S) restent à traiter. |
| 2026-09-23 | 0.2 (pré-cadrage LOT 02) | D-006 → ACCEPTÉE ; ajout D-038 (Docker Engine + Compose dans WSL2), D-039 (Ubuntu LTS), D-040 (PostgreSQL License ajoutée à D-035), D-041 (SeaweedFS, alternative VersityGW), D-042 (Mailpit, alternative smtp4dev), D-043 (politique des images) ; ajout O-030 (registres d'images) et O-031 (support du poste Windows 10). Aucune installation. |
| 2026-09-23 | 0.2 (O-030) | Ajout D-044 (PROPOSÉE — À VALIDER) : Docker Hub registre principal, GHCR en secours, comparatif sur sources officielles ; O-030 reste ouverte jusqu'à validation. Aucun compte, aucune connexion, aucun téléchargement d'image. |
| 2026-09-23 | 0.2 (D-044 validée) | D-044 → ACCEPTÉE ; O-030 résolue par D-044 ; D-043 renvoie à D-044. Réserves « À VÉRIFIER » conservées. Aucun téléchargement, aucune connexion, aucune installation. |
| 2026-09-23 | 0.2 (LOT 02 — étape 1) | D-039 : version fixée à Ubuntu 24.04 LTS dans WSL2 ; Ubuntu 26.04 LTS écartée pour cette première installation. Aucune installation. |
| 2026-09-24 | 0.2 (LOT 02 — Docker) | Installation vérifiée consignée (section 4 ter) : Ubuntu 24.04.5 LTS, Docker Engine 29.8.1, Docker Compose 5.5.1, Buildx 0.37.1, containerd 2.3.5, runc 1.5.1 ; D-038 et D-039 mises à jour (installées) ; ajout D-045 (groupe `docker`, privilèges équivalents à root, choix de sécurité connu). D-043 et D-044 inchangées ; constats à vérifier sur la clé `docker.asc` et la limite Docker Hub. |
| 2026-09-24 | 0.2 (LOT 02 — PostgreSQL) | PostgreSQL 18.6 local consigné (section 4 quater) : image officielle épinglée par empreinte, conteneur `choofcv-postgres`, volume `choofcv-postgres-data`, port `127.0.0.1:5432`, rôle et base `choofcv_dev` ; D-006 : version majeure 18 renseignée. D-043 et D-044 inchangées. |
| 2026-09-25 | 0.2 (LOT 02 — Compose PostgreSQL) | Configuration Compose versionnée consignée (section 4 quater) : `compose.yaml`, `.env.example`, script d'initialisation sans secret `infra/docker/postgres/initdb/10-choofcv-dev.sh` ; tests, persistance et redémarrage WSL validés. D-043, D-044 et D-045 inchangées. |
| 2026-09-25 | 0.2 (LOT 02 — stockage S3 local) | SeaweedFS 4.47 local consigné (section 4 quinquies) : image `chrislusf/seaweedfs` épinglée par empreinte, `compose.s3.yaml`, générateur de configuration hors dépôt (refus d'un répertoire du dépôt par identité de répertoire), `.env.example` complété ; journaux diagnostiqués (aucune erreur réelle) ; API S3, URLs présignées, CORS, persistance (dont `wsl --shutdown`) et sécurité locale validés ; D-041 : installée et validée ; D-043 : renvoi à la section 4 quinquies. D-044 et D-045 inchangées. |
| 2026-09-25 | 0.2 (LOT 02 — e-mail local) | Mailpit v1.31.2 local consigné (section 4 sexies) : image `axllent/mailpit` épinglée par empreinte (provenance vérifiée par attestation SLSA), `compose.mailpit.yaml`, utilisateur non root, système de fichiers en lecture seule, sans persistance, sans relais ; SMTP, API, interface web, absence d'envoi externe, redémarrage WSL et accès local uniquement validés ; D-042 : installée et validée ; D-043 : renvoi à la section 4 sexies. D-044 et D-045 inchangées. |
| 2026-09-25 | 0.2 (LOT 02 — cadrage O-027) | Cadrage Redis / Valkey sur sources officielles (PROJECT-TECHNICAL-FRAMING C.3.1) : licences, versions, support, images et empreintes relevés ; recommandation technique Valkey 9.1.x pour le développement local, **non retenue avant validation** ; O-027 reste ouverte. Aucune installation, aucun téléchargement d'image ; aucune décision modifiée. |
| 2026-09-25 | 0.2 (O-027 acceptée) | O-027 → **ACCEPTÉE** pour le moteur local uniquement : Valkey 9.1.x, protocole Redis standard, image `docker.io/valkey/valkey` (secours GHCR), installation au LOT 09 ; conditions et risques acceptés consignés (section 4 septies) ; production non couverte. Aucune installation, aucun téléchargement d'image ; feuille de route, `license-policy.json` et décisions acceptées inchangées. |
| 2026-09-25 | 0.2 (LOT 02 — livrables de clôture) | Runbook de l'environnement local ([LOCAL-RUNBOOK.md](LOCAL-RUNBOOK.md)) et scripts `pnpm dev:up` / `pnpm dev:down` (`scripts/dev-services.mjs`, `scripts/dev-services.sh` ; volumes toujours conservés) ; D-044 (statut, point 6), O-030 et section 4 bis : autorisation écrite du 24/09/2026 d'utiliser Docker Hub consignée, revue formelle des conditions d'utilisation de Docker **À VÉRIFIER** ; images PostgreSQL, SeaweedFS et Mailpit ajoutées à l'inventaire des licences (D-043, couches des images **À VÉRIFIER**). Validation sur poste vierge : **non exécutée** (procédure en annexe du runbook). |
| 2026-09-25 | 0.2 (LOT 03 — décisions) | Validation écrite de Choof CV : D-004 et D-005 → **ACCEPTÉES** ; D-021 (API), D-026 (logs JSON) et D-028 (Vitest, Supertest, Testcontainers) → acceptées pour le LOT 03 ; choix de mise en œuvre consignés (section 4 octies : RFC 9457, Zod + OpenAPI, `/v1`, `pg` limité, Node.js dans WSL, image Node.js 24.12.0 `bookworm-slim`). Feuille de route et CDC inchangés. |
| 2026-09-25 | 0.2 (LOT 03 — licences) | Ajout D-046 (0BSD, liste générale), D-047 (Python-2.0 pour `argparse` seul), D-048 (MPL-2.0, outillage de développement), D-049 (Unlicense, outillage de développement), acceptées par écrit ; `license-policy.json` et `scripts/license-policy.mjs` (exceptions nominatives) mis à jour ; NestJS 12 confirmé, sans `nestjs-zod`. |
| 2026-09-25 | 0.2 (LOT 03 — squelette API) | `apps/api` : API NestJS 12 et worker, `/health`, OpenAPI 3 (`/openapi.json`, `/docs`), `/v1`, erreurs RFC 9457, logs JSON corrélés sans donnée personnelle, en-têtes de sécurité, Dockerfile (base Node.js 24.12.0 `bookworm-slim` épinglée par empreinte) ; tests Vitest, Supertest et Testcontainers ; jobs CI d'intégration et d'image ; Node.js dans Ubuntu ; inventaire des licences régénéré (image Node.js ajoutée). Mise en œuvre et compromis : section 4 octies. |
| 2026-09-25 | 0.2 (LOT 05 — licences, branche `poc/feed-perf`) | Ajout D-050 (racines d'outillage Expo / Babel dans le contrôle de licences, fermeture calculée sur le lockfile avec garde-fou pnpm) et D-051 (CC-BY-4.0 pour l'outillage uniquement), validées pour la branche du POC seulement. |
| 2026-09-25 | 0.2 (LOT 05 — licences, branche `poc/feed-perf`) | D-050 précisée après la preuve sur bundle réel : les 7 racines sont elles-mêmes contrôlées comme dépendances d'exécution (cas Metro : `@expo/cli/build/metro-require/require.js` embarqué), seul leur sous-arbre reste outillage. |
| 2026-09-27 | 0.2 (socle mobile, branche `feat/mobile-expo-go`) | Validation écrite de Choof CV : D-050 et D-051 reportées de `poc/feed-perf` (`license-policy.json`, `scripts/license-policy.mjs`, `scripts/license-policy.test.mjs`, `scripts/licenses.mjs` repris à l'identique) pour l'application `apps/mobile` (Expo Go). |
| 2026-09-27 | 0.2 (socle mobile — navigation et i18n, branche `feat/mobile-expo-go`) | Validation écrite de Choof CV : D-052 (React Navigation 7) ajoutée et acceptée ; D-021 acceptée pour `apps/mobile` (i18next, RTL par `I18nManager` avec rechargement). Socle `apps/mobile` : navigation, i18n FR/AR (arabe en attente de O-015), client API (`GET /health`), primitives d'interface ; aucune logique métier, aucune authentification. |
| 2026-09-27 | 0.2 (LOT 08 — socle) | Validation écrite de Choof CV : D-007 → **ACCEPTÉE** ; O-002 → **RÉSOLUE** (node-pg-migrate 9.0.0, sans Prisma ni ORM complet) ; O-021 → **RÉSOLUE** (`label_fr`, `label_ar`). Première migration versionnée (8 référentiels, structure seule), commande de migration séparée, tests de migration et de contraintes ; aucune donnée importée (sources non validées). Section 4 nonies. |
| 2026-09-27 | 0.2 (Lot 2 — authentification MVP, branche `feat/lot2-auth`) | Instruction écrite de Choof CV : O-026 → option A (interne) retenue pour le MVP testable ; O-008 → mot de passe + code retenu pour le MVP testable. Migration `20260927200000000_lot09_auth` (users, verification_codes, sessions, user_consents), endpoints `/v1/auth/*`, parcours mobile (inscription, vérification, connexion, session persistante, déconnexion). Section 4 decies. |
| 2026-09-29 | 0.2 (Lots 3.D et 3.E — clôture) | Lots 3.D (photo de profil, CV PDF) et 3.E (CV vidéo) **validés** sur tests automatisés verts et recette iPhone confirmée par l'utilisateur ([database/candidate-profile.md](database/candidate-profile.md), section 6). Envoi multipart adapté au `fetch` d'Expo SDK 57 (section 5 du même document). **Aucune décision modifiée** : D-009, D-010, D-011, D-012, O-003, O-010, O-014, O-020, O-025, O-028, A6, A7 restent ouvertes et sont consignées comme limitations non bloquantes. |
| 2026-09-29 | 0.2 (Lot 3.F — offres, favoris, candidatures) | Migration `20261001090000000_lot3f_jobs_applications` (`companies`, `company_members`, `job_offers`, `job_offer_skills`, `job_offer_languages`, `candidate_job_favorites`, `applications`, `application_status_history` ; vue `media_storage_references` redéfinie), routes `/v1/candidate/{jobs,favorites,applications}`, écrans mobiles. Médias des candidatures figés ; correction de `CandidateMediaService.discard` (Lot 3.D : un objet encore référencé n'est jamais supprimé). Ajout des décisions ouvertes O-032 à O-037 (règles conservatrices appliquées, aucune décision prise). Favoris d'offres dans une table dédiée plutôt que la table `favorites` générique proposée au cadrage (F.6 n° 32). Aucune décision existante modifiée ; aucune donnée insérée. |
| 2026-09-29 | 0.2 (Lot 4 — espace recruteur et entreprise) | Migration `20261002090000000_lot4_recruiter_company` (fiche entreprise, représentant, logo, statut de vérification ; `recruiter_settings` ; auteur des changements de statut ; `application_notes` ; vue `media_storage_references` redéfinie), routes `/v1/recruiter/*` (entreprise, offres et cycle de vie, candidatures reçues, statuts, notes, fichiers, export CSV), `GET /v1/referentials/sectors`, écrans mobiles de l'espace recruteur. Ajout des décisions ouvertes O-038 à O-041 (O-038 : valeur du plafond des entreprises non vérifiées à fixer par Choof CV) ; mises en œuvre provisoires de O-036 et O-037 documentées. Vérification des entreprises par l'administrateur et invitations : lots dédiés. Aucune décision existante modifiée. |
| 2026-09-30 | 0.2 (Lot 3.H — fil recruteur de découverte) | Migration `20261003090000000_lot3h_recruiter_discovery` (index du fil, `recruiter_candidate_favorites`), routes `/v1/recruiter/candidates` (fil, recherche, filtres, profil, lecture privée, favoris) et `/v1/recruiter/candidate-favorites`, onglet mobile « Talents » (fil vertical plein écran). Visibilité du candidat et publication du CV vidéo appliquées partout ; aucune coordonnée exposée. Ajout des décisions ouvertes O-042 à O-045. Aucun score de pertinence (§8 : lot matching). Aucune décision existante modifiée ; O-038 à O-041 restent ouvertes. |
| 2026-10-01 | 0.2 (Lot 3.I — invitations du recruteur vers le candidat) | Migration `20261004090000000_lot3i_invitations` (`invitations`, `applications.invitation_id`, `recruiter_settings.daily_invitation_limit`), routes `/v1/recruiter/invitations`, `/v1/recruiter/applications/{id}/interview-invitations`, `/v1/recruiter/applications/{id}/info-requests`, `/v1/candidate/invitations` ; écrans mobiles « Mes invitations », « Inviter à postuler », « Invitations envoyées », entretien et demande d'information. Postuler après une invitation : parcours du Lot 3.F, l'invitation est rattachée à la candidature. Entretien en présentiel ou par téléphone seulement (A2 non tranchée) ; aucune coordonnée (A12) ; aucun changement automatique de statut de candidature (O-039). Ajout de la décision ouverte O-046 (valeur provisoire). Aucune décision existante modifiée. |
