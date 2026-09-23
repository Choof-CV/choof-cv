# CHOOF CV — Roadmap de développement

| Élément | Valeur |
|---|---|
| **Version** | **0.2** |
| **Source fonctionnelle** | **CDC Choof CV v1.0 du 18/09/2026** |
| **Statut** | **Cadrage technique — non définitif** |
| Date | 23 septembre 2026 |
| Source utilisée | `Cahier_des_charges_Choof_CV (1).docx` (hors dépôt, non modifié) |
| Références | [PROJECT-TECHNICAL-FRAMING.md](PROJECT-TECHNICAL-FRAMING.md) · [MVP-SCOPE.md](MVP-SCOPE.md) · [TECHNICAL-DECISIONS.md](TECHNICAL-DECISIONS.md) |

## Principes

- **Un lot = une étape Claude Code** (une ou quelques sessions), terminée par un rapport ; **le lot suivant ne démarre qu'après validation**.
- Chaque lot est **petit, testable, vérifiable et réversible** : il est livré par une ou plusieurs pull requests revertables ; toute migration a une procédure de retour arrière.
- Aucun lot n'introduit de service payant, de compte fournisseur, de licence non validée ou de secret sans décision **acceptée** dans [TECHNICAL-DECISIONS.md](TECHNICAL-DECISIONS.md).
- Les **POC** (LOTS 05–07) sont isolés dans des branches `poc/*` jamais fusionnées ; seuls leurs rapports (`docs/poc/`) sont conservés. Ils utilisent uniquement des données de membres de l'équipe consentants, supprimées à la fin.
- Les lots marqués **CONDITIONNEL** ne démarrent qu'après validation écrite de l'arbitrage indiqué.
- Écrans : conformes aux maquettes validées quand elles existent (CDC §15, §17 étape 2) ; sinon sobres et fonctionnels.
- **Définition de « terminé »** (tous lots) : lint + typecheck + tests verts en CI ; documentation à jour ; aucune chaîne en dur (FR/AR) ; aucune PII dans les logs ; décisions nouvelles consignées ; démonstration possible sur staging dès que le staging minimal existe.

## Chemin critique

```
00 → 01 → 02 → 03 → 04 (staging minimal : démos dès ici)
      │
      ├── 05 POC fil vidéo mobile ──────┐   (dépend seulement du LOT 01)
      ├── 06 POC fournisseurs vidéo ────┤   (LOT 01 + comptes d'essai)
      └── 07 POC live + réseau Maroc ───┘   (LOT 01 ; serveur local possible sans compte)
                                        ▼
            décisions D-002, O-003, O-025, O-004 figées sur mesures (réseau + coût)
```

Les POC ne dépendent **ni du staging ni de l'avis juridique** : ils peuvent démarrer dès le LOT 01, en parallèle des lots 02–04. Seule la **production** (LOT 38) dépend de l'avis juridique (O-001).

## Vue d'ensemble

| Phase | Lots |
|---|---|
| 0. Cadrage | 00 |
| 1. Socle et staging minimal | 01 → 04 |
| 2. POC (parallélisables) | 05 → 07 |
| 3. Fondations applicatives | 08 → 12 |
| 4. Profil, médias, vidéo | 13 → 17 |
| 5. Recrutement | 18 → 24 |
| 6. Communication | 25 → 27 |
| 7. Direct | 28 → 31 |
| 8. Compléments MVP | 32 → 35 |
| 9. Durcissement et lancement | 36 → 38 |

---

## Phase 0 — Cadrage

### LOT 00 — Cadrage technique ✅ (v0.2)
- **Objectif** : cadrage, périmètre, décisions, roadmap.
- **Dépendances** : CDC v1.0.
- **Livrables** : les 4 documents `docs/*.md` en version 0.2.
- **Tests** : contrôle de cohérence et de complétude.
- **Critères de validation** : validations V1–V6 ([TECHNICAL-DECISIONS §4](TECHNICAL-DECISIONS.md#4-validations-nécessaires-avant-le-lot-01)).

---

## Phase 1 — Socle et staging minimal

### LOT 01 — Socle du monorepo et qualité
- **Objectif** : dépôt outillé, sans logique métier.
- **Dépendances** : D-001, D-024, D-033, D-035 **acceptées le 23/09/2026** ; O-016 : démarrage **local** autorisé, dépôt distant au nom de Choof CV requis pour la clôture.
- **Livrables** : git local, pnpm workspaces, Turborepo (sans cache distant), `packages/config` (TS strict, ESLint, Prettier), `.editorconfig`, `.gitignore`, README, conventions Git, CI GitHub Actions prête à l'emploi (installation, format, lint, typecheck, secrets, licences), détection de secrets, **inventaire des licences** + liste d'autorisations, **documentation** de la compatibilité React Native / pnpm (R30). *Le LOT 01 documente uniquement cette compatibilité ; la vérification réelle avec Expo / React Native est effectuée au LOT 05.*
- **Tests** : secret factice détecté ; erreur de type bloquante ; licence non autorisée signalée ; PR de démonstration dès que le dépôt distant existe (O-016).
- **Critères de validation** : un tiers installe le dépôt avec le README ; contrôles verts en local ; CI verte au premier push autorisé sur le dépôt Choof CV.
- **Retour arrière** : dépôt neuf, aucun impact.

### LOT 02 — Environnement local
- **Objectif** : services de développement reproductibles.
- **Dépendances** : LOT 01 ; licences des outils locaux vérifiées (D-035).
- **Livrables** : docker-compose (PostgreSQL, stockage S3 local, e-mail local), `.env.example`, validation de configuration, scripts `dev:up`/`dev:down`, runbook d'installation locale. *(Le magasin clé-valeur est ajouté au LOT 09, selon O-027.)*
- **Tests** : vérification de santé des services ; variable manquante ⇒ erreur explicite.
- **Critères de validation** : poste vierge opérationnel via le runbook seul.
- **Retour arrière** : suppression des fichiers d'infrastructure locale.

### LOT 03 — Squelette API
- **Objectif** : API NestJS vide et industrialisée.
- **Dépendances** : LOT 02 ; D-004, D-005, D-006.
- **Livrables** : `apps/api` (entrées API et worker), `/health`, logs JSON corrélés sans PII, format d'erreur, versionnage, OpenAPI, en-têtes de sécurité, Dockerfile.
- **Tests** : unitaires (erreurs), API (health, 404, validation), intégration base via Testcontainers.
- **Critères de validation** : image construite en CI ; OpenAPI accessible en local.
- **Retour arrière** : revert de la PR.

### LOT 04 — Staging minimal
- **Objectif** : URL de démonstration dès le début (CDC §17.1).
- **Dépendances** : LOT 03 ; compte au nom de Choof CV (O-016) ; hébergeur provisoire (O-029). **Pas d'avis juridique requis** : données fictives uniquement. *Reportable sans bloquer les lots suivants.*
- **Livrables** : déploiement de l'API sur l'hébergeur provisoire, base dédiée, déploiement depuis la branche principale (automatique ou manuel documenté), smoke test `/health`, runbook « staging minimal ». Les apps s'y ajoutent au fil des lots.
- **Tests** : smoke test après déploiement.
- **Critères de validation** : démonstration possible sur une URL ; aucune donnée réelle ; aucun fournisseur payant obligatoire.
- **Retour arrière** : suppression de l'environnement provisoire (conteneurs portables).

---

## Phase 2 — POC (parallélisables après le LOT 01)

### LOT 05 — POC fil vidéo mobile (go / no-go React Native)
- **Objectif** : prouver un fil vidéo vertical HLS fluide sur Android d'entrée de gamme.
- **Dépendances** : LOT 01 seulement ; vidéos de test générées localement ou libres de droits.
- **Livrables** : prototype en branche `poc/feed-perf` ; mesures (images/s, mémoire, temps au premier frame, rebuffering) ; rapport `docs/poc/feed-perf.md` ; recommandation sur D-002 ; **vérification réelle de la compatibilité Expo / React Native avec le workspace pnpm** documentée au LOT 01 (R30).
- **Tests** : au moins un Android d'entrée de gamme et un iPhone.
- **Critères de validation** : seuils fixés en début de POC atteints ⇒ D-002 proposable à l'acceptation ; sinon réexamen (Flutter en plan B) **avant le LOT 10**.
- **Retour arrière** : branche non fusionnée.

### LOT 06 — POC fournisseurs vidéo
- **Objectif** : comparer 2 à 3 fournisseurs sur mesures, y compris coût et originaux.
- **Dépendances** : LOT 01 ; comptes d'essai **au nom de Choof CV** après accord (O-016).
- **Livrables** : script/mini-app en branche `poc/video` ; mesures (upload reprenable avec coupure, lecture signée, diffusion depuis le Maroc, webhooks, suppression, **export des originaux**, région) ; **tarifs relevés** et estimation par palier (CDC §18) ; rapport `docs/poc/video.md` ; recommandations pour O-003, O-025, D-011.
- **Tests** : coupure réseau simulée ; expiration de jeton ; lecture en 3G simulée.
- **Critères de validation** : O-003 et O-025 proposables à la décision, chiffres à l'appui.
- **Retour arrière** : branche non fusionnée ; comptes d'essai fermés et données supprimées.

### LOT 07 — POC live et réseau marocain
- **Objectif** : valider la faisabilité et le coût du 1:1 sur réseaux mobiles marocains.
- **Dépendances** : LOT 01 ; serveur LiveKit local ou de test (sans compte) puis, après accord, essai d'une offre managée et d'une alternative (ex. Agora).
- **Livrables** : prototype 1:1 en branche `poc/live` ; mesures sur Maroc Telecom / Orange / inwi (3G/4G/Wi-Fi), taux de connexion, qualité, part de relais TURN, reconnexion ; **tarifs relevés** ; rapport `docs/poc/live.md` ; recommandation O-004.
- **Tests** : réseau dégradé, bascule Wi-Fi/4G, reconnexion.
- **Critères de validation** : O-004 proposable à la décision, chiffres à l'appui.
- **Retour arrière** : branche non fusionnée ; comptes d'essai fermés.

---

## Phase 3 — Fondations applicatives

### LOT 08 — Référentiels (première migration)
- **Objectif** : première migration versionnée, sans identité.
- **Dépendances** : LOT 03 ; D-007 ; O-002, O-021.
- **Livrables** : tables `occupations`, `sectors`, `regions`, `cities`, `skills`, `languages`, `contract_types`, `education_levels` ; import de **référentiels réels** (régions et villes du Maroc, langues ISO) ; documentation du schéma.
- **Tests** : migration sur base vide et retour arrière ; contraintes.
- **Critères de validation** : migration idempotente ; aucune donnée fictive persistée.
- **Retour arrière** : migration descendante testée.

### LOT 09 — Authentification, sessions, rôles
- **Objectif** : inscription, vérification, connexion, récupération, rôles.
- **Dépendances** : LOT 08 ; **O-026**, **O-008**, **O-027** (rate limiting), **A10**, **A11**. SMS/e-mail en pilote journal (O-005/O-006 non bloquants).
- **Livrables** : selon O-026 — `users`, `verification_codes`, `sessions` (option A) ou intégration `AuthProvider` (option B) ; `legal_document_versions`, `user_consents` ; contrôle d'âge (A10) ; contrôle d'accès par rôle + politiques de ressource ; rate limiting ; magasin clé-valeur ajouté à l'environnement local ; audit des événements de sécurité.
- **Tests** : unitaires (codes, jetons ou intégration fournisseur), API (parcours complet, 429), matrice d'autorisations initiale.
- **Critères de validation** : critère §15 « Inscription » couvert côté API.
- **Retour arrière** : revert + migration descendante.

### LOT 10 — Socle mobile
- **Objectif** : app Expo bilingue connectée à l'API.
- **Dépendances** : LOT 09 ; **résultat LOT 05** (D-002) ; O-009, O-015 ; D-021.
- **Livrables** : `apps/mobile`, navigation deux espaces, `packages/i18n`, RTL, `packages/api-client`, `devices`, stockage sécurisé, écrans d'authentification et de consentement, contrôle de version minimale.
- **Tests** : RN Testing Library (formulaires, RTL), Maestro « inscription ».
- **Critères de validation** : critère §15 « Inscription » de bout en bout sur Android et iOS en FR et AR.
- **Retour arrière** : revert.

### LOT 11 — Socle admin
- **Objectif** : console sécurisée.
- **Dépendances** : LOT 09 ; D-017 (MFA), D-020.
- **Livrables** : `apps/admin`, connexion + MFA (`mfa_factors` si D-017 et O-026 = A), rôles admin/modérateur, gestion des référentiels, consultation de l'audit, FR/AR.
- **Tests** : Playwright (connexion, référentiel), API (refus non-admin).
- **Critères de validation** : un non-admin n'accède à aucun endpoint admin.
- **Retour arrière** : revert.

### LOT 12 — Staging complet
- **Objectif** : préproduction de recette et de démonstration (CDC §12.2, §15).
- **Dépendances** : D-025, D-026, O-018 ; O-001 souhaitable (sinon IaC sur hébergeur provisoire, portable).
- **Livrables** : IaC, services managés, gestionnaire de secrets, déploiement automatique API/worker/admin, builds mobiles testeurs, observabilité (Sentry, sonde), runbook `backup-restore.md` (première version).
- **Tests** : smoke tests ; **test de restauration** documenté.
- **Critères de validation** : déploiement sans intervention ; restauration démontrée ; aucun secret dans le dépôt.
- **Retour arrière** : le staging minimal reste disponible.

---

## Phase 4 — Profil, médias, vidéo

### LOT 13 — Profil candidat
- **Objectif** : profil complet hors vidéo (CDC §6.2) et visibilité.
- **Dépendances** : LOT 10, LOT 11 ; **A12**.
- **Livrables** : `candidate_profiles` (visibilité du profil et des **coordonnées**), `candidate_experiences`, `candidate_educations`, `candidate_skills`, `candidate_languages` ; écrans ; validation admin des compétences ajoutées ; audit des accès aux coordonnées.
- **Tests** : unitaires (politique de visibilité), API (propriétaire seul modifie ; coordonnées jamais exposées hors règle), Maestro.
- **Critères de validation** : aucun champ sensible ; visibilités appliquées par l'API.
- **Retour arrière** : revert + migration descendante.

### LOT 14 — Médias non vidéo
- **Objectif** : photo, CV PDF, logo, pièces jointes.
- **Dépendances** : LOT 13 ; D-009 ; O-020.
- **Livrables** : `StorageProvider`, `media_assets`, upload présigné, vérification MIME/taille, URLs courtes après contrôle d'accès, purge des orphelins.
- **Tests** : intégration S3 local, API (tiers refusé, URL expirée), fichiers piégés.
- **Critères de validation** : aucun objet public.
- **Retour arrière** : revert.

### LOT 15 — Pipeline vidéo backend
- **Objectif** : cycle de vie serveur d'un CV vidéo.
- **Dépendances** : LOT 14 ; **O-003**, **O-025** décidées (issues du LOT 06) ; D-010, D-011, D-012.
- **Livrables** : `VideoProvider` + adaptateur, `video_cvs` et machine à états, sessions d'upload, webhooks signés et idempotents, gestion des originaux selon O-025, jetons de lecture conditionnés à la visibilité, durée max en paramètre, suppression en cascade + réconciliation.
- **Tests** : unitaires (états), intégration (webhooks rejoués, signature invalide), fixtures vidéo, API (droits de lecture).
- **Critères de validation** : chaque fixture atteint le statut attendu ; vidéo masquée illisible par un recruteur.
- **Retour arrière** : revert ; assets de test supprimés chez le fournisseur.

### LOT 16 — CV vidéo mobile
- **Objectif** : enregistrer ou importer, prévisualiser, publier, retrouver (CDC §15).
- **Dépendances** : LOT 15 ; O-010, O-028, O-022.
- **Livrables** : écran 9:16 avec guide et limite de durée, import avec contrôles, compression conditionnelle, aperçu/recommencer, métadonnées, upload reprenable en arrière-plan, suivi des statuts, gestion des vidéos.
- **Tests** : Maestro ; interruptions manuelles (mode avion, app tuée) ; appareils de la matrice.
- **Critères de validation** : critère §15 « CV vidéo » sur appareils réels (publication effective après LOT 17 si A7 = pré-modération).
- **Retour arrière** : revert.

### LOT 17 — Modération des vidéos
- **Objectif** : file de modération (CDC §10).
- **Dépendances** : LOT 15, LOT 11 ; **A7** ; O-011.
- **Livrables** : file avec lecteur, motifs normalisés, approbation/refus/retrait, `moderation_decisions`, notification in-app au candidat (générique, avant LOT 25 : statut visible dans l'app), indicateurs de délai.
- **Tests** : Playwright, API (modérateur autorisé, recruteur refusé).
- **Critères de validation** : « l'administrateur traite une vidéo » (§15).
- **Retour arrière** : revert.

---

## Phase 5 — Recrutement

### LOT 18 — Entreprise et vérification
- **Objectif** : entreprise, représentant, vérification manuelle, espace entreprise.
- **Dépendances** : LOT 11, LOT 14 ; O-023.
- **Livrables** : `companies`, `company_members` (un membre), fiche et espace entreprise (présentation, offres actives, événements), file de vérification, restrictions paramétrables.
- **Tests** : API (restrictions), Playwright (vérifier une entreprise).
- **Critères de validation** : « l'administrateur traite une entreprise » (§15).
- **Retour arrière** : revert + migration descendante.

### LOT 19 — Offres
- **Objectif** : cycle de vie des offres (CDC §7.4).
- **Dépendances** : LOT 18.
- **Livrables** : `job_offers`, `job_offer_criteria`, créer/modifier/dupliquer/pause/clôture, clôture à la date limite, fiche offre.
- **Tests** : unitaires (transitions), API, Maestro.
- **Critères de validation** : critère §15 « Offre ».
- **Retour arrière** : revert.

### LOT 20 — Recherche et filtres
- **Objectif** : recherche d'offres et de profils.
- **Dépendances** : LOT 19, LOT 13 ; D-018.
- **Livrables** : module `search`, index, filtres §6.4 et §7.3, normalisation FR/AR, pagination, visibilité appliquée ; `favorites` pour les offres enregistrées.
- **Tests** : jeux de données de test (tests uniquement), k6, non-fuite des profils masqués.
- **Critères de validation** : < 2 s sur le volume cible défini.
- **Retour arrière** : revert.

### LOT 21 — Matching explicable
- **Objectif** : score conforme au §8.
- **Dépendances** : LOT 20.
- **Livrables** : `packages/matching`, `matching_weight_sets`, `match_scores`, administration des pondérations, tri par pertinence, recommandations d'offres au candidat.
- **Tests** : unitaires exhaustifs ; absence de champs sensibles en entrée ; non-régression des scores.
- **Critères de validation** : chaque score est explicable ; changer les pondérations crée une version.
- **Retour arrière** : revert (le tri retombe sur un ordre neutre).

### LOT 22 — Fil recruteur et favoris
- **Objectif** : fil de découverte (CDC §7.2).
- **Dépendances** : LOT 05 (résultats), LOT 17, LOT 21 ; **A5** (si web recruteur retenu, lots supplémentaires à planifier).
- **Livrables** : fil paginé (visibilité + filtres + score + anti-répétition), `feed_impressions`, lecteur, métadonnées, actions (enregistrer, ignorer, signaler — signalement complet au LOT 27), favoris profils.
- **Tests** : API (anti-répétition, visibilité), Maestro, profilage.
- **Critères de validation** : critère §15 « Fil recruteur ».
- **Retour arrière** : revert.

### LOT 23 — Candidatures et suivi
- **Objectif** : candidature de bout en bout.
- **Dépendances** : LOT 19, LOT 16.
- **Livrables** : `applications`, `application_status_history`, `application_notes`, retrait, statuts, export CSV des candidatures autorisées.
- **Tests** : unitaires (transitions par rôle), API (notes invisibles au candidat), Maestro.
- **Critères de validation** : critère §15 « Candidature ».
- **Retour arrière** : revert + migration descendante.

### LOT 24 — Invitations
- **Objectif** : inviter à postuler (§7.2), inviter à un entretien et demander une information (§7.4).
- **Dépendances** : LOT 23, LOT 22.
- **Livrables** : `invitations` (types `APPLY`, `INTERVIEW` avec modalités présentiel/téléphone, `INFO_REQUEST`), réponse du candidat, candidature en un clic depuis une invitation `APPLY`, limites anti-spam, restrictions des entreprises non vérifiées. *(Type `LIVE_EVENT` au LOT 28 ; modalité `VIDEO_IN_APP` au LOT 31 si A2.)*
- **Tests** : unitaires (contraintes par type), API (profils masqués/bloqués non invitables), Maestro.
- **Critères de validation** : un recruteur invite à postuler depuis le fil ; le candidat postule en un clic.
- **Retour arrière** : revert.

---

## Phase 6 — Communication

### LOT 25 — Notifications
- **Objectif** : in-app, push, e-mail, SMS (CDC §9.2).
- **Dépendances** : LOT 24 ; D-015 ; O-005, O-006 **acceptées** pour les envois réels (sinon pilote journal).
- **Livrables** : `notifications`, `notification_preferences`, `PushProvider`, gabarits FR/AR, déduplication, rappels planifiés.
- **Tests** : intégration (jobs, déduplication), API, réception manuelle sur appareils.
- **Critères de validation** : chaque événement du tableau §9.2 déclenche le bon canal ; préférences respectées.
- **Retour arrière** : revert ; envois désactivables par paramètre.

### LOT 26 — Messagerie
- **Objectif** : conversations autorisées (CDC §9.1).
- **Dépendances** : LOT 25.
- **Livrables** : `conversations`, `conversation_participants`, `messages` (pièce jointe via `media_assets`), messages système, WebSocket multi-instances, archivage, anti-spam, push hors ligne.
- **Tests** : intégration WebSocket multi-instances, API (création non autorisée refusée), Maestro.
- **Critères de validation** : critère §15 « Messagerie » (partie échange).
- **Retour arrière** : revert.

### LOT 27 — Signalement, blocage, traitement
- **Objectif** : sécurité communautaire.
- **Dépendances** : LOT 26.
- **Livrables** : `blocks`, `reports` (preuves figées), file de signalements, décisions, suspension/réactivation, notification des décisions, runbook `content-abuse.md`.
- **Tests** : API (blocage effectif sur fil, invitations, messagerie), Playwright.
- **Critères de validation** : critère §15 « Messagerie » (bloquer/signaler) et « Administration » (signalement).
- **Retour arrière** : revert.

---

## Phase 7 — Direct

### LOT 28 — Speed Meeting : préparation
- **Objectif** : création, diffusion, ciblage, invitations, inscriptions, créneaux, rappels (CDC §9.4).
- **Dépendances** : LOT 25, LOT 21, LOT 18. *(Ne dépend pas du fournisseur live.)*
- **Livrables** : `live_events`, `live_slots`, `live_registrations`, invitations type `LIVE_EVENT` (individuelles et collectives), carte dans le fil et l'espace entreprise, notification urgente (consentement, portée, plafonds), liste d'attente, rappels, mode présentiel.
- **Tests** : unitaires (créneaux, liste d'attente), charge sur l'envoi, API.
- **Critères de validation** : l'entreprise crée un événement urgent, cible, notifie et gère les créneaux.
- **Retour arrière** : revert.

### LOT 29 — Brique salle vidéo 1:1
- **Objectif** : salle vidéo sécurisée réutilisable.
- **Dépendances** : **O-004** décidée (issue du LOT 07) ; LOT 09.
- **Livrables** : `LiveProvider` + adaptateur, `interview_sessions` (type `SPEED_MEETING`), jetons de salle nominatifs, écran d'appel (test caméra/micro, minuteur, audio seul, signaler/quitter), webhooks de présence.
- **Tests** : unitaires (fenêtre des jetons), intégration (webhooks), manuels sur réseau mobile.
- **Critères de validation** : deux participants autorisés communiquent ; un tiers ne peut pas entrer.
- **Retour arrière** : revert.

### LOT 30 — Speed Meeting : jour J
- **Objectif** : déroulement et décisions.
- **Dépendances** : LOT 28, LOT 29.
- **Livrables** : salle d'attente (WebSocket), check-in, ordre de passage, enchaînement, absences, décisions + notes, tableau de bord entreprise, lien vers les candidatures.
- **Tests** : machine à états, simulation multi-candidats, test manuel multi-appareils.
- **Critères de validation** : critère §15 « Speed Meeting » complet.
- **Retour arrière** : revert.

### LOT 31 — Entretien vidéo privé — **CONDITIONNEL A2**
- **Objectif** : entretien 1:1 planifié hors Speed Meeting.
- **Dépendances** : **validation écrite de A2** ; LOT 29, LOT 24.
- **Livrables** : modalité `VIDEO_IN_APP` sur `invitations` type `INTERVIEW`, créneaux proposés/choisis, `interview_sessions` type `PRIVATE_INTERVIEW`, rappels.
- **Tests** : unitaires, intégration, manuels.
- **Critères de validation** : un recruteur tient un entretien planifié avec un candidat.
- **Retour arrière** : désactivation de la modalité par paramètre + revert.

---

## Phase 8 — Compléments MVP

### LOT 32 — Annonces entreprise non payantes — **CONDITIONNEL A1**
- **Objectif** : annonces professionnelles modérées (CDC §7.5), **sans aucune sponsorisation payante**.
- **Dépendances** : **validation écrite de A1** (et reformulation du critère §15) ; LOT 18, LOT 17.
- **Livrables** : `announcements`, création, modération, affichage « Annonce entreprise » dans le fil et l'espace entreprise, statistiques simples (affichages, clics). **Exclus** : sponsorisation, ciblage publicitaire, budget, facturation, coût de campagne.
- **Tests** : API, Maestro, test « contenu lié à l'emploi / modération ».
- **Critères de validation** : critère §15 reformulé selon A1.
- **Retour arrière** : revert + migration descendante.

### LOT 33 — Administration complète
- **Objectif** : compléter les modules du CDC §10.
- **Dépendances** : LOT 27, LOT 25.
- **Livrables** : utilisateurs (recherche, historique), `content_pages`, textes légaux versionnés, **`admin_communications`** (bannière, in-app, push, respect des préférences), `app_settings` (durée vidéo, limites, versions minimales, pondérations), statistiques de base.
- **Tests** : Playwright ; audit de chaque changement ; respect des préférences.
- **Critères de validation** : tous les modules du tableau §10 opérationnels.
- **Retour arrière** : revert.

### LOT 34 — Analytics et observabilité complète
- **Objectif** : indicateurs du CDC §14.
- **Dépendances** : LOT 33 ; O-019 ; A14.
- **Livrables** : catalogue d'événements, `analytics_events` (pseudonyme stable), agrégats et tableau de bord admin, métriques vidéo/live, alertes (erreurs, latence, files, SMS, coûts).
- **Tests** : schéma des événements ; absence de PII vérifiée automatiquement.
- **Critères de validation** : chaque indicateur §14 calculable ou explicitement reporté (A14).
- **Retour arrière** : revert.

### LOT 35 — Confidentialité : export, suppression, conservation
- **Objectif** : droits des personnes (CDC §11, §15).
- **Dépendances** : LOT 27 (toutes les données existent) ; O-014.
- **Livrables** : export des données, suppression in-app en cascade (fournisseurs vidéo et auth compris), `data_requests`, purges programmées, runbook `data-subject-requests.md`.
- **Tests** : intégration (aucune donnée restante hors exceptions), réconciliation fournisseurs.
- **Critères de validation** : critère §15 « Suppression » traçable.
- **Retour arrière** : revert (purges désactivées par défaut jusqu'à validation).

---

## Phase 9 — Durcissement et lancement

### LOT 36 — Durcissement sécurité et performance
- **Objectif** : prêt pour la recette.
- **Dépendances** : lots MVP terminés ; O-024.
- **Livrables** : revue OWASP ASVS/MASVS, matrice d'autorisations complète, tests de charge, pentest si validé, corrections, runbook **`security-incident.md`**.
- **Tests** : campagne sécurité et charge ; exercice d'incident sur staging.
- **Critères de validation** : aucune anomalie bloquante ni majeure ouverte (§15.1).
- **Retour arrière** : corrections unitaires revertables.

### LOT 37 — Recette, stores, formation, reprise
- **Objectif** : procès-verbal de recette (CDC §17 étape 4) et livrables §16.
- **Dépendances** : LOT 36 ; maquettes validées.
- **Livrables** : plan de tests et résultats, liste des anomalies, fiches stores, déclarations de confidentialité, comptes de revue, **guide d'administration et session de formation** (§16), **`handover.md`** (reprise par un tiers, §12.3), documentation d'exploitation.
- **Tests** : recette de tous les parcours §15 sur staging et appareils réels ; **réinstallation par une personne tierce** à partir de la documentation seule.
- **Critères de validation** : PV de recette signé ; formation réalisée ; reprise démontrée.
- **Retour arrière** : sans objet (lot documentaire et de recette).

### LOT 38 — Mise en production contrôlée
- **Objectif** : lancement (CDC §17 étape 5).
- **Dépendances** : LOT 37 ; **O-001**, **O-013** acceptées ; démarches CNDP réalisées.
- **Livrables** : infrastructure de production (IaC), secrets de production, **restauration démontrée avant ouverture** (§15), soumission aux stores, données initiales (référentiels, textes légaux), surveillance renforcée, remise des accès et de la documentation.
- **Tests** : smoke tests, restauration, alertes.
- **Critères de validation** : apps publiées ; accès et documentation remis (§12.3) ; début de la garantie.
- **Retour arrière** : procédure de rollback documentée ; ouverture progressive.

---

## Travail en parallèle (hors code)

- Juridique : CNDP, hébergement et transferts (O-001), âge minimal (A10), conservation (O-014), CGU et confidentialité FR/AR, obligations de notification d'incident.
- Comptes au nom de Choof CV : dépôt, domaine, e-mail d'organisation, D-U-N-S, Apple Developer, Google Play (O-016).
- Conception UX/UI et maquettes (CDC §17 étape 2).
- Arbitrages A1–A14 ([MVP-SCOPE.md §4](MVP-SCOPE.md#4-arbitrages-de-périmètre-source-autoritaire)).

## Correspondance v0.1 → v0.2

| v0.1 | v0.2 | Changement |
|---|---|---|
| 01–03 | 01–03 | Magasin clé-valeur déplacé au LOT 09 (O-027) |
| — | 04 | **Nouveau** : staging minimal |
| 07 (spike fil) | 05 | Avancé, ne dépend que du LOT 01 |
| 12 (spike vidéo) | 06 | Avancé, ne dépend plus du staging |
| 25 (spike live) | 07 | Avancé, ne dépend plus du staging |
| 04 (schéma identité + référentiels) | 08 + 09 | Référentiels séparés de l'identité |
| 05 | 09 | Dépend de O-026 |
| 06, 08 | 10, 11 | — |
| 11 (staging) | 12 | Devient « staging complet » |
| 09–10, 13–15 | 13–17 | Visibilité des coordonnées (13) |
| 16–21 | 18–23 | — |
| — | 24 | **Nouveau** : invitations (à postuler, entretien, information) |
| 22–24 | 25–27 | — |
| 26 (entretien privé) | 29 + 31 | Brique vidéo 1:1 (29, MVP) / entretien privé **conditionnel A2** (31) |
| 27–28 | 28, 30 | Préparation Speed Meeting indépendante du fournisseur live |
| 29 (annonces) | 32 | **Conditionnel A1**, sans sponsorisation |
| 30–35 | 33–38 | Communications admin (33), incident (36), formation + reprise (37) |
