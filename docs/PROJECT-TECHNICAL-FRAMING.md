# CHOOF CV — Cadrage technique initial

| Élément | Valeur |
|---|---|
| **Version** | **0.2** |
| **Source fonctionnelle** | **CDC Choof CV v1.0 du 18/09/2026** |
| **Statut** | **Cadrage technique — non définitif** |
| Lot | LOT 00 — Cadrage technique initial (correction v0.2) |
| Date | 23 septembre 2026 |
| Documents liés | [MVP-SCOPE.md](MVP-SCOPE.md) · [TECHNICAL-DECISIONS.md](TECHNICAL-DECISIONS.md) · [DEVELOPMENT-ROADMAP.md](DEVELOPMENT-ROADMAP.md) |

> **Source du CDC actuellement utilisée.** Le fichier de référence est le document Word **`Cahier_des_charges_Choof_CV (1).docx`** (« Document de cadrage 1.0 », 18 septembre 2026, responsable : Hiba Ghiati), situé **hors du dépôt** (Bureau de l'utilisateur), empreinte SHA-256 `b76e4b4e4a773e1cbfaa1b8c25e52e36f86ec9313c07e5daf94d44e3361ad4c4`. Ce fichier n'est **jamais modifié**. Aucun `docs/CDC.md` n'a été créé volontairement, pour éviter une copie potentiellement divergente. Les références « CDC §x » renvoient à la numérotation de ce DOCX. Si une autre version du CDC est fournie, les 4 documents de cadrage doivent être relus.

> **Conventions de traçabilité.**
> - « **Exigence CDC** » = ce que le CDC impose explicitement (avec son §).
> - « **Proposition** » = choix technique du cadrage, **non exigé** par le CDC, soumis à validation écrite (CDC §12.3).
> - Les décisions sont identifiées **D-xxx** (propositions techniques), **O-xxx** (décisions techniques ouvertes) dans [TECHNICAL-DECISIONS.md](TECHNICAL-DECISIONS.md) et **Axx** (arbitrages de périmètre) dans [MVP-SCOPE.md](MVP-SCOPE.md). **Un sujet = un seul identifiant autoritaire** ; ce document ne fait qu'y renvoyer.
> - **Décisions acceptées à ce jour (23/09/2026) : D-001, D-024, D-033, D-035, D-036, D-037.** Toutes les autres sont au mieux « proposées ». L'état de référence est tenu dans [TECHNICAL-DECISIONS.md](TECHNICAL-DECISIONS.md).
> - Aucun prix n'est donné : `TARIF À RELEVER`. Aucune licence n'est présentée comme certaine si elle n'a pas été vérifiée : `LICENCE À VÉRIFIER`.

### Changements v0.1 → v0.2 (résumé)
- Source DOCX explicitée (empreinte) ; pas de `docs/CDC.md`.
- Modèle de données refondu : 53 tables toutes définies et classées ; suppression des doublons (`SavedOffer`, `LiveInvitation`/`InterviewInvitation` fusionnées dans `invitations`, `MessageAttachment`, `LegalDocument`, `Banner`) ; ajout des structures manquantes (visibilité des coordonnées, invitation à postuler, MFA, niveaux de diplôme, communications administratives) ; suppression des champs « futurs » (`sponsored`, sous-titres).
- Authentification, conservation des originaux vidéo et magasin clé-valeur (Redis) deviennent des **décisions ouvertes** avec comparatifs (O-026, O-025, O-027).
- Entretien vidéo privé = **DÉCISION OUVERTE — A2** ; annonces = **conditionnel A1**, sponsorisation payante strictement post-MVP.
- Staging découpé en **minimal / complet / production** ; POC vidéo et live **isolés et avancés** avant le staging complet.
- Exigences CDC oubliées ajoutées : visibilité des coordonnées, invitation à postuler, incident de sécurité, communications administratives, formation admin, reprise par un tiers, critères de recette.

---

## Sommaire

- [A. Vision technique du produit](#a-vision-technique-du-produit)
- [B. Proposition d'architecture](#b-proposition-darchitecture)
- [C. Comparaison des technologies](#c-comparaison-des-technologies)
- [D. Architecture recommandée](#d-architecture-recommandée)
- [E. Structure du monorepo](#e-structure-du-monorepo)
- [F. Modèle de données initial](#f-modèle-de-données-initial)
- [G. Sécurité](#g-sécurité)
- [H. Architecture vidéo](#h-architecture-vidéo)
- [I. Architecture Live / Speed Meeting](#i-architecture-live--speed-meeting)
- [J. Internationalisation](#j-internationalisation)
- [K. Environnements](#k-environnements)
- [L. Tests](#l-tests)
- [M. CI/CD](#m-cicd)
- [N. Observabilité](#n-observabilité)
- [O. Réversibilité](#o-réversibilité)
- [P. Coûts](#p-coûts)
- [Q. Registre des risques](#q-registre-des-risques)

---

## A. Vision technique du produit

### A.1 Résumé

CHOOF CV est une plateforme de recrutement **mobile d'abord** (Android + iOS) fondée sur des **CV vidéo verticaux**, un **fil vidéo** côté recruteur, des **offres d'emploi**, une **messagerie**, et du **direct** (Speed Meetings et recrutements urgents au MVP selon CDC §4 ; entretiens privés selon A2), complétée par une **console d'administration web** (CDC §1, §4, §12.1). L'ergonomie s'inspire de TikTok, mais le produit reste strictement professionnel (CDC §1, §5).

### A.2 Objectifs techniques

1. Livrer un MVP exploitable sur Android et iOS, mesurable et administrable (CDC §1).
2. Maîtriser la chaîne vidéo : capture, upload robuste, traitement, diffusion adaptative, accès contrôlé, modération (CDC §6.3, §12.1).
3. Rendre le direct fiable et économiquement maîtrisé sur réseaux mobiles marocains (CDC §9.3, §9.4).
4. Garantir la sécurité et la conformité : loi 09-08, RGPD si utilisateurs européens (CDC §11).
5. Assurer la réversibilité totale : comptes, code, données, secrets au nom de Choof CV (CDC §2, §12.3, §16).
6. Préparer l'évolution **sans la construire** (CDC §4 colonne « évolution »).
7. Rester simple à exploiter par une petite équipe.

### A.3 Contraintes principales

| Contrainte | Origine | Conséquence technique |
|---|---|---|
| Deux plateformes mobiles, une base maintenable | CDC §12.1 | Framework multiplateforme (C.1) |
| Temps de réponse < 2 s sur écrans courants hors vidéo | CDC §12.2 | Pagination, index, CDN, payloads compacts |
| Connexion mobile moyenne | CDC §5 | Streaming adaptatif, préchargement maîtrisé, audio seul en live |
| Français + arabe (RTL), anglais plus tard | CDC §6.1, §12.2 | i18n dès le socle, styles logiques |
| Matching explicable et non discriminant | CDC §8 | Score déterministe, pondérations versionnées, raisons stockées |
| Tests automatisés + préproduction séparée | CDC §12.2 | Staging isolé, CI obligatoire |
| Aucune dépendance payante ou licence restrictive sans validation écrite | CDC §12.3 | Décision documentée pour chaque service/licence ; inventaire des licences |
| Démonstration au moins toutes les deux semaines | CDC §17.1 | **Staging minimal** tôt (K.2) |

### A.4 Contraintes liées à la vidéo
- Format vertical 9:16, durée cible configurable par l'admin, recommandation 30–90 s ; maximum proposé 90 s « à confirmer » (CDC §6.3, §19).
- Enregistrement in-app et import (CDC §6.3) → formats hétérogènes (HEVC/H.264, 4K, 60 fps, paysage, rotation).
- Compression, contrôle du format, traitement en arrière-plan, miniature, streaming adaptatif, contrôle d'accès (CDC §6.3, §12.1).
- Reprise d'upload interrompu ou message d'erreur clair (CDC §12.2).
- Statuts : brouillon, en cours de traitement, publié, refusé, archivé (CDC §6.3).
- Modération : file, motif de refus, retrait, journal (CDC §10).
- Coût proportionnel aux minutes encodées, stockées, diffusées.
- Visibilité : profil visible / masqué / visible uniquement après candidature (CDC §6.2).

### A.5 Contraintes liées au temps réel
- Messagerie entre utilisateurs autorisés (CDC §9.1).
- Speed Meeting : salle d'attente, ordre de passage, entretien vidéo court, absences, présence, créneaux (CDC §9.4, §12.1).
- Notifications urgentes ciblées avec consentement et portée (CDC §9.4).
- Réseaux mobiles marocains (NAT opérateurs) → SFU + TURN sur TCP/TLS 443.
- Scalabilité horizontale → bus de diffusion partagé (magasin clé-valeur, O-027).

### A.6 Contraintes mobile
- Parc Android hétérogène avec une part d'entrée de gamme — **hypothèse à confirmer par données de marché**.
- Exigences des stores : suppression de compte dans l'app, signalement/blocage pour contenus générés par les utilisateurs, déclarations de confidentialité — **règles des stores à revérifier au moment de la soumission**.
- Uploads longs en arrière-plan.
- Versions minimales imposables par l'admin (CDC §10 « versions minimales »).
- Liste des versions OS supportées à proposer (CDC §12.2) → O-009.

### A.7 Contraintes de sécurité (CDC §11, §8)
- Hachage robuste des mots de passe, vérification des coordonnées, limitation des tentatives.
- Rôles séparés : candidat, recruteur, modérateur, administrateur.
- Chiffrement des communications, stockage privé des médias, liens limités dans le temps.
- Journalisation des actions sensibles, sauvegardes automatiques **testées**.
- Consentement explicite, politique de conservation, export, suppression du compte.
- Procédure documentée pour incident de sécurité, contenu abusif, demande d'exercice des droits.
- Données sensibles exclues du matching (CDC §8).

### A.8 Contraintes de coût
- Postes variables dominants attendus : vidéo, live, SMS (section P).
- Estimation demandée pour 1 000 / 10 000 / 100 000 utilisateurs (CDC §18).
- Principe : unités de facturation prévisibles, plafonds d'usage, alertes budgétaires.

### A.9 Contraintes de réversibilité (CDC §12.3)
- Comptes au nom de Choof CV ou accessibles intégralement à Hiba Ghiati.
- Code, documentation, schémas, identifiants remis au fil de l'eau.
- Procédure d'installation, de déploiement, de sauvegarde et de **reprise par un tiers**.
- Chaque service tiers derrière une interface interne avec alternative identifiée (section O).

---

## B. Proposition d'architecture

> Tout ce qui suit est une **proposition** (non exigée telle quelle par le CDC, qui impose des capacités — CDC §12.1 — et non des technologies).

### B.1 Vue d'ensemble (logique)

```
                 ┌──────────────────────────┐        ┌────────────────────────────┐
                 │  App mobile (iOS/Android)│        │ Console admin (web)         │
                 │  candidat + recruteur    │        │ [+ espace recruteur web: A5]│
                 └──────┬─────────┬─────────┘        └────────────┬───────────────┘
          HTTPS (REST)  │         │ WebSocket (chat, présence)    │ HTTPS (REST)
                        ▼         ▼                                ▼
                 ┌─────────────────────────────────────────────────────────┐
                 │         API applicative (monolithe modulaire)            │
                 └──┬──────────┬─────────────┬──────────────┬──────────────┘
                    │          │             │              │  jobs (file)
            ┌───────▼──┐  ┌────▼────────┐ ┌──▼─────────┐ ┌──▼─────────────────┐
            │PostgreSQL│  │ Magasin clé-│ │ Stockage   │ │ Workers (même code)│
            │(données) │  │ valeur      │ │ objet privé│ │ notifications,     │
            └──────────┘  │ (O-027)     │ │ (documents;│ │ vidéo, rappels,    │
                          │ files, quota│ │ originaux  │ │ exports, purges    │
                          │ présence    │ │ vidéo: O-025)└────────────────────┘
                          └─────────────┘ └────────────┘
   Fournisseurs externes (derrière interfaces internes) :
   ─ Vidéo à la demande (O-003) · Live SFU/TURN (O-004) · Push FCM/APNs
   ─ E-mail (O-006) · SMS (O-005) · [Authentification : O-026] · Erreurs/crashs · Métriques
```

### B.2 Composants

| Composant | Exigence CDC | Proposition |
|---|---|---|
| Application mobile | Android + iOS, base maintenable (§12.1) ; deux univers séparés (§5) | React Native + Expo (TypeScript), une app, deux espaces par rôle — **PROPOSITION — DÉCISION OUVERTE** jusqu'au POC fil vidéo (D-002) |
| Backend / API | API documentée, authentification, règles métier, droits (§12.1) | NestJS, monolithe modulaire, REST + OpenAPI, WebSocket (D-004, D-005) |
| Workers | Traitement en arrière-plan (§6.3), rappels (§9.4) | Même code, processus séparé, file de jobs sur magasin clé-valeur |
| Base de données | Schéma documenté, migrations versionnées, sauvegarde/restauration (§12.1) | PostgreSQL managé (D-006, D-007) |
| Magasin clé-valeur | — (non exigé) | Files, rate limiting, présence, pub/sub — **produit et licence : O-027** |
| Stockage média | Stockage privé, liens limités dans le temps (§11) | Stockage objet compatible S3, buckets privés (D-009). **Originaux vidéo : O-025** |
| Traitement vidéo + streaming | Import, encodage, compression, miniature, streaming adaptatif, contrôle d'accès (§12.1) | Fournisseur spécialisé via `VideoProvider` (D-010) ; fournisseur précis O-003 |
| Temps réel / live | Entretiens vidéo, Speed Meetings, salles d'attente, présence, créneaux (§12.1) | SFU WebRTC via `LiveProvider` ; LiveKit proposé (D-013, **O-004**) ; orchestration métier dans l'API |
| Messagerie | §9.1 | API + PostgreSQL + WebSocket ; push hors ligne |
| Notifications | Push mobile et messages transactionnels (§12.1, §9.2) | FCM + APNs (D-015) ; e-mail O-006 ; SMS O-005 |
| Authentification | Accès sécurisé, hachage robuste, vérification, limitation (§11) | **O-026** : interne (A) ou fournisseur spécialisé (B) — aucune option retenue |
| Administration | Console responsive (§12.1), modules §10 | App web React + Vite séparée (D-020) |
| Espace recruteur web | « Recommandé » (§12.1), « à arbitrer » (§19) | **A5** |
| Recherche | Indexation profils, offres, compétences, filtres (§12.1) | PostgreSQL au MVP via module `search` remplaçable (D-018) |
| Mesure | Événements analytiques, erreurs, performance, conversion (§12.1) | Événements pseudonymisés en base (D-027) ; Sentry proposé (D-026) |
| CI/CD | Tests automatisés, préproduction séparée (§12.2) | GitHub Actions (D-024), conteneurs, IaC (D-025) |

### B.3 Flux principaux (résumé)
1. **Inscription** : mobile → API → code de vérification (SMS ou e-mail) → consentements versionnés → rôle (mécanisme selon O-026 / O-008).
2. **CV vidéo** : mobile → API (brouillon + session d'upload) → upload reprenable vers le point d'ingestion (fournisseur ou stockage Choof CV selon O-025) → traitement → webhook signé → modération (moment selon A7) → publication.
3. **Fil recruteur** : API filtre (visibilité + filtres + score + anti-répétition) → métadonnées + jetons de lecture courts → lecteur HLS.
4. **Candidature / invitation** : candidature ou invitation (à postuler, entretien, demande d'information, Speed Meeting) → statut + historique → conversation → notification.
5. **Speed Meeting** : création → ciblage → notification urgente (consentement) → invitations/inscriptions/créneaux → rappels → salle d'attente → salle vidéo 1:1 éphémère → décisions.

---

## C. Comparaison des technologies

Critères : adéquation au CDC, maturité, disponibilité des compétences (reprise par un tiers — CDC §20), coût total, réversibilité, sécurité, licence (CDC §12.3), performance vidéo/temps réel.

> **Licences.** Les licences citées ci-dessous sont indicatives, issues de la connaissance du rédacteur au moment du cadrage. **Toutes sont `LICENCE À VÉRIFIER`** par un inventaire automatisé et une lecture des textes au LOT 01 (et à chaque ajout de dépendance) avant validation écrite.

### C.1 Application mobile

| Option | Points forts | Points faibles | Verdict proposé |
|---|---|---|---|
| **React Native + Expo** (TypeScript) | Une base iOS/Android ; même langage que l'API/admin ; briques vidéo/caméra (`expo-video`, `react-native-vision-camera`) ; SDK WebRTC/LiveKit ; RTL via `I18nManager` ; builds possibles sans service payant | Performance du fil vidéo à démontrer ; modules natifs tiers ; bascule RTL = redémarrage ; **intégration dans un monorepo pnpm délicate** (résolution des dépendances par Metro — configuration à valider au LOT 01) | **Proposée, sous réserve du POC fil vidéo** |
| Flutter (Dart) | Rendu performant et homogène ; vidéo ; RTL | Pas de partage de types avec un backend TS ; vivier local à évaluer | Alternative crédible (plan B si POC négatif) |
| Natif Kotlin + Swift | Performance maximale | Deux bases de code ; coût/délais nettement supérieurs | Écarté pour le MVP |
| Capacitor / Ionic | Réutilisation web | Fil vidéo plein écran, caméra, WebRTC moins fiables | Écarté |
| Kotlin Multiplatform | Logique partagée | Maturité iOS UI, vivier restreint | Écarté pour le MVP |

### C.2 Backend / API

| Option | Points forts | Points faibles | Verdict proposé |
|---|---|---|---|
| **NestJS** (TypeScript) | Structure modulaire imposée, guards pour RBAC, OpenAPI, WebSocket, même langage que le front | Plus verbeux qu'Express | **Proposée** |
| Fastify / Express nu | Léger | Structure à inventer, reprise plus difficile | Écarté |
| Django (Python) | Admin, ORM, sécurité mature | Deux langages ; temps réel moins naturel | Alternative crédible |
| Laravel (PHP) | Productif, vivier important | Deux langages ; temps réel via services additionnels | Alternative crédible |
| Go | Performance | Productivité CRUD, vivier | Écarté pour le MVP |
| BaaS (Firebase, Supabase) | Démarrage rapide | Logique métier complexe mal adaptée ; dépendance | Écarté comme cœur |

Forme proposée : **monolithe modulaire** (API + worker dans une même base de code), modules aux frontières nettes.

### C.3 Base de données

| Option | Points forts | Points faibles | Verdict proposé |
|---|---|---|---|
| **PostgreSQL** | Relationnel, contraintes, transactions, JSONB, FTS, `pg_trgm`, `unaccent` ; offres managées nombreuses → réversible | Recherche multilingue moins riche qu'un moteur dédié | **Proposée** |
| MySQL / MariaDB | Mature | Moins d'index/extensions utiles | Alternative |
| MongoDB | Schéma souple | Domaine relationnel fort | Écarté |
| Firestore / DynamoDB | Scalabilité managée | Filtres combinés limités ; lock-in | Écarté |

ORM / migrations : **O-002** (Prisma, Drizzle ou TypeORM) — critère principal : migrations SQL versionnées et relisibles dans le dépôt.

#### C.3.1 Magasin clé-valeur (Redis / Valkey / service managé) — **O-027**

**Usage technique** (non exigé par le CDC ; support de capacités exigées) : file de jobs (rappels §9.4, traitement §6.3, notifications §9.2), rate limiting (§11 « limitation des tentatives »), présence et salle d'attente (§9.4), diffusion WebSocket multi-instances, cache ponctuel. **Aucune donnée qui ne soit reconstructible** n'y est stockée (la vérité est dans PostgreSQL).

| Critère | Redis (distribution officielle) | Valkey (fork communautaire) | Service managé compatible (offre d'un hébergeur) |
|---|---|---|---|
| Licence (vérifiée le 25/09/2026) | **Redis 8.x** (8.10.2, 17/09/2026) : au choix **RSALv2, SSPLv1 ou AGPLv3** (`LICENSE.txt` à l'étiquette `8.10.2`, `redis.io/legal/licenses`) — aucune n'est autorisée par D-035 (SSPL et AGPL y sont citées comme soumises à validation écrite ; RSALv2 et SSPLv1 ne sont pas des licences open source selon l'éditeur). **Redis 7.4.x** : RSALv2 ou SSPLv1. **Redis ≤ 7.2.x** (7.2.16, 17/08/2026) : **BSD-3-Clause** (`COPYING` à l'étiquette `7.2.16`), mais branche maintenue seulement « jusqu'à la fin du support de 7.4 » (`SECURITY.md`, date non publiée) | **BSD-3-Clause** (`COPYING` à l'étiquette `9.1.2` : `SPDX-License-Identifier: BSD-3-Clause`), autorisée par D-035 ; dépôt `valkey-io/valkey` actif, gouvernance par un comité technique des mainteneurs (`GOVERNANCE.md`) | Conditions contractuelles du fournisseur ; moteur sous-jacent (Redis ou Valkey) et version à identifier — **LICENCE À VÉRIFIER** |
| Usage technique | Complet (référence historique des bibliothèques de files) ; BullMQ (MIT) refuse une version antérieure à 5.0.0, recommande 6.2.0 ou plus récent et exige `maxmemory-policy noeviction` (documentation « Going to production » ; avertissement au démarrage sinon) | Protocole compatible ; BullMQ détecte Valkey (`valkey_version`), propose un adaptateur Valkey Glide et sa CI teste Node avec **Valkey 8** (`valkey/valkey:8-alpine3.20`, job exécuté seulement si le code Node ou Lua change) ; **Valkey 9.x non testé par BullMQ — À VÉRIFIER** ; seul Dragonfly figure dans la section « fournisseurs testés » de la documentation BullMQ (AWS MemoryDB et ElastiCache y sont des guides d'hébergement) | Selon moteur et version ; fonctionnalités parfois restreintes (commandes, modules) à vérifier |
| Support et image locale (D-043, D-044) | Image officielle Docker `docker.io/library/redis` (Docker Official Images, Dockerfiles `redis/docker-library-redis`), attestations SLSA et SBOM ; ex. `7.2.16-alpine3.21` : `linux/amd64` `sha256:84bab713067f5494d94c24e99ae3fa3ae2388c037152edcbcf301f7cfaeb3048` | Version stable **9.1.2** (01/09/2026) ; support publié : 9.1 maintenue jusqu'au 19/05/2029, correctifs de sécurité jusqu'au 19/05/2031 (`valkey.io/topics/releases`). Pas d'image dans le programme Docker Official Images ; image du projet `docker.io/valkey/valkey` (dépôt `valkey-io/valkey-container`, référencée par `valkey.io/download`), copie sur `ghcr.io/valkey-io/valkey` avec la même empreinte ; **aucune attestation de build** (`provenance: false` dans l'action de build du projet) ; les étiquettes stables sont republiées lors d'une mise à jour de version ou d'une reconstruction manuelle (« CVE rebuild » ; image 9.1.2 actuelle construite le 21/09/2026), seules les images `unstable` étant reconstruites chaque nuit (épinglage par empreinte indispensable). `9.1.2-alpine3.24` : index `sha256:48332870af354a799964c0012ae1194a0bf2bf894eb508f945810596dc2d8d11`, `linux/amd64` `sha256:3b83b0b6a598bb390c8186a408a69949772f439548a81c5ea0ab7ccf102c248d` ; `9.1.2` (Debian trixie) : index `sha256:418652cfb58ef879d4978c33553735d7147016032d5aefaa14c828e611eb9dfd`, `linux/amd64` `sha256:ac9c858b86dc81f3482d53a9d854547379a5f41e012500f839ab257c399063e0` | — |
| Coût potentiel | Auto-hébergé : serveur + exploitation ; offres commerciales `TARIF À RELEVER` | Auto-hébergé : serveur + exploitation | Facturation par mémoire/instance/HA — `TARIF À RELEVER` |
| Maintenance | Mises à jour, sauvegarde non critique, supervision | Idem | Déléguée à l'hébergeur |
| Réversibilité | Protocole standard ; bascule vers Valkey ou managé a priori simple (à tester) | Idem | Élevée si protocole standard et aucune fonction propriétaire utilisée |

Critère retenu : un moteur dont la licence est validée par écrit, utilisé **uniquement via le protocole standard** (aucune fonctionnalité propriétaire), afin de pouvoir changer de moteur sans modification de code.

**Choix local accepté (O-027, 25/09/2026) : Valkey 9.1.x**, pour le magasin clé-valeur du **développement local uniquement** — seule option à la fois sous licence autorisée par D-035 (BSD-3-Clause), maintenue sur une branche courante et distribuée sous forme d'image publiée par le projet sur les registres de D-044. Conditions (détail : TECHNICAL-DECISIONS, section 4 septies) : protocole Redis standard ; image `docker.io/valkey/valkey`, secours `ghcr.io/valkey-io/valkey` ; version exacte et empreinte confirmées à l'installation ; `maxmemory-policy noeviction` imposé explicitement ; utilisateur non root ; accès `127.0.0.1` uniquement ; persistance décidée au LOT 09. **Installation au LOT 09** (DEVELOPMENT-ROADMAP), aucune installation avant. **Risques acceptés**, avec validation supplémentaire au LOT 09 : BullMQ ne teste dans sa CI que Valkey 8 (Valkey 9.x vérifié techniquement — commandes, bibliothèques Lua, détection de version — mais officiellement non testé) ; l'image Valkey n'a ni signature ni attestation de build (provenance vérifiée par le Dockerfile, l'empreinte de l'archive source et le dépôt de publication). **Écartés** : Redis 8.x et 7.4.x (licences hors D-035 ; nécessiteraient une nouvelle décision de licence), Redis 7.2.x (BSD-3-Clause mais branche ancienne, fin de support non datée), Dragonfly (BUSL-1.1, hors D-035), KeyDB (aucune version depuis le 30/10/2023), Garnet (MIT, Microsoft ; implémentation .NET partielle des commandes, non listée par BullMQ, images publiées sur GHCR uniquement). **Ce choix ne vaut pas pour la production** : le magasin clé-valeur de production (auto-hébergé ou service managé, colonne de droite du tableau) reste à décider séparément, ultérieurement.

### C.4 Vidéo : fournisseur spécialisé vs stockage objet + traitement maison

| Option | Points forts | Points faibles |
|---|---|---|
| **A. Fournisseur vidéo spécialisé** (ex. Mux, Cloudflare Stream, Bunny Stream, api.video) | Upload reprenable, transcodage, HLS adaptatif, miniatures, CDN, lecture signée, webhooks prêts à l'emploi ; délai court | Coût unitaire (`TARIF À RELEVER`) ; dépendance fonctionnelle |
| B. Stockage objet + FFmpeg maison + CDN | Contrôle total ; coût marginal potentiellement inférieur à grande échelle | Charge d'ingénierie et d'exploitation importante ; risque MVP |
| C. Services vidéo d'hyperscaler | Industriel | Assemblage complexe ; lock-in cloud |

**Proposition** : option A derrière l'interface `VideoProvider` (D-010). Fournisseur précis : **O-003** après POC (LOT 06 de la roadmap). La **licence** FFmpeg (si utilisé en option B ou pour des outils internes) est à vérifier (LGPL/GPL selon compilation — **LICENCE À VÉRIFIER**).

#### C.4.1 Conservation des vidéos originales — **O-025 (décision ouverte)**

Contexte CDC : aucune exigence explicite sur les originaux. Exigences applicables : réversibilité et données transférables (§12.3), stockage privé (§11), suppression du compte traçable (§11, §15), conformité 09-08 (§11), maîtrise du coût vidéo (§18).

| Critère | A. Originaux chez Choof CV (stockage objet propre) | B. Originaux chez le fournisseur vidéo + mécanisme d'export/récupération | C. Hybride |
|---|---|---|---|
| Description | Upload vers le bucket Choof CV (ou copie après upload) ; le fournisseur ingère depuis ce bucket | Le fournisseur conserve l'original (ou un master) ; Choof CV s'appuie sur son API d'export en cas de migration | Variantes : (C1) original chez Choof CV **pendant une durée limitée** (ex. jusqu'à modération) puis supprimé ; (C2) original chez le fournisseur **et** export périodique ou à la demande vers Choof CV ; (C3) original chez Choof CV uniquement pour les vidéos publiées |
| Coût | Stockage payé en double (bucket + fournisseur) ; egress éventuel à l'ingestion — `TARIF À RELEVER` | Pas de double stockage ; export éventuellement facturé — `TARIF À RELEVER` | Intermédiaire, selon la variante |
| Réversibilité | Maximale : ré-ingestion possible chez tout fournisseur | Dépend de l'existence, de la qualité (original vs rendu transcodé) et du coût de l'export — **capacité à vérifier par fournisseur au POC** | Bonne si l'export est testé régulièrement (C2) ou si le bucket reste la source (C3) |
| Suppression | Deux emplacements à purger ; réconciliation nécessaire | Un seul emplacement ; dépend de l'API de suppression du fournisseur | Deux emplacements, fenêtre réduite (C1) |
| Sécurité | Surface supplémentaire (bucket d'originaux) ; accès applicatif restreint | Surface chez un tiers ; dépend des contrôles du fournisseur | Selon variante |
| Conformité (09-08) | Données dans la région de l'hébergeur Choof CV | Données dans la région du fournisseur — **transfert à analyser** | Deux régions potentielles à analyser |
| Complexité | Pipeline d'ingestion + cycle de vie du bucket | Faible au quotidien ; procédure d'export à écrire et tester | La plus élevée à concevoir |
| Transfert de données | Choof CV → fournisseur (ingestion) | Mobile → fournisseur directement | Mobile → l'un puis l'autre |

**Aucune option retenue.** Informations nécessaires : capacités d'export des originaux de chaque fournisseur (POC LOT 06), tarifs relevés, avis juridique sur la localisation (O-001), politique de conservation (O-014).

### C.5 Fournisseur WebRTC / live — **O-004**

| Option | Points forts | Points faibles | Verdict proposé |
|---|---|---|---|
| **LiveKit** (serveur open source — licence Apache-2.0 selon le projet, **LICENCE À VÉRIFIER** ; offre cloud managée payante) | SFU, SDK React Native, jetons par salle, webhooks, simulcast, TURN ; même API en cloud ou auto-hébergé | Auto-hébergement exigeant ; qualité au Maroc à mesurer | **Proposée, sous réserve du POC réseau** (D-013) |
| Agora | Réseau étendu, bonne tenue sur réseaux faibles | Propriétaire, pas d'auto-hébergement | Alternative à comparer au POC |
| Daily | API simple | Propriétaire | Alternative |
| Twilio Video | Documentation | Pérennité du produit à revérifier ; propriétaire | Non prioritaire |
| Jitsi auto-hébergé | Open source (**LICENCE À VÉRIFIER**) | Intégration mobile plus lourde | Alternative de sortie |
| mediasoup / Pion sur mesure | Contrôle total | Très coûteux | Écarté |

Le fournisseur ne gère que le transport média ; créneaux, file, présence métier, absences et décisions vivent dans l'API (interface `LiveProvider`). Le POC live (LOT 07) peut commencer **sans compte payant** avec un serveur LiveKit local ou de test, puis comparer une offre managée après accord.

### C.6 Notifications push

| Option | Points forts | Points faibles | Verdict proposé |
|---|---|---|---|
| **FCM HTTP v1 + APNs, jetons natifs** | Standard, projet au nom de Choof CV, coût direct généralement nul (**à confirmer**) | Ciblage/planification à écrire | **Proposée** (D-015) |
| Expo Push Service | Simple | Intermédiaire ; jetons moins portables | Prototype seulement |
| OneSignal et services marketing | Segmentation prête | Données chez un tiers ; coût | Écarté au MVP |

### C.7 Authentification — **O-026 (décision ouverte)**

Exigences CDC : inscription par téléphone **ou** e-mail avec **vérification par code** (§6.1) ; « accès sécurisé, mots de passe chiffrés par hachage robuste, vérification des coordonnées et limitation des tentatives » (§11) ; rôles et permissions séparés (§11) ; récupération (§9.2 « récupération ») ; données au nom de Choof CV (§12.3) ; aucune dépendance payante sans validation écrite (§12.3).

- **Option A — Authentification développée en interne** (dans l'API) : hachage type Argon2id, jetons d'accès courts + jetons de rafraîchissement rotatifs, codes de vérification générés et vérifiés par l'API, envoi via les fournisseurs SMS/e-mail.
- **Option B — Fournisseur d'authentification spécialisé** : B1 service SaaS (ex. Auth0, Firebase Authentication / Identity Platform, AWS Cognito, Supabase Auth) ; B2 solution open source auto-hébergée (ex. Keycloak, **LICENCE À VÉRIFIER**).

| Critère | A. Interne | B. Fournisseur spécialisé |
|---|---|---|
| Sécurité | Contrôle total mais **responsabilité totale** : implémentation à faire correctement (bibliothèques éprouvées, tests, revue, pentest) | Fonctions éprouvées (détection d'anomalies, MFA, protection force brute selon offre) ; configuration à maîtriser ; surface d'intégration à sécuriser |
| Coût | Pas de licence ; coût de développement et de maintenance ; SMS/e-mail à part (`TARIF À RELEVER`) | B1 : facturation typiquement par utilisateur actif et/ou par SMS — `TARIF À RELEVER` ; B2 : serveurs + exploitation |
| Maintenance | Correctifs de sécurité et évolutions à notre charge | B1 : déléguée (mais changements d'API du fournisseur) ; B2 : exploitation et mises à jour lourdes |
| Récupération de compte | À concevoir (OTP sur coordonnée vérifiée) | Flux fournis ; personnalisation FR/AR et canaux à vérifier |
| Téléphone / e-mail | Les deux, selon nos règles | Support du login par téléphone **variable selon le fournisseur** — à vérifier |
| Codes de vérification | Générés et vérifiés par nous ; fournisseur SMS au choix (O-005) | Souvent intégrés (SMS du fournisseur ou connecteur) ; délivrabilité Maroc et coût à vérifier |
| Dépendance fournisseur | Aucune pour l'identité (seulement SMS/e-mail) | B1 : forte (identités, sessions, SDK mobile) ; B2 : faible (open source) |
| Réversibilité | Maximale (identités et hachages dans notre base) | B1 : **export des hachages de mots de passe variable selon fournisseur** — à vérifier ; sinon réinitialisation forcée lors d'une migration ; B2 : bonne |
| Conformité (09-08 / RGPD) | Données dans l'hébergement Choof CV | B1 : données d'identité dans la région du fournisseur → **transfert à analyser** ; B2 : dans l'hébergement Choof CV |

**Aucune option déclarée gagnante.** Informations nécessaires : avis juridique (O-001), relevé des tarifs et des capacités téléphone/export des fournisseurs, appétence de Choof CV pour la maintenance sécurité interne, budget pentest (O-024). La décision O-026 est **bloquante pour le lot Authentification** (pas pour le socle).

Sujets liés mais distincts : **mode de connexion** (mot de passe vs code à chaque connexion) = **O-008** ; **MFA des comptes d'administration** = D-017 (proposition).

### C.8 Recherche / indexation

| Option | Points forts | Points faibles | Verdict proposé |
|---|---|---|---|
| **PostgreSQL** (index, `tsvector`, `pg_trgm`, `unaccent`) | Aucun composant de plus ; filtres CDC §7.3 majoritairement structurés | Pertinence textuelle multilingue limitée ; arabe à valider | **Proposée au MVP** (D-018) |
| Meilisearch | Tolérance aux fautes, facettes | Composant à synchroniser ; **LICENCE À VÉRIFIER** (certaines fonctionnalités) | Évolution candidate |
| Typesense | Rapide, facettes | Synchronisation ; **LICENCE À VÉRIFIER** | Évolution candidate |
| OpenSearch / Elasticsearch | Analyseurs arabes | Lourd | Écarté au MVP |
| Algolia | Produit hébergé | Coût (`TARIF À RELEVER`), lock-in | Écarté |

### C.9 E-mail et SMS

| Besoin | Options | Critères | Décision |
|---|---|---|---|
| E-mail transactionnel | Amazon SES, Brevo, Postmark, Mailjet, Resend… | Domaine d'envoi Choof CV (SPF/DKIM/DMARC), rebonds, région, `TARIF À RELEVER` | O-006 |
| SMS / codes | Agrégateurs internationaux ou marocains | Délivrabilité vers Maroc Telecom / Orange / inwi, enregistrement de l'identifiant expéditeur, anti-fraude, `TARIF À RELEVER` | O-005 |

Interfaces `EmailProvider` / `SmsProvider` ; en local, test et staging minimal : pilotes « journal » (aucun envoi réel).

### C.10 Hébergement — **O-001**

| Option | Points forts | Points faibles |
|---|---|---|
| Hyperscaler en région UE proche (AWS, GCP, Azure) | Services managés complets | Complexité ; lock-in sur services propriétaires |
| Cloud européen (Scaleway, OVHcloud…) | Offre managée suffisante, simplicité | Catalogue plus restreint ; qualité à vérifier |
| Hébergeur au Maroc | Données sur le territoire | Maturité des services managés à auditer |
| PaaS (Render, Railway, Fly.io…) | Mise en place rapide | Régions, conformité, coût à l'échelle à vérifier |

Proposition : architecture conteneurisée et agnostique (D-025). **Choix de l'hébergeur de production après avis juridique 09-08 / CNDP.** Le **staging minimal** peut être hébergé provisoirement (O-029) puisqu'il ne contient **aucune donnée personnelle réelle** (K.2).

### C.11 Outillage (propositions)

| Sujet | Proposition | Alternatives | Licence |
|---|---|---|---|
| Monorepo | pnpm workspaces + Turborepo (D-001) | Nx, npm workspaces | pnpm : MIT ; Turborepo : MIT (vérifiées au LOT 01, voir `docs/LICENSE-INVENTORY.md`) |
| Validation / contrats | Zod + OpenAPI (retenu au LOT 03 : Zod 4, schémas OpenAPI issus de Zod, `@nestjs/swagger`) | class-validator | Zod : MIT ; `@nestjs/swagger` : MIT, dépendance `argparse` en Python-2.0 (D-047) — vérifiées au LOT 03 |
| Client API | Client généré + TanStack Query | Appels manuels | LICENCE À VÉRIFIER |
| Admin web | React + Vite (D-020) | Next.js, React-Admin | LICENCE À VÉRIFIER |
| i18n | i18next (D-021) | FormatJS | LICENCE À VÉRIFIER |
| E2E mobile / web | Maestro / Playwright (D-028) | Detox / Cypress | LICENCE À VÉRIFIER |
| Erreurs / crashs | Sentry (D-026) — service payant ; la version auto-hébergeable est sous une licence source-available selon l'éditeur | Bugsnag, Crashlytics | LICENCE À VÉRIFIER |
| Métriques / logs | OpenTelemetry + stack compatible | Datadog (`TARIF À RELEVER`) | LICENCE À VÉRIFIER |
| Stockage objet local (développement uniquement ; la production relève de D-009) | SeaweedFS (D-041) | VersityGW | SeaweedFS : Apache-2.0 ; VersityGW : Apache-2.0 (vérifiées le 23/09/2026) |
| E-mail local | Mailpit (D-042) | smtp4dev | Mailpit : MIT ; smtp4dev : BSD-3-Clause (vérifiées le 23/09/2026) |

---

## D. Architecture recommandée

### D.1 Synthèse (propositions, sauf statut « acceptée » indiqué — état de référence : TECHNICAL-DECISIONS.md)

| Couche | Proposition | Statut |
|---|---|---|
| Mobile | React Native + Expo (TS), `expo-video`, capture (O-022), SDK live, i18next, TanStack Query | D-002 — PROPOSITION — DÉCISION OUVERTE (POC LOT 05) |
| Admin web | React + Vite | D-020 — proposée |
| Espace recruteur web | — | A5 — arbitrage ouvert |
| API | NestJS, monolithe modulaire, REST + OpenAPI, WebSocket | D-004, D-005 — acceptées le 25/09/2026 (LOT 03 ; WebSocket et client généré : lots ultérieurs) |
| Workers | Même code, processus séparé, file de jobs | D-004 — acceptée (point d'entrée worker au LOT 03 ; file de jobs : LOT 09, O-027) |
| Données | PostgreSQL managé (PITR), migrations SQL | D-006, D-007 — proposées ; ORM O-002 |
| Magasin clé-valeur | Protocole Redis standard | O-027 — acceptée pour le local (Valkey 9.1.x, installation au LOT 09) ; production : à décider |
| Médias non vidéo | Stockage objet S3 privé + URLs présignées | D-009 — proposée |
| Vidéo | Fournisseur spécialisé via `VideoProvider` | D-010 — proposée ; fournisseur O-003 ; originaux O-025 |
| Live | SFU via `LiveProvider`, LiveKit proposé | D-013 — PROPOSITION — DÉCISION OUVERTE (O-004) |
| Authentification | Interne ou fournisseur | O-026 — ouverte |
| Push | FCM + APNs | D-015 — proposée |
| E-mail / SMS | Interfaces internes | O-006 / O-005 — ouvertes |
| Recherche | PostgreSQL via module `search` | D-018 — proposée |
| Observabilité | Sentry + logs JSON + OpenTelemetry | D-026 — logs JSON acceptés (LOT 03) ; Sentry et OpenTelemetry proposés (payant) |
| CI/CD | GitHub Actions, conteneurs, IaC | D-024 — acceptée (23/09/2026) ; D-025 — proposée |

### D.2 Correspondance avec le CDC

| Exigence CDC | Réponse proposée |
|---|---|
| §12.1 Android et iOS, base maintenable | Une base React Native TypeScript (sous réserve POC) |
| §12.1 API documentée, droits | OpenAPI généré + contrôle d'accès centralisé |
| §12.1 Schéma documenté, migrations, sauvegarde/restauration | PostgreSQL + migrations versionnées + PITR + restauration testée (§15) |
| §12.1 Vidéo (import, encodage, compression, miniature, streaming adaptatif, contrôle d'accès) | Fournisseur spécialisé + règles de visibilité appliquées par l'API |
| §12.1 Recherche | Index PostgreSQL + référentiels normalisés |
| §12.1 Temps réel | SFU pour le média ; WebSocket + magasin clé-valeur pour la présence ; machine à états métier ; jobs planifiés |
| §12.1 Notifications | Push FCM/APNs + e-mail/SMS transactionnels |
| §12.1 Mesure | Événements pseudonymisés + erreurs/crashs + métriques |
| §12.2 < 2 s, réseau moyen | CDN vidéo, HLS adaptatif, pagination, index |
| §12.2 Reprise d'upload | Upload reprenable (tus/multipart) |
| §12.2 FR/AR + RTL | i18next + styles logiques |
| §12.2 Préproduction séparée | Staging minimal puis complet, isolés de la production |
| §12.3 Réversibilité | Comptes Choof CV, interfaces fournisseurs, IaC, runbooks, reprise par un tiers testée |
| §8 Matching explicable | Fonction pure, pondérations versionnées, raisons persistées |
| §11 Sécurité | Section G |

### D.3 Découpage modulaire de l'API (cible)

| Module | Responsabilités | Périmètre |
|---|---|---|
| `identity` | Comptes, identifiants, vérification, sessions, appareils (implémentation selon O-026) | MVP |
| `consent` | Textes légaux versionnés, consentements, préférences de notification | MVP |
| `access` | Rôles, permissions, politiques d'accès (profil, coordonnées, vidéo) | MVP |
| `candidates` | Profil, expériences, formations, compétences, langues, disponibilité, visibilité profil et coordonnées | MVP |
| `media` | Stockage objet, URLs présignées | MVP |
| `videos` | CV vidéo, upload, webhooks, statuts, jetons de lecture | MVP |
| `companies` | Entreprises, représentant, vérification | MVP |
| `jobs` | Offres, critères | MVP |
| `applications` | Candidatures, historique, notes, export | MVP |
| `invitations` | Invitations à postuler, à un entretien, demandes d'information, invitations Speed Meeting | MVP |
| `matching` | Score, pondérations, raisons | MVP |
| `search` | Recherche, filtres, fil, anti-répétition | MVP |
| `favorites` | Favoris profils/offres | MVP |
| `messaging` | Conversations, messages, blocages, anti-spam | MVP |
| `live` | Speed Meetings, créneaux, inscriptions, salle d'attente, salles vidéo, décisions | MVP (entretien privé : **conditionnel A2**) |
| `notifications` | In-app, push, e-mail, SMS, gabarits, planification | MVP |
| `moderation` | Signalements, file, décisions, sanctions | MVP |
| `referentials` | Métiers, secteurs, régions, villes, compétences, langues, contrats, niveaux de diplôme | MVP |
| `content` | FAQ, règles, aide, textes légaux, **communications administratives** (bannières, notifications) | MVP |
| `settings` | Paramètres admin | MVP |
| `analytics` | Événements pseudonymisés, agrégats | MVP |
| `audit` | Journal des actions sensibles | MVP |
| `privacy` | Export, suppression, conservation | MVP |
| `announcements` | Annonces professionnelles non payantes | **Conditionnel A1** — non créé sans validation |

---

## E. Structure du monorepo

> D-001 (non exigée par le CDC) — acceptée le 23/09/2026.

```
choof-cv/
├── apps/
│   ├── mobile/                 # React Native + Expo (candidat + recruteur)
│   │   └── .maestro/           # parcours E2E mobiles
│   ├── api/                    # NestJS : entrée HTTP/WS + entrée worker
│   │   ├── src/modules/…       # un dossier par module (D.3)
│   │   ├── src/providers/…     # adaptateurs fournisseurs
│   │   ├── <orm>/              # schéma + migrations SQL versionnées (outil : O-002)
│   │   └── test/
│   ├── admin/                  # console d'administration
│   └── recruiter-web/          # NON CRÉÉ — seulement si A5 validé
├── packages/
│   ├── contracts/              # schémas, DTO, énumérations partagées
│   ├── api-client/             # client généré depuis l'OpenAPI
│   ├── i18n/                   # catalogues FR/AR, utilitaires RTL
│   ├── matching/               # fonction de score pure
│   ├── config/                 # tsconfig, ESLint, Prettier
│   └── test-utils/             # fabriques de données de TEST uniquement
├── infra/
│   ├── docker/                 # environnement local
│   ├── terraform/              # IaC (vide tant que l'hébergeur n'est pas validé)
│   └── runbooks/               # installation, déploiement, sauvegarde, restauration, incident, droits, reprise
├── tests/
│   ├── e2e/  · load/  · fixtures/video/
├── docs/
│   ├── adr/  · poc/            # rapports des POC (mesures, recommandations)
│   └── *.md
├── .github/workflows/
└── package.json · pnpm-workspace.yaml · turbo.json · README.md
```

- **POC** : code des POC dans des **branches `poc/*`** du dépôt Choof CV, **jamais fusionnées** dans `apps/` ; seuls les rapports vont dans `docs/poc/`.
- Pas de `packages/ui` partagé mobile/web au départ.
- Point de vigilance LOT 01 : compatibilité React Native / Metro avec les liens de dépendances pnpm (configuration à valider).

---

## F. Modèle de données initial

> **Description conceptuelle — aucune migration n'est créée.** Conventions proposées : UUID, horodatages UTC, énumérations en texte contrôlé, noms de tables au pluriel `snake_case`, **[PII]** = donnée personnelle. Les tables sont créées **lot par lot**, uniquement quand un lot en a besoin.

### F.0 Classement et principes

**Classement :**
- **MVP obligatoire** : table portant directement une fonctionnalité ou un objet exigé par le CDC au MVP.
- **MVP support** : table techniquement nécessaire pour réaliser une exigence MVP du CDC, sans correspondre à un objet nommé par le CDC.
- **MVP conditionnel (Ax / O-xxx)** : table créée seulement si l'arbitrage ou la décision indiqué(e) est validé(e).
- **Post-MVP** / **Extension future** : **aucune table n'est modélisée** dans ces catégories ; les besoins correspondants sont listés en F.9 pour mémoire.

**Règle** : aucune table ni aucun champ n'est ajouté « parce qu'il pourrait servir plus tard ».

### F.1 Inventaire (53 tables)

| # | Table | Classement | Source CDC | Condition |
|---|---|---|---|---|
| 1 | `users` | MVP obligatoire | §6.1, §7.1, §11, §13 | Forme selon O-026 |
| 2 | `verification_codes` | MVP obligatoire | §6.1, §11 | Non créée si O-026 = B et codes gérés par le fournisseur |
| 3 | `sessions` | MVP support | §11 | Non créée si O-026 = B |
| 4 | `devices` | MVP support | §9.2 (push), §10 (versions minimales) | — |
| 5 | `mfa_factors` | MVP support | §11 (accès sécurisé) | Si D-017 validée **et** O-026 = A |
| 6 | `legal_document_versions` | MVP obligatoire | §6.1, §10 (textes légaux) | — |
| 7 | `user_consents` | MVP obligatoire | §6.1, §11, §15 | — |
| 8 | `notification_preferences` | MVP obligatoire | §5, §9.4 | — |
| 9 | `occupations` | MVP obligatoire | §10 (référentiels), §7.3 | — |
| 10 | `sectors` | MVP obligatoire | §10, §7.1, §7.3 | — |
| 11 | `regions` | MVP obligatoire | §7.3 (région) | — |
| 12 | `cities` | MVP obligatoire | §10, §6.2, §7.3 | — |
| 13 | `skills` | MVP obligatoire | §10, §6.2 | — |
| 14 | `languages` | MVP obligatoire | §10, §6.2 | — |
| 15 | `contract_types` | MVP obligatoire | §10, §7.3 | — |
| 16 | `education_levels` | MVP support | §6.2, §7.3 (filtre diplôme) | — |
| 17 | `candidate_profiles` | MVP obligatoire | §6.2, §13 | — |
| 18 | `candidate_experiences` | MVP obligatoire | §6.2 | — |
| 19 | `candidate_educations` | MVP obligatoire | §6.2 | — |
| 20 | `candidate_skills` | MVP obligatoire | §6.2 | — |
| 21 | `candidate_languages` | MVP obligatoire | §6.2 | — |
| 22 | `video_cvs` | MVP obligatoire | §6.3, §13 | — |
| 23 | `media_assets` | MVP support | §6.2 (photo, CV PDF), §7.1 (logo), §9.1 (pièces jointes) | — |
| 24 | `companies` | MVP obligatoire | §7.1, §13 | — |
| 25 | `company_members` | MVP obligatoire | §7.1 (représentant, fonction), §13 (collaborateurs) | Un seul membre au MVP |
| 26 | `job_offers` | MVP obligatoire | §7.4, §13 | — |
| 27 | `job_offer_criteria` | MVP obligatoire | §7.4 (critères obligatoires/souhaités), §8 | — |
| 28 | `applications` | MVP obligatoire | §6.4, §13 | — |
| 29 | `application_status_history` | MVP obligatoire | §6.4, §13 (historique) | — |
| 30 | `application_notes` | MVP obligatoire | §7.4 | — |
| 31 | `invitations` | MVP obligatoire | §7.2 (inviter à postuler), §7.4 (entretien, demande d'information), §9.4 (invitation Speed Meeting) | Modalité « vidéo in-app » conditionnelle A2 |
| 32 | `favorites` | MVP obligatoire | §6.4, §7.2, §13 | — |
| 33 | `feed_impressions` | MVP support | §7.2 (éviter la répétition) | — |
| 34 | `matching_weight_sets` | MVP obligatoire | §8, §10 | — |
| 35 | `match_scores` | MVP support | §8 (raisons conservées pour audit) | — |
| 36 | `conversations` | MVP obligatoire | §9.1, §13 | — |
| 37 | `conversation_participants` | MVP support | §9.1 (archivage, lecture) | — |
| 38 | `messages` | MVP obligatoire | §9.1, §13 | — |
| 39 | `blocks` | MVP obligatoire | §9.1, §4 | — |
| 40 | `reports` | MVP obligatoire | §10, §13 | — |
| 41 | `moderation_decisions` | MVP obligatoire | §10 (journal des décisions) | — |
| 42 | `live_events` | MVP obligatoire | §9.4 | — |
| 43 | `live_slots` | MVP obligatoire | §9.4 (créneaux) | — |
| 44 | `live_registrations` | MVP obligatoire | §9.4 | — |
| 45 | `interview_sessions` | MVP support | §9.4 (entretien vidéo court) | Type « entretien privé » conditionnel A2 |
| 46 | `notifications` | MVP obligatoire | §9.2 | — |
| 47 | `admin_communications` | MVP obligatoire | §10 (contenus : bannières et notifications) | — |
| 48 | `content_pages` | MVP obligatoire | §10 (FAQ, règles, aide) | — |
| 49 | `app_settings` | MVP obligatoire | §10 (paramètres) | — |
| 50 | `audit_logs` | MVP obligatoire | §11 | — |
| 51 | `analytics_events` | MVP obligatoire | §13, §14 | — |
| 52 | `data_requests` | MVP obligatoire | §11, §15 | — |
| 53 | `announcements` | MVP conditionnel (A1) | §7.5 | Créée seulement si A1 validé |

**Entités supprimées ou fusionnées depuis v0.1 :**

| Entité v0.1 | Traitement v0.2 | Motif |
|---|---|---|
| `SavedOffer` | Supprimée | Doublon de `favorites` (cible offre) |
| `LiveInvitation` (citée, non définie) | Fusionnée dans `invitations` (type `LIVE_EVENT`) | Un seul cycle de vie d'invitation |
| `InterviewInvitation` | Fusionnée dans `invitations` (type `INTERVIEW`) | Idem ; l'invitation à entretien existe au MVP (§7.4) indépendamment de la vidéo in-app (A2) |
| `MessageAttachment` | Supprimée → `messages.media_asset_id` | « Pièces jointes limitées » (§9.1) : une par message suffit |
| `LegalDocument` | Supprimée → `legal_document_versions` | Table parente sans donnée propre |
| `Banner` | Fusionnée dans `admin_communications` (canal `BANNER`) | Même besoin §10 « bannières et notifications » |
| `MatchScore` | Conservée (`match_scores`) | Justifiée par §8 (raisons conservées) |
| Champ `sponsored` (Announcement) | Supprimé | La sponsorisation payante est post-MVP (§4) |
| Champ sous-titres (VideoCV) | Supprimé | Sous-titres = post-MVP (§6.3) ; pas de champ anticipé |
| Hash « rotatif » dans AnalyticsEvent | Remplacé par un pseudonyme stable | Un pseudonyme rotatif empêche les indicateurs de rétention du §14 (« retours hebdomadaires ») |

### F.2 Identité, accès, consentements

#### 1. `users`
- **Classement** : MVP obligatoire · **Source** : §6.1, §7.1, §11, §13 (« Identité, coordonnées vérifiées, rôle, langue, statut, consentements »).
- **Données** : e-mail [PII] (unique, nullable), téléphone E.164 [PII] (unique, nullable), dates de vérification, **option A** : hachage du mot de passe / **option B** : identifiant chez le fournisseur (O-026), rôle (`CANDIDATE`, `RECRUITER`, `MODERATOR`, `ADMIN`), langue (`fr`, `ar`), statut (`PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DELETION_REQUESTED`, `DELETED`), dernière connexion.
- **Relations** : 0..1 `candidate_profiles` ; 0..n `company_members` ; n `sessions`, `devices`, `user_consents`, `mfa_factors`.
- **Contraintes** : au moins une coordonnée vérifiée pour être `ACTIVE` ; unicité insensible à la casse de l'e-mail ; règle « un compte = un rôle » selon **A11**.

#### 2. `verification_codes`
- **Classement** : MVP obligatoire (§6.1 « vérification par code ») — non créée si les codes sont gérés par un fournisseur (O-026 = B).
- **Données** : cible (téléphone/e-mail) ou user_id, canal, finalité (`SIGNUP`, `RECOVERY`, `SENSITIVE_ACTION`, `ACCOUNT_DELETION`), hachage du code, expiration, tentatives, consommé_le.
- **Contraintes** : jamais en clair ; expiration courte ; tentatives limitées ; un code actif par (cible, finalité).

#### 3. `sessions`
- **Classement** : MVP support (§11) — option A uniquement.
- **Données** : user_id, device_id, hachage du jeton de rafraîchissement, famille de rotation, dates (création, expiration, révocation), IP/agent [PII] (rétention courte).
- **Contraintes** : rotation à chaque usage ; réutilisation ⇒ révocation de la famille ; révocation à la suspension.

#### 4. `devices`
- **Classement** : MVP support (§9.2 push, §10 versions minimales).
- **Données** : user_id, plateforme, jeton push natif, version app, version OS, langue, dernière activité.
- **Contraintes** : jeton unique ; purge des jetons invalides.

#### 5. `mfa_factors`
- **Classement** : MVP support — **conditionnel** à D-017 (MFA admin, proposition non exigée par le CDC) et à O-026 = A.
- **Rôle** : second facteur des comptes `ADMIN` et `MODERATOR`.
- **Données** : user_id, type (`TOTP`), secret **chiffré** (clé dans le gestionnaire de secrets), confirmé_le, dernier usage, codes de secours **hachés**.
- **Contraintes** : obligatoire pour ADMIN/MODERATOR si D-017 validée ; réinitialisation uniquement par un autre admin, journalisée.

#### 6. `legal_document_versions`
- **Classement** : MVP obligatoire (§6.1, §10).
- **Données** : type (`TERMS`, `PRIVACY`, `DATA_PROCESSING_CONSENT`), langue, version, contenu, date d'effet, publié_par.
- **Contraintes** : version publiée immuable.

#### 7. `user_consents`
- **Classement** : MVP obligatoire (§6.1, §11, §15 « consentements enregistrés »).
- **Données** : user_id, legal_document_version_id **ou** type de consentement spécifique (ex. notifications urgentes Speed Meeting §9.4), accordé/retiré, horodatage, canal.
- **Contraintes** : append-only.

#### 8. `notification_preferences`
- **Classement** : MVP obligatoire (§5 « contrôle sur ... ses notifications », §9.4 « réglage de portée et consentement »).
- **Données** : user_id, catégorie (messages, candidatures, invitations, rappels, urgences Speed Meeting, communications Choof CV), canal (`IN_APP`, `PUSH`, `EMAIL`, `SMS`), activé, portée géographique des urgences.
- **Contraintes** : les notifications de sécurité (§9.2 « vérification, sécurité, récupération ») ne sont pas désactivables.

### F.3 Référentiels (CDC §10 « Métiers, secteurs, villes, compétences, contrats, langues »)

Structure commune : code, libellé FR, libellé AR (anglais plus tard ; stockage des traductions selon O-021), actif, ordre. Jamais supprimés physiquement s'ils sont référencés.

| # | Table | Classement | Spécificités |
|---|---|---|---|
| 9 | `occupations` | MVP obligatoire | Famille/métier (hiérarchie simple), synonymes |
| 10 | `sectors` | MVP obligatoire | — |
| 11 | `regions` | MVP obligatoire | Régions du Maroc |
| 12 | `cities` | MVP obligatoire | region_id, coordonnées géographiques (distance/mobilité §7.3, §8) |
| 13 | `skills` | MVP obligatoire | Statut `APPROVED` / `PENDING` / `REJECTED` (ajout manuel contrôlé §6.2), synonymes |
| 14 | `languages` | MVP obligatoire | Code ISO 639 |
| 15 | `contract_types` | MVP obligatoire | CDI, CDD, stage, alternance, mission, temps partiel (§7.3) |
| 16 | `education_levels` | MVP support | Niveaux de diplôme (échelle marocaine à définir avec Choof CV), ordre pour les filtres « niveau minimal » |

### F.4 Candidat

#### 17. `candidate_profiles`
- **Classement** : MVP obligatoire (§6.2, §13).
- **Données** : user_id, prénom [PII], nom [PII], photo (`media_assets`, facultative) [PII], city_id, mobilité (villes/régions, télétravail accepté), titre professionnel, occupation_id, niveau d'expérience, disponibilité (immédiate ou date ; temps plein/partiel, stage, mission), types de contrat souhaités, **visibilité du profil** (`VISIBLE`, `HIDDEN`, `ON_APPLICATION_ONLY`) (§6.2), **visibilité des coordonnées** (voir ci-dessous) (§5), CV PDF (`media_assets`, facultatif), vidéo principale, taux de complétion.
- **Visibilité des coordonnées** (§5 « L'utilisateur garde le contrôle sur la visibilité de son profil, ses coordonnées » ; §7.1 « vérification ... avant accès complet aux coordonnées des candidats ») :
  - champs : `share_phone` (bool), `share_email` (bool), `contact_visibility` (`NEVER`, `AFTER_APPLICATION_OR_ACCEPTED_INVITATION`, `VERIFIED_COMPANIES`) — valeurs et défaut à arbitrer (**A12**) ;
  - règle serveur : coordonnées **jamais** dans le fil ni la recherche ; communiquées uniquement à une entreprise **vérifiée** et selon `contact_visibility` ; chaque consultation est journalisée dans `audit_logs` ; la messagerie reste le canal par défaut.
- **Relations** : n `candidate_experiences`, `candidate_educations`, `candidate_skills`, `candidate_languages`, `video_cvs`, `applications`.
- **Contraintes** : aucune donnée sensible (sexe, origine, religion, situation familiale, handicap, date de naissance sans justification) ; visibilité appliquée côté serveur partout ; complétion progressive (§6.1).

#### 18. `candidate_experiences`
- **Classement** : MVP obligatoire (§6.2 « postes, entreprises, dates, missions principales »).
- **Données** : profile_id, intitulé, occupation_id (optionnel), entreprise (texte), city_id, date début, date fin (nullable), missions, ordre.
- **Contraintes** : date fin ≥ date début ; textes bornés.

#### 19. `candidate_educations`
- **Classement** : MVP obligatoire (§6.2 « diplômes, établissements, certifications »).
- **Données** : profile_id, type (`DEGREE`, `CERTIFICATION`, `TRAINING`), intitulé, domaine, établissement, education_level_id (pour les diplômes), date d'obtention.

#### 20. `candidate_skills`
- **Classement** : MVP obligatoire (§6.2).
- **Données** : profile_id, skill_id, principale (bool).
- **Contraintes** : unicité (profil, compétence) ; compétence saisie manuellement ⇒ `skills.status = PENDING` jusqu'à validation admin (interprétation de « ajout manuel contrôlé », **proposition**).

#### 21. `candidate_languages`
- **Classement** : MVP obligatoire (§6.2 « langue et niveau déclaré »).
- **Données** : profile_id, language_id, niveau déclaré (échelle à fixer).

#### 22. `video_cvs`
- **Classement** : MVP obligatoire (§6.3, §13 « fichier, miniature, durée, titre, tags, visibilité, statut de modération »).
- **Données** : profile_id, titre, occupation_id, compétences mises en avant (liste de skill_id), statut (H.10), motif de refus, durée, dimensions, identifiants chez le fournisseur, clé de l'original dans le stockage Choof CV (**nullable ; selon O-025**), miniature, published_at.
- **Contraintes** : durée entre min (O-028) et max (§6.3, §10) ; orientation selon O-010 ; une vidéo principale par profil ; publication selon **A7** ; suppression ⇒ suppression chez le fournisseur et, le cas échéant, de l'original.

#### 23. `media_assets`
- **Classement** : MVP support.
- **Données** : propriétaire, finalité (`PROFILE_PHOTO`, `CV_PDF`, `COMPANY_LOGO`, `MESSAGE_ATTACHMENT`, `ANNOUNCEMENT_MEDIA` si A1), type MIME vérifié, taille, clé objet privée, empreinte, statut d'analyse (si O-020).
- **Contraintes** : bucket privé ; URL présignée courte après contrôle d'accès ; types et tailles limités.

### F.5 Entreprise et offres

#### 24. `companies`
- **Classement** : MVP obligatoire (§7.1, §13).
- **Données** : raison sociale, logo, sector_id, city_id, taille, description, site, réseaux, identifiant légal (si O-023), statut de vérification (`PENDING`, `VERIFIED`, `REJECTED`, `RESTRICTED`), vérifiée par/le, restrictions.
- **Contraintes** : sans vérification : pas d'accès complet aux coordonnées candidats et publication limitée (§7.1) — limites dans `app_settings`.

#### 25. `company_members`
- **Classement** : MVP obligatoire (§7.1 « création par un représentant avec nom, fonction... » ; §13 « collaborateurs »).
- **Données** : company_id, user_id, fonction, statut.
- **Contraintes** : **un seul membre par entreprise au MVP** ; pas de champ « rôle d'équipe » (la gestion de collaborateurs et rôles est post-MVP, §7.1 — aucun champ anticipé).

#### 26. `job_offers`
- **Classement** : MVP obligatoire (§6.4, §7.4, §13).
- **Données** : company_id, créée_par, intitulé, occupation_id, sector_id, description, missions, city_id, télétravail, contract_type_id, temps plein/partiel, expérience requise, date de prise de poste, date limite, statut (`DRAFT`, `PUBLISHED`, `PAUSED`, `CLOSED`).
- **Relations** : n `job_offer_criteria`, `applications`, `favorites`, `invitations`.
- **Contraintes** : transitions contrôlées ; duplication = nouvelle offre `DRAFT` ; aucun critère discriminatoire.

#### 27. `job_offer_criteria`
- **Classement** : MVP obligatoire (§7.4, §8).
- **Données** : job_offer_id, type (`SKILL`, `LANGUAGE`, `EDUCATION_LEVEL`, `EXPERIENCE`, `LOCATION`, `AVAILABILITY`), référence, niveau minimum, obligatoire (bool).

### F.6 Candidatures, invitations, favoris, matching

#### 28. `applications`
- **Classement** : MVP obligatoire (§6.4, §13).
- **Données** : candidate_profile_id, job_offer_id, video_cv_id, cv_pdf (optionnel), statut (`SENT`, `VIEWED`, `SHORTLISTED`, `INTERVIEW`, `HIRED`, `REJECTED`, `WITHDRAWN`) (§6.4), invitation_id (si issue d'une invitation à postuler), score et raisons au moment de la candidature, dates.
- **Contraintes** : unicité (candidat, offre) hors retrait ; `WITHDRAWN` par le candidat seulement ; transitions ⇒ historique + message système + notification.

#### 29. `application_status_history`
- **Classement** : MVP obligatoire (§13 « historique »). Append-only : ancien/nouveau statut, acteur, date.

#### 30. `application_notes`
- **Classement** : MVP obligatoire (§7.4 « notes internes non visibles par le candidat »).
- **Contraintes** : jamais exposées au candidat ; inclusion dans l'export des données du candidat à trancher juridiquement (O-014).

#### 31. `invitations`
- **Classement** : MVP obligatoire.
- **Source** : §7.2 « inviter à postuler » ; §7.4 « Envoyer une invitation à un entretien ou une demande d'information » ; §9.1 « conversation ... après invitation » ; §9.4 « Invitation individuelle ou collective avec confirmation en un clic ».
- **Données** : type (`APPLY`, `INTERVIEW`, `INFO_REQUEST`, `LIVE_EVENT`), company_id, envoyée_par, candidate_profile_id, job_offer_id (**obligatoire** pour `APPLY`), application_id (optionnel), live_event_id (**obligatoire** pour `LIVE_EVENT`), lot d'envoi (invitation collective), message court, pour `INTERVIEW` : modalité (`ON_SITE`, `PHONE`, `VIDEO_IN_APP` — cette dernière **conditionnelle A2**) et créneaux proposés/choisi, statut (`SENT`, `SEEN`, `ACCEPTED`, `DECLINED`, `EXPIRED`, `CANCELLED`), expiration, répondue_le.
- **Relations** : ouvre une `conversations` (types `APPLY`, `INTERVIEW`, `INFO_REQUEST`) ; crée une `live_registrations` à l'acceptation (`LIVE_EVENT`) ; peut précéder une `applications` (`APPLY` : le candidat postule ensuite en un clic avec sa vidéo).
- **Contraintes** : contrôles par type (CHECK) ; uniquement vers des profils visibles pour l'entreprise (visibilité §6.2, blocage §9.1) ; limites anti-spam par entreprise (`app_settings`) ; restrictions pour entreprises non vérifiées.

#### 32. `favorites`
- **Classement** : MVP obligatoire (§13 « utilisateur, profil ou offre, date » ; §6.4 « enregistrer une offre » ; §7.2 « enregistrer »).
- **Données** : user_id, type cible (`CANDIDATE_PROFILE`, `JOB_OFFER`), candidate_profile_id **ou** job_offer_id, date.
- **Contraintes** : exactement une cible (CHECK) ; unicité (utilisateur, cible). **Couvre les offres enregistrées** : aucune table `saved_offers`.

#### 33. `feed_impressions`
- **Classement** : MVP support (§7.2 « évite de reproposer excessivement les mêmes profils »).
- **Données** : viewer_user_id, candidate_profile_id, video_cv_id, action (`SEEN`, `SKIPPED`), date.
- **Contraintes** : fenêtre de rétention courte ; index adapté.

#### 34. `matching_weight_sets`
- **Classement** : MVP obligatoire (§8 « pondérations administrables et testables » ; §10 « pondérations du matching »).
- **Données** : version, poids par critère (valeurs initiales CDC §8), actif, auteur, date.
- **Contraintes** : somme = 100 % ; un seul jeu actif ; jamais modifié en place.

#### 35. `match_scores`
- **Classement** : MVP support (§8 « Le système conserve les raisons principales de la recommandation pour permettre l'explication et l'audit »).
- **Données** : candidate_profile_id, job_offer_id, version des pondérations, score, raisons (structure), calculé_le, contexte (`RECOMMENDATION`, `APPLICATION`, `SEARCH_SORT`).
- **Contraintes** : aucune donnée sensible en entrée ; rétention définie (O-014).

### F.7 Messagerie et modération

#### 36. `conversations`
- **Classement** : MVP obligatoire (§9.1, §13).
- **Données** : origine (`APPLICATION`, `INVITATION`, `RECRUITER_CONTACT` — « envoyer un message selon les droits » §7.2), application_id / invitation_id, company_id, statut, dernier message.
- **Contraintes** : création uniquement via une action autorisée ; impossible en cas de blocage.

#### 37. `conversation_participants`
- **Classement** : MVP support (§9.1 « archivage »). Données : conversation_id, user_id, archivée, dernier message lu.

#### 38. `messages`
- **Classement** : MVP obligatoire (§9.1).
- **Données** : conversation_id, sender_id (nul pour message système), type (`TEXT`, `ATTACHMENT`, `SYSTEM`), contenu, **media_asset_id** (pièce jointe unique, facultative), métadonnées système, dates.
- **Contraintes** : pas de suppression silencieuse des preuves liées à un signalement (§9.1) ; taille bornée ; anti-spam.

#### 39. `blocks`
- **Classement** : MVP obligatoire (§9.1, §4). Données : bloqueur, bloqué, date. Effet : plus de messages, d'invitations ni d'apparition réciproque dans le fil.

#### 40. `reports`
- **Classement** : MVP obligatoire (§10 « catégorie, urgence, pièces, traitement, décision et notification » ; §13).
- **Données** : auteur, type d'objet (`USER`, `VIDEO_CV`, `MESSAGE`, `CONVERSATION`, `JOB_OFFER`, `COMPANY`, `INTERVIEW_SESSION`, `ANNOUNCEMENT` si A1), id, catégorie, urgence, description, preuves (instantané figé + pièces), statut, décision, traité par/le.

#### 41. `moderation_decisions`
- **Classement** : MVP obligatoire (§10 « journal des décisions »). Append-only : type d'objet, id, décision (`APPROVE`, `REJECT`, `REMOVE`, `SUSPEND`, `RESTRICT`, `REINSTATE`), motif (liste normalisée en configuration), commentaire, modérateur, date.

### F.8 Direct, notifications, administration, traçabilité

#### 42. `live_events`
- **Classement** : MVP obligatoire (§9.4).
- **Données** : company_id, job_offer_id (optionnel), poste, ville, mode (`REMOTE`, `ON_SITE`), accès (`PUBLIC`, `REGISTRATION`, `INVITE_ONLY`), urgent, date, horaires, durée des entretiens, places, critères d'éligibilité, portée de notification, statut (`DRAFT`, `PUBLISHED`, `OPEN`, `LIVE`, `ENDED`, `CANCELLED`).

#### 43. `live_slots`
- **Classement** : MVP obligatoire (§9.4 « créneaux »). Données : live_event_id, début, fin, statut.

#### 44. `live_registrations`
- **Classement** : MVP obligatoire (§9.4).
- **Données** : live_event_id, candidate_profile_id, invitation_id (optionnel), slot_id (nul si liste d'attente), statut (`REGISTERED`, `WAITLISTED`, `CONFIRMED`, `CHECKED_IN`, `IN_INTERVIEW`, `COMPLETED`, `NO_SHOW`, `CANCELLED`), ordre de passage, décision (`SHORTLISTED`, `FOLLOW_UP_INTERVIEW`, `HIRED`, `REJECTED`, `TO_REVIEW`) (§9.4 « Décision »), note interne.
- **Contraintes** : éligibilité vérifiée ; pas de double réservation ; promotion automatique depuis la liste d'attente.

#### 45. `interview_sessions`
- **Classement** : MVP support (§9.4 « entretien vidéo court ») ; type `PRIVATE_INTERVIEW` **conditionnel A2**.
- **Données** : type (`SPEED_MEETING`, `PRIVATE_INTERVIEW`), live_registration_id ou invitation_id, nom de salle opaque, prévue/démarrée/terminée, durée effective, statut, métadonnées de connexion.
- **Contraintes** : pas d'enregistrement (D-014) ; jetons uniquement pour les deux participants, pendant la fenêtre prévue.

#### 46. `notifications`
- **Classement** : MVP obligatoire (§9.2).
- **Données** : user_id, type, clé i18n + paramètres, lien interne, canaux et statut par canal, lue_le, clé de déduplication.

#### 47. `admin_communications`
- **Classement** : MVP obligatoire (§10 « Contenus : FAQ, règles, aide, textes légaux, bannières et notifications »).
- **Données** : canal (`BANNER`, `IN_APP`, `PUSH`), contenu FR/AR, audience (rôle, villes, métiers — critères non discriminatoires), période d'affichage ou date d'envoi, statut (`DRAFT`, `SCHEDULED`, `SENT`, `CANCELLED`), auteur, compteurs d'envoi.
- **Contraintes** : respect des `notification_preferences` (catégorie « communications Choof CV ») ; **pas d'envoi e-mail/SMS de masse au MVP** (proposition : coût et consentement) ; journalisation.

#### 48. `content_pages`
- **Classement** : MVP obligatoire (§10 « FAQ, règles, aide »). Par langue, statut publié, version.

#### 49. `app_settings`
- **Classement** : MVP obligatoire (§10 « durée vidéo, limites, pondérations du matching et versions minimales »). Changements journalisés.

#### 50. `audit_logs`
- **Classement** : MVP obligatoire (§11 « journalisation des actions sensibles »). Append-only ; acteur, action, objet, avant/après masqués, IP [PII], date, id de requête ; accès restreint.

#### 51. `analytics_events`
- **Classement** : MVP obligatoire (§13 « action, contexte, date, version et identifiant pseudonymisé » ; §14).
- **Données** : nom d'événement (catalogue versionné), **pseudonyme stable** (HMAC à clé secrète de l'identifiant utilisateur ; une rotation de clé rompt les séries et doit être décidée et documentée), rôle, plateforme, version app, contexte non personnel, date.
- **Contraintes** : aucune donnée personnelle directe ; à la suppression d'un compte, le lien est rompu (le pseudonyme ne peut plus être recalculé pour un compte supprimé).

#### 52. `data_requests`
- **Classement** : MVP obligatoire (§11 « export des données et suppression du compte » ; §15 « le traitement est traçable »).
- **Données** : user_id, type (`EXPORT`, `DELETION`), statut, dates, étapes réalisées (base, stockage, fournisseur vidéo, fournisseur d'authentification le cas échéant), lien d'export temporaire.

#### 53. `announcements`
- **Classement** : **MVP conditionnel (A1)** — table **non créée** tant que A1 n'est pas validé.
- **Source** : §7.5 (annonces professionnelles) ; §15 (critère « Annonce sponsorisée » — voir A1).
- **Données** : company_id, type (recrutement, ouverture de poste, journée de recrutement, Speed Meeting, marque employeur, événement emploi), média (vidéo verticale ou image), texte court, bouton d'action, date de fin, statut de modération, compteurs simples (affichages, clics).
- **Contraintes** : contenu lié à l'emploi uniquement (§7.5) ; affichée comme « Annonce entreprise » ; **aucun champ de sponsorisation, de ciblage publicitaire, de budget ou de facturation** (post-MVP).

### F.9 Besoins post-MVP non modélisés (pour mémoire)

Aucune table n'est prévue pour : rôles et collaborateurs multiples d'entreprise, partage en équipe (A4), abonnements/facturation, sponsorisation payante et campagnes, ciblage publicitaire, badges et vérification renforcée, partenaires/écoles, sous-titres, analyse vidéo automatique, matching IA, lives un-vers-plusieurs (A3), langues supplémentaires au-delà de l'architecture i18n.

---

## G. Sécurité

### G.1 Authentification
- Exigences : §6.1 et §11 (voir C.7).
- **Implémentation : O-026** (A interne / B fournisseur) ; **mode de connexion : O-008** (proposition : mot de passe + code pour vérification, récupération et actions sensibles — cohérent avec §11 qui mentionne des mots de passe hachés).
- Comptes admin/modérateur : **MFA proposé** (D-017, non exigé par le CDC) ; domaine d'administration distinct (proposition).

### G.2 Autorisation, RBAC et visibilité
- Rôles plateforme (§11) : `CANDIDATE`, `RECRUITER`, `MODERATOR`, `ADMIN`.
- Double contrôle : rôle **et** politique au niveau de la ressource ; refus par défaut ; matrice d'autorisations testée (endpoint × rôle).
- **Visibilité du profil** (§6.2) : `ON_APPLICATION_ONLY` = visible uniquement par les entreprises auprès desquelles le candidat a postulé (interprétation, **proposition**).
- **Visibilité des coordonnées** (§5, §7.1) : règles de F.4 ; défaut à arbitrer (**A12**) ; chaque accès journalisé.
- Entreprises non vérifiées : restrictions paramétrables (§7.1).

### G.3 Sessions et jetons
- Option A : jeton d'accès court signé sans PII, jeton de rafraîchissement opaque haché et rotatif, détection de réutilisation, révocation.
- Option B : jetons du fournisseur validés par l'API ; mêmes exigences de durée et de révocation, à vérifier.
- Mobile : Keychain/Keystore. Admin web : cookies `HttpOnly`, `Secure`, `SameSite=Strict` + CSRF.

### G.4 Mots de passe (§11 « hachage robuste »)
- Option A : Argon2id calibré ; longueur minimale ; vérification contre mots de passe compromis (optionnelle).
- Option B : algorithme du fournisseur à vérifier et documenter.

### G.5 Vérification téléphone / e-mail (§6.1, §11)
- Codes courts, hachés, expirants, tentatives limitées, renvoi temporisé ; E.164 ; préfixes autorisés au lancement.
- Anti-fraude SMS : plafonds par numéro, IP, appareil, préfixe ; alertes de volume.

### G.6 Rate limiting (§11 « limitation des tentatives »)
- Connexion, codes, inscription, messages, invitations, signalements, création de contenus, recherche ; limites métier dans `app_settings` (§10 « limites »).

### G.7 Validation des entrées
- Schémas stricts, champs inconnus rejetés ; types MIME vérifiés par contenu ; requêtes paramétrées ; webhooks signés + anti-rejeu + idempotence.

### G.8 Protection des médias et URLs temporaires (§11)
- Buckets privés ; URLs présignées courtes ; lecture vidéo signée délivrée après contrôle de visibilité.
- Limite assumée : capture d'écran impossible à empêcher totalement (à mentionner dans les CGU).

### G.9 Audit logs (§11)
- Connexions admin, changements de rôle, suspensions, modération, vérification entreprise, **accès aux coordonnées candidats**, exports, paramètres, communications administratives, suppressions de comptes.

### G.10 Suppression des données et traçabilité (§11, §15)
- Suppression depuis l'application ; confirmation par code ; délai de grâce (durée à définir, O-014).
- Cascade : profil, vidéos (fournisseur + original selon O-025), documents, messages (anonymisation de l'auteur sauf preuves d'un signalement ouvert), invitations, jetons, appareils, identité chez le fournisseur d'authentification (si O-026 = B).
- Chaque étape tracée dans `data_requests` ; **critère de recette** : « L'utilisateur demande la suppression et le traitement est traçable » (§15).
- Sauvegardes : expiration naturelle selon la rétention documentée.

### G.11 Sauvegardes et restauration (§11, §12.1, §15)
- PostgreSQL : sauvegardes automatiques + PITR ; copie logique chiffrée hors du compte principal.
- Stockage objet : versioning selon l'offre.
- **Restauration démontrée** : en staging complet puis **avant la mise en production** (§15 « Une restauration de test est démontrée avant mise en production ») ; fréquence ensuite selon O-013.
- Runbook `infra/runbooks/backup-restore.md`.

### G.12 Minimisation (§11)
- Collecte limitée au recrutement ; aucune donnée sensible ; pseudonymisation de l'analytics ; aucune PII dans les logs ; rétention par catégorie (O-014).
- Démarches CNDP (loi 09-08) et analyse des transferts hors Maroc **avant production** (O-001) — **à confirmer par un juriste**.

### G.13 Procédure d'incident de sécurité (§11)
Runbook `infra/runbooks/security-incident.md` (LOT de durcissement), comprenant :
1. **Détection** : alertes (erreurs, accès anormaux, volumes SMS, échecs d'authentification), signalements.
2. **Qualification** : gravité, données concernées, périmètre.
3. **Confinement** : révocation de sessions/clés, rotation des secrets, suspension de comptes, coupure d'un fournisseur.
4. **Éradication et restauration** : correctif, restauration depuis sauvegarde si nécessaire.
5. **Notification** : Choof CV (Hiba Ghiati), et le cas échéant autorité (CNDP) et personnes concernées selon les obligations légales — **obligations et délais à confirmer juridiquement**.
6. **Retour d'expérience** : rapport, actions correctives, mise à jour du registre des risques.
Rôles et contacts d'astreinte définis par Choof CV.

### G.14 Contenus abusifs et exercice des droits (§11)
- Runbook `content-abuse.md` : signalement → file → décision → notification → conservation des preuves.
- Runbook `data-subject-requests.md` : accès, rectification, export, suppression, délais de réponse (à confirmer juridiquement).

### G.15 Autres mesures
- TLS, HSTS, en-têtes de sécurité ; secrets hors dépôt ; analyse des dépendances, SAST, détection de secrets, inventaire des licences en CI ; pentest avant lancement (O-024).

---

## H. Architecture vidéo

### H.1 Capture mobile (§6.3)
- Plein écran 9:16, caméra frontale, **guide à l'écran** (présentation, expérience, compétences, disponibilité, motivation), arrêt automatique à la durée max (paramètre admin).
- Encodage à la capture : 720p/1080p vertical, 30 fps, H.264 de préférence — à calibrer au POC.
- Bibliothèque : O-022.

### H.2 Import (§6.3)
- Sélection galerie ; contrôles client (confort) + contrôles serveur/fournisseur (autorité).
- Compression côté client si fichier lourd — à valider (O-022).

### H.3 Format 9:16 (§6.3)
- Vidéos verticales acceptées avec tolérance de ratio à définir.
- **Vidéos paysage : O-010** (proposition : refus avec message clair au MVP).

### H.4 Durée (§6.3, §10, §19)
- Maximum : paramètre admin, valeur de départ 90 s (§19 « à confirmer »).
- **Minimum : O-028** (proposition : paramètre admin, valeur de départ à fixer avec Choof CV ; le CDC recommande 30 à 90 s sans imposer de minimum).
- Contrôle à la capture, à l'import et à la réception.

### H.5 Upload et reprise (§12.2)
1. L'API crée le `video_cvs` (`UPLOADING`) et une **session d'upload** (usage unique, taille et durée limitées).
2. Upload **reprenable** (tus ou multipart) vers le **point d'ingestion** : fournisseur vidéo (O-025 = B) ou stockage Choof CV (O-025 = A/C).
3. Coupure : reprise depuis le dernier morceau ; app tuée : reprise au relancement si la session est valide ; sinon message d'erreur clair.
4. Arrière-plan : à valider au POC.

### H.6 Traitement
- Transcodage, rendus multiples, **miniature** (§6.3), métadonnées ; webhook signé → worker → statut.
- Original : selon **O-025**.

### H.7 Compression (§6.3, §12.1)
- Capture paramétrée + transcodage serveur ; rendu max proposé 720p (D-011).

### H.8 Streaming adaptatif (§12.1, §12.2)
- HLS, échelle de rendus, CDN ; un seul lecteur actif ; préchargement du début de la vidéo suivante uniquement.

### H.9 Stockage privé et contrôle d'accès (§11)
- Lecture signée courte délivrée par l'API si : vidéo `PUBLISHED`, visibilité du profil respectée, pas de blocage, entreprise autorisée.
- Le candidat voit toujours ses propres vidéos.
- Originaux (si O-025 = A/C) : bucket privé sans accès applicatif courant.

### H.10 Statuts
| Statut interne | Libellé candidat (§6.3) | Déclencheur |
|---|---|---|
| `DRAFT` | Brouillon | Création |
| `UPLOADING` | En cours de traitement | Upload en cours |
| `PROCESSING` | En cours de traitement | Transcodage |
| `PENDING_REVIEW` | « En vérification » (libellé à valider ; n'existe que si A7 = pré-modération) | Attente modération |
| `PUBLISHED` | Publié | Approbation (ou fin de traitement si post-modération) |
| `REJECTED` | Refusé (+ motif) | Refus modération ou technique |
| `ARCHIVED` | Archivé | Action candidat |
| `FAILED` | Erreur — réessayer | Échec technique |

Les statuts `UPLOADING`, `PENDING_REVIEW` et `FAILED` sont des **ajouts techniques** (proposition) aux 5 statuts du CDC.

### H.11 Modération (§10)
- File, motifs normalisés, approbation, refus, retrait après publication, journal (`moderation_decisions`).
- **Moment de la modération : A7** (proposition : avant publication). Organisation (effectifs, délais) : O-011.
- Analyse automatique : post-MVP (§4).

### H.12 Suppression et archivage
- Archivage : retirée du fil. Suppression : fournisseur + original (si O-025 = A/C) + miniature ; réconciliation périodique.

---

## I. Architecture Live / Speed Meeting

### I.1 Principes
- Le SFU (O-004) transporte le média ; l'API possède la logique métier.
- **1:1 uniquement** (D-014) ; lives un-vers-plusieurs : **A3** (proposition : post-MVP).
- Pas d'enregistrement (D-014).
- La **brique salle vidéo 1:1** (`interview_sessions`, `LiveProvider`) est **nécessaire au Speed Meeting à distance** (MVP obligatoire, §4, §9.4). L'**entretien privé planifié** la réutiliserait, mais reste **DÉCISION OUVERTE — A2**.

### I.2 Speed Meeting — MVP obligatoire (§4, §9.4)
- **Création** : poste, entreprise, ville, présentiel/distant, date, horaires, durée, places, critères ; accès public / inscription / invitation.
- **Diffusion** : carte dans le fil professionnel et l'espace entreprise (§9.4). *Cette diffusion ne dépend pas de A1 : c'est la carte de l'événement, pas une annonce générique.*
- **Notification urgente** : candidats éligibles (critères + préférences + consentement + portée) ; envoi en lots ; plafonds.
- **Invitation** : `invitations` type `LIVE_EVENT`, individuelle ou collective, confirmation en un clic.
- **Inscription** : éligibilité, créneau ou liste d'attente, désinscription, promotion automatique.
- **Rappels** : avant l'ouverture et avant le créneau.
- **Présentiel** : créneaux, rappels, check-in et décisions sans salle vidéo.

### I.3 Salle d'attente, ordre de passage, présence
- Écran relié en WebSocket ; `CHECKED_IN` ; file ordonnée (créneaux puis présents) ; vue recruteur (présents, absents, en cours, restants) ; « suivant » manuel ou automatique ; minuteur ; fin automatique avec préavis ; tolérance aux micro-coupures.

### I.4 Absences
- Candidat absent à T + délai de grâce (paramètre) ⇒ `NO_SHOW`, passage au suivant ; rappel en fin de session si temps restant.
- Recruteur absent ⇒ notification aux candidats, report/annulation.
- Aucune sanction automatique au MVP (proposition).

### I.5 Décisions et tableau de bord (§9.4)
- Décision après chaque passage + note interne ; tableau de bord : inscrits, présents, entretiens réalisés, résultats ; lien éventuel vers `applications`.

### I.6 Entretien vidéo privé — **DÉCISION OUVERTE — A2**
- Exigences CDC : §9.3 cite les entretiens vidéo privés dans le périmètre du direct ; §7.4 exige l'**invitation** à un entretien (MVP) sans préciser qu'il se tient dans l'application ; §4 ne liste au MVP que « Speed Meetings et recrutements urgents en direct ».
- **Au MVP sans A2** : l'invitation à un entretien existe (`invitations` type `INTERVIEW`, modalité présentiel ou téléphone) ; pas de salle vidéo planifiée hors Speed Meeting.
- **Proposition technique si A2 est validé** : modalité `VIDEO_IN_APP` ; `interview_sessions` de type `PRIVATE_INTERVIEW` ; créneaux proposés/choisis ; rappels ; jetons de salle pour les deux participants ; réutilisation intégrale de la brique Speed Meeting. Surcoût estimé faible (un lot).

### I.7 Modération et protection
- Boutons signaler/quitter ; jetons nominatifs courts ; salle opaque ; règles de conduite ; métadonnées de connexion conservées ; fermeture à distance par l'admin.

### I.8 Qualité réseau
- Simulcast, résolution plafonnée, bascule audio seul, test caméra/micro/réseau, TURN TCP/TLS 443.
- **POC réseau (LOT 07)** sur Maroc Telecom, Orange, inwi, 3G/4G/Wi-Fi, avant de figer O-004.

### I.9 Coût
- Minutes-participants, bande passante, TURN — `TARIF À RELEVER`. Leviers : 1:1, durée bornée, résolution plafonnée, fermeture automatique, pas d'enregistrement.

---

## J. Internationalisation

- Langues MVP : français et arabe (§6.1, §19 « à confirmer ») ; anglais prévu par l'architecture seulement (post-MVP).
- Arabe standard et/ou darija : **O-015** (décision de contenu).
- i18next ; clés par domaine ; catalogues dans `packages/i18n` ; pluriels arabes via `Intl.PluralRules`.
- RTL (§12.2) : `I18nManager` (redémarrage à gérer) ; styles logiques exclusivement ; icônes miroir ; tests en RTL ; admin web : `dir` + CSS logiques.
- Chiffres en arabe (occidentaux ou arabes) : O-015 ; fuseau `Africa/Casablanca` (changements d'heure spécifiques à vérifier) ; stockage UTC.
- Serveur : langue de l'utilisateur pour notifications, e-mails, SMS, communications administratives ; référentiels et textes légaux par langue.
- Contenus utilisateurs non traduits ; normalisation de recherche FR/AR.
- Aucune chaîne en dur (règle de lint).

---

## K. Environnements

### K.1 Environnements

| Environnement | Usage | Données | Services tiers | Secrets |
|---|---|---|---|---|
| **local** | Développement | Générées localement, jamais réelles | Conteneurs locaux (PostgreSQL, magasin clé-valeur O-027, stockage S3 local, e-mail local, serveur live de dev) ; SMS/push/e-mail en pilote journal ; vidéo simulée ou compte d'essai | `.env` non versionné ; `.env.example` sans valeurs |
| **test** (CI) | Tests automatisés | Éphémères | Conteneurs de service ; fournisseurs simulés | Secrets CI minimaux |
| **staging minimal** | Premières démonstrations (§17.1) | **Fictives uniquement** ; aucun vrai utilisateur | Aucun fournisseur payant obligatoire ; SMS/e-mail en pilote journal (codes visibles en journal réservé) | Variables d'environnement de l'hébergeur provisoire |
| **staging complet** | Démonstrations, recette (§15), test de restauration | Fictives ou de recette ; **aucune donnée de production** | Comptes/projets **séparés** de la production ; SMS réels limités à une liste blanche | Gestionnaire de secrets, portée staging |
| **production** | Utilisateurs réels | Réelles, sauvegardées, chiffrées au repos | Comptes de production au nom de Choof CV | Gestionnaire de secrets, accès nominatif, rotation |

### K.2 Stratégie de staging en trois temps (réponse à §17.1)

| Étape | Contenu | Prérequis | Lot |
|---|---|---|---|
| **Staging minimal** | API squelette puis écrans au fil des lots, base de données dédiée, déploiement depuis la branche principale (automatique ou manuel documenté), URL accessible pour démonstration, build mobile de test partagé ; **aucune donnée réelle, aucun fournisseur payant obligatoire** | Compte d'hébergement **au nom de Choof CV** (O-016) ; hébergeur provisoire validé (**O-029**) — l'avis juridique O-001 **n'est pas requis** tant qu'aucune donnée personnelle réelle n'est traitée | LOT 04 |
| **Staging complet** | IaC, services managés équivalents à la production, gestionnaire de secrets, observabilité, distribution mobile testeurs, SMS en liste blanche, **test de restauration** | D-025, D-026, O-018 ; idéalement O-001 (même hébergeur que la production) ; sinon IaC portable sur l'hébergeur provisoire | LOT 12 |
| **Production** | Infrastructure de production, restauration démontrée avant ouverture, soumission aux stores | O-001, O-013, démarches CNDP, recette signée | LOT 38 |

### K.3 Règles de séparation
- Base, bucket, projet push, environnement vidéo et projet live **par environnement** ; aucune clé partagée staging/production.
- Applications mobiles distinctes par environnement (identifiants de bundle distincts).
- Copie production → staging **interdite** sauf anonymisation documentée et validée.
- Configuration validée au démarrage.
- **POC** : comptes d'essai au nom de Choof CV ; seules des données de **membres de l'équipe consentants** (vidéos, voix) ; suppression à la fin du POC documentée.

---

## L. Tests

| Niveau | Outils proposés | Portée |
|---|---|---|
| Unitaires | Vitest ou Jest | Matching, machines à états (vidéo, candidature, invitation, Speed Meeting), validations, politiques d'accès (profil, coordonnées), i18n |
| Intégration | Testcontainers (PostgreSQL, magasin clé-valeur) | Persistance, migrations, jobs, webhooks |
| API | Supertest + contrats OpenAPI | Succès, validation, **matrice d'autorisations**, rate limiting, erreurs |
| Mobile | Jest + RN Testing Library | Écrans clés, formulaires, RTL |
| E2E mobile | Maestro | Parcours critiques §15 |
| E2E admin | Playwright | Modération, vérification, signalement, communications administratives |
| Sécurité | Audit dépendances, SAST, détection de secrets, inventaire des licences, OWASP ASVS/MASVS, pentest (O-024) | Auth, IDOR, coordonnées, upload, webhooks, médias |
| Vidéo | Fixtures (portrait, paysage, HEVC, 4K, 60 fps, trop longue, trop courte, corrompue, sans audio, rotation) | Validation, statuts, rejets, jetons, reprise, suppression |
| Live | Machine à états ; charge du SFU ; tests réseau manuels | Présence, absences, ordre, reconnexion |
| Performance | k6, profilage mobile | < 2 s (§12.2), fluidité du fil |
| Restauration | Exercice documenté | Staging complet puis avant production (§15) |
| Reprise par un tiers | Réinstallation depuis la documentation seule sur un poste vierge | §12.3 |

**Critères de recette du CDC (§15)** : la correspondance complète « parcours critique → lots → tests » est tenue dans [MVP-SCOPE.md §5](MVP-SCOPE.md#5-critères-de-recette-cdc-15--lots--tests). Niveaux d'anomalie (§15.1) : aucune bloquante ouverte ; aucune majeure au lancement ; mineures planifiées et acceptées par écrit ; cosmétiques reportables d'un commun accord.

**Matrice d'appareils** : O-009.

---

## M. CI/CD

### M.1 Intégration continue (chaque pull request)
1. Installation avec cache ; exécution ciblée (Turborepo).
2. Lint + format ; règle « aucune chaîne en dur ».
3. Typecheck strict.
4. Tests unitaires + intégration.
5. Build (image API, admin, compilation mobile).
6. Sécurité : audit des dépendances, SAST, secrets, **inventaire et contrôle des licences** (liste d'autorisations validée par Choof CV — §12.3).
7. Migrations : application sur base vide, détection des migrations destructives.
Fusion bloquée si une étape échoue ; revue obligatoire.

### M.2 Staging
- **Staging minimal** : déploiement depuis la branche principale (automatique si l'hébergeur provisoire le permet, sinon procédure manuelle documentée) + smoke test `/health`.
- **Staging complet** : déploiement automatique (migration compatible arrière → API/worker → admin → smoke tests) ; builds mobiles testeurs.

### M.3 Production
- Version taggée + approbation manuelle ; migrations expand/contract ; rollback documenté ; builds signés ; mises à jour OTA limitées aux correctifs JS compatibles ; version minimale pilotée par l'admin (§10).

### M.4 Propriété
- Dépôt, CI, clés de signature mobiles détenus par Choof CV, dans le coffre de secrets de l'organisation.

---

## N. Observabilité

| Domaine | Mise en œuvre proposée |
|---|---|
| Logs | JSON structurés, id de requête corrélé, **aucune PII**, rétention définie |
| Erreurs | Sentry (D-026) API/worker/admin |
| Crashs mobiles | Sentry React Native, taux de sessions sans crash (§14 « crashs ») |
| Métriques | OpenTelemetry : latences p50/p95, erreurs, files, WebSocket, base |
| Performance | Démarrage app, temps au premier frame vidéo, rebuffering |
| Vidéo | Succès d'upload, durée de traitement, taux d'échec (§14 « taux d'échec vidéo »), délai de modération |
| Live | Connexions réussies, durée, déconnexions, absences |
| Disponibilité | Sonde externe `/health` (§14 « disponibilité du service ») |
| Analytics métier | Catalogue couvrant les indicateurs §14 |
| Alertes | Erreurs, latence, files bloquées, volume SMS anormal, échec de sauvegarde, coût anormal |

---

## O. Réversibilité

| Risque à éviter | Mesure |
|---|---|
| Comptes appartenant au développeur | Tous les comptes au nom de Choof CV, adresse d'organisation, Hiba Ghiati propriétaire, développeurs invités révocables (§12.3) — entité titulaire : O-016 |
| Comptes stores | Apple Developer en tant qu'organisation (numéro D-U-N-S exigé selon Apple — **à vérifier au moment de l'inscription**) ; Google Play organisation ; clés de signature chez Choof CV |
| Secrets non transférables | Coffre d'organisation (O-018) ; inventaire des secrets (noms, emplacement, propriétaire, rotation — jamais les valeurs) |
| Données impossibles à exporter | PostgreSQL standard ; export par utilisateur (§11) ; originaux vidéo selon O-025 ; identités selon O-026 ; événements analytiques en base propre |
| Dépendance à un seul prestataire | Interfaces `VideoProvider`, `LiveProvider`, `StorageProvider`, `EmailProvider`, `SmsProvider`, `PushProvider`, `SearchProvider` (+ `AuthProvider` si O-026 = B) ; protocole standard pour le magasin clé-valeur (O-027) ; conteneurs + IaC |
| Licences restrictives | Inventaire automatisé + validation écrite (§12.3) ; `LICENCE À VÉRIFIER` tant que non validée |
| Code non repris | Documentation, ADR, README, runbooks, tests |
| Livraison tardive | Commits fréquents dans le dépôt Choof CV (§17.1) |

### O.1 Procédure de reprise par un tiers (§12.3 « procédure d'installation, de déploiement, de sauvegarde et de reprise par un tiers »)
Livrable `infra/runbooks/handover.md`, construit progressivement et finalisé avant réception :
1. Inventaire des comptes, propriétaires et accès (sans secrets).
2. Installation locale pas à pas (vérifiée à chaque lot socle).
3. Déploiement staging et production ; rollback.
4. Sauvegarde, restauration, test de restauration.
5. Rotation des secrets et transfert des accès.
6. Cartographie des fournisseurs, interfaces et alternatives.
7. Procédures d'exploitation (incident, abus, droits).
**Critère de validation** : une personne n'ayant pas participé au développement réinstalle l'environnement local et déploie le staging en suivant uniquement la documentation (LOT 37).

### O.2 Formation de prise en main de l'administration (§16)
- Guide d'administration (utilisateurs, modération, entreprises, signalements, référentiels, contenus, communications, paramètres, statistiques) en français (arabe si demandé).
- Session de formation avec Choof CV et exercice sur staging ; livrable du LOT 37.

---

## P. Coûts

> **Aucun prix n'est avancé.** `TARIF À RELEVER` partout.

### P.1 Services probablement payants

| Service | Unités de facturation à surveiller | Tarif |
|---|---|---|
| Hébergement calcul | vCPU/RAM-heure, instances | `TARIF À RELEVER` |
| Hébergement provisoire du staging minimal (O-029) | Instance, base | `TARIF À RELEVER` |
| PostgreSQL managé | Instance, stockage, IOPS, sauvegardes/PITR | `TARIF À RELEVER` |
| Magasin clé-valeur managé (O-027) | Mémoire, haute disponibilité | `TARIF À RELEVER` |
| Stockage objet | Go-mois, requêtes, egress | `TARIF À RELEVER` |
| Stockage des originaux vidéo (si O-025 = A/C) | Go-mois, egress d'ingestion | `TARIF À RELEVER` |
| Fournisseur vidéo | Minutes encodées, stockées, diffusées ; export d'originaux éventuel | `TARIF À RELEVER` |
| Live (SFU) | Minutes-participants, bande passante, TURN | `TARIF À RELEVER` |
| Authentification (si O-026 = B1) | Utilisateurs actifs mensuels, SMS inclus ou non, MFA | `TARIF À RELEVER` |
| SMS | Prix par SMS vers le Maroc, identifiant expéditeur | `TARIF À RELEVER` |
| E-mail transactionnel | Volume | `TARIF À RELEVER` |
| Push (FCM/APNs) | Généralement sans coût direct — à confirmer | `TARIF À RELEVER` |
| Erreurs/crashs | Événements, sessions | `TARIF À RELEVER` |
| Logs/métriques | Go ingérés, rétention | `TARIF À RELEVER` |
| Apple Developer / Google Play | Abonnement / inscription | `TARIF À RELEVER` |
| Domaine, DNS | Annuel | `TARIF À RELEVER` |
| Builds mobiles, CI | Minutes | `TARIF À RELEVER` |
| Gestionnaire de secrets | Par utilisateur | `TARIF À RELEVER` |
| Pentest (O-024) | Forfait | `TARIF À RELEVER` |

### P.2 Paramètres qui influencent les coûts
Utilisateurs actifs et ratio candidats/recruteurs ; vidéos par candidat, ré-enregistrements, durée ; rendus HLS ; vues et % regardé ; conservation des originaux (O-025) et des archives ; mode de connexion (O-008) et fournisseur d'authentification (O-026) ; taux de renvoi de codes et fraude SMS ; volume de Speed Meetings et durée ; résolution live et taux TURN ; notifications et communications administratives ; rétention des logs et de l'analytics.

### P.3 Méthode d'estimation 1 000 / 10 000 / 100 000 utilisateurs (§18)
1. Hypothèses par palier validées avec Choof CV.
2. Volumes d'unités : minutes encodées, stockées, diffusées ; Go d'originaux ; minutes-participants ; SMS ; utilisateurs actifs (si O-026 = B1).
3. Multiplication par les tarifs relevés lors des POC (LOT 06, LOT 07) et consultations.
4. Coûts fixes.
5. Analyse de sensibilité sur les paramètres dominants.
6. Révision mensuelle après lancement ; alertes budgétaires.

---

## Q. Registre des risques

| # | Catégorie | Risque | Impact | Prob. | Mitigation | Décision nécessaire |
|---|---|---|---|---|---|---|
| R01 | Conformité | Transferts de données hors Maroc sans encadrement (09-08, CNDP) | Critique | Moyenne | Avis juridique avant production ; staging minimal sans données réelles ; démarches CNDP | O-001 |
| R02 | Conformité | Candidats mineurs | Élevé | Moyenne | Âge minimal et contrôle | A10 |
| R03 | Coût | Coûts de diffusion vidéo | Élevé | Moyenne | Rendus limités, préchargement minimal, anti-répétition, alertes | O-003 |
| R04 | Coût / Sécurité | Fraude SMS et coût des codes | Élevé | Moyenne | Rate limiting, préfixes, alertes, e-mail privilégié si possible | O-008, O-005 |
| R05 | Live | Qualité insuffisante sur réseaux marocains | Élevé | Moyenne | POC réseau avancé (LOT 07), TURN 443, audio seul | O-004 |
| R06 | Live / Coût | Coût du live | Moyen | Moyenne | 1:1, durée bornée, pas d'enregistrement | A3, O-004 |
| R07 | Vidéo | Hétérogénéité des vidéos importées | Moyen | Élevée | Contrôles client + serveur, fixtures | O-010, O-028 |
| R08 | Vidéo / Mobile | Uploads interrompus | Moyen | Élevée | Upload reprenable, arrière-plan | — |
| R09 | Performance | Fil vidéo saccadé sur Android d'entrée de gamme | Élevé | Moyenne | POC avancé (LOT 05) avant tout écran | D-002 |
| R10 | Stores | Rejet App Store / Play | Élevé | Moyenne | Signalement, blocage, suppression in-app, déclarations | — |
| R11 | Stores | Compte Apple organisation retardé | Moyen | Moyenne | Démarches dès maintenant | O-016 |
| R12 | Sécurité | Accès non autorisé aux profils, vidéos ou **coordonnées** | Critique | Moyenne | Politiques centralisées, matrice d'autorisations, audit des accès aux coordonnées, pentest | A12, O-024 |
| R13 | Sécurité | Abus via messagerie, invitations ou live | Élevé | Moyenne | Blocage, signalement, preuves, limites d'invitations | O-011 |
| R14 | Données | Perte de données | Critique | Faible | PITR, copie hors compte, restauration testée | O-013 |
| R15 | Données | Suppression incomplète (fournisseurs, originaux) | Élevé | Moyenne | Cascade tracée, réconciliation | O-025, O-014 |
| R16 | Éthique | Discrimination (matching, filtres, audiences) | Élevé | Faible | Exclusion des données sensibles, raisons stockées | — |
| R17 | Dépendance | Verrouillage vidéo/live/auth | Moyen | Moyenne | Interfaces internes ; options de sortie | O-025, O-026 |
| R18 | Réversibilité | Comptes ou secrets détenus par un développeur | Élevé | Moyenne | Comptes Choof CV dès le premier jour | O-016, O-018 |
| R19 | Périmètre | Ambiguïtés du CDC → dérive du MVP | Élevé | Élevée | Arbitrages écrits A1–A14 avant les lots concernés | A1–A14 |
| R20 | Planning | Maquettes non validées | Moyen | Moyenne | Lots backend/socle en parallèle | — |
| R21 | Technique | Recherche arabe peu pertinente | Moyen | Moyenne | Normalisation, tests réels, moteur dédié si besoin | — |
| R22 | Performance | Notifications urgentes massives | Moyen | Faible | Lots, files dédiées, plafonds | — |
| R23 | Exploitation | Charge de modération sous-estimée | Moyen | Moyenne | Outils efficaces, indicateurs de délai | A7, O-011 |
| R24 | Conformité | Communications sans consentement | Moyen | Faible | Préférences granulaires, pas d'e-mail/SMS de masse au MVP | — |
| R25 | Licences | Licence incompatible (magasin clé-valeur, stockage S3 local, outils d'observabilité…) | Élevé | Moyenne | Inventaire automatisé, `LICENCE À VÉRIFIER`, validation écrite | O-027 et inventaire LOT 01 |
| R26 | Planning | Avis juridique tardif bloquant la production | Élevé | Moyenne | Staging minimal et POC sans données réelles ; IaC portable | O-001 |
| R27 | Conformité | Données personnelles de testeurs pendant les POC | Moyen | Faible | Membres de l'équipe consentants, suppression documentée | — |
| R28 | Planning | Décision d'authentification tardive | Moyen | Moyenne | Lots socle et POC indépendants de O-026 | O-026 |
| R29 | Coût | Double stockage des originaux | Moyen | Moyenne | Comparatif O-025, variante hybride | O-025 |
| R30 | Technique | Friction React Native / pnpm dans le monorepo | Moyen | Moyenne | Compatibilité documentée au LOT 01, vérifiée au LOT 05 ; alternative npm/yarn workspaces | D-001 |
