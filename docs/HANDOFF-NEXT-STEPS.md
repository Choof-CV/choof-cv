# CHOOF CV — Passation et prochaines étapes (13/10/2026)

Document de reprise pour le prochain outil ou développeur. Source de vérité : CDC v1.0 (18/09/2026). État de chaque
exigence : [DELIVERY-CHECKLIST.md](DELIVERY-CHECKLIST.md) ; décisions : [TECHNICAL-DECISIONS.md](TECHNICAL-DECISIONS.md).

> Reprise du 13/10/2026 dans CHOOFCV-auth : [préparation de préproduction](PREPRODUCTION-PREPARATION.md). TLS PostgreSQL et contrôle de configuration ajoutés ; déploiement et recette restent ouverts.

## 1. État

- **Code : toutes les fonctions obligatoires du CDC sont codées et testées.** Dernier commit fonctionnel : `41202e1`
  (équipe et partage), branche `feat/v1-mvp-lots-3f-10`, dépôt `Desktop\CHOOFCV-auth` (poussé sur GitHub
  `Choof-CV/choof-cv`).
- **Non fait (optionnel)** : espace recruteur web (§12.1 « recommandé », décision A5 de Hiba).
- **Évolutions hors MVP** (§4) : partenaires et écoles, rôles différenciés, sous-titres automatiques, IA, facturation.
- Tests au 13/10/2026 : API 280 unitaires, intégration (Testcontainers) verte par fichier, mobile 354, console 14.

## 2. Règles de travail à respecter

- Ne jamais mettre de secret dans le dépôt ni dans la conversation (fichiers hors dépôt, variables `*_FILE`).
- Paquets : versions exactes, publiées depuis plus de 24 h ; toute nouvelle licence validée par écrit
  (`license-policy.json`, `node scripts/licenses.mjs check`).
- Comptes ouverts au nom de Choof CV (§12.3), jamais par l'outil.
- Chaque changement de base : **nouvelle migration** (`apps/api/db/migrations`), jamais modifier une migration
  appliquée ; mettre à jour `test/integration/migrations.int.test.ts` (liste et tables).
- Ne pas commiter `apps/mobile/eas.json` modifié localement : il contient l'adresse **temporaire** du tunnel de démo
  (`build.preview.env.EXPO_PUBLIC_API_URL`).

## 3. Lancer en local (poste d'Omar)

- Services Docker (PostgreSQL, S3, Mailpit) dans WSL : démarrés depuis `Desktop\CHOOFCV` (`pnpm dev:up`).
- API : `C:\Users\omare\.choofcv\api.ps1` (lance `node dist/main.js` dans WSL avec `Desktop\CHOOFCV\.env`).
  Après une modification : `pnpm --filter @choofcv/api build`, puis relancer.
- Migrations sur la base de développement : `node db/cli.ts up` depuis `apps/api` (si l'ordre est bloqué par des
  migrations d'un autre dossier, appliquer sans contrôle d'ordre sur `choofcv_dev` uniquement).
- Mobile (Expo Go) : `EXPO_PUBLIC_API_URL=http://<IP du PC>:3000`, relais `apps/mobile/tools/lan-proxy.mjs`.
  L'IP du PC change souvent.
- Tests d'intégration (WSL) :
  `cd apps/api && node node_modules/vitest/vitest.mjs run --config vitest.integration.config.mts <fichiers>`.
  Lancer un fichier à la fois si d'autres tests tournent en parallèle (lenteur Docker → délais dépassés).
- Configuration locale déjà en place (hors dépôt) : SMTP Gmail de test, LiveKit (`LIVEKIT_*`, secret dans WSL
  `~/.choofcv/livekit/api_secret`), FFmpeg (`VIDEO_FFMPEG_PATH`).

## 4. Prochaines étapes, dans l'ordre

### A. Comptes (Choof CV)
1. **Apple Developer** (99 $/an) → version iPhone, App Store, push APNs (`APNS_*`).
2. **Google Play** (25 $) → publication Android ; **Firebase** (FCM) → push Android (`FCM_SERVICE_ACCOUNT_FILE`).
3. **Twilio** → SMS (`TWILIO_*`, D-060).
4. **Hébergeur** + **nom de domaine** (comparatif : [CHIFFRAGE-ET-FOURNISSEURS.md](CHIFFRAGE-ET-FOURNISSEURS.md),
   Scaleway Paris conseillé). Déjà faits : Expo (`choofcv` / `choofcv-app`, projet
   `a7e521fe-9280-4b8e-9e27-1140ae5e42ad`), LiveKit Cloud (`choof-cv`, UE Francfort), e-mail de test.

### B. Décisions de Hiba
5. Validation des **maquettes** (maquette noir et blanc publiée en artefact).
6. **Textes légaux** (CGU, confidentialité, consentements) + **avis juridique** : transfert hors Maroc
   (loi 09-08, CNDP), brevets H.264.
7. **A12** (coordonnées des candidats), **O-014** (conservation et effacement), **O-038** (plafond d'offres non
   vérifiées), **O-015** (relecture arabe), **A5** (espace recruteur web).

### C. Livraison (dès l'hébergeur et les comptes)
8. **Préproduction** : images `apps/api/Dockerfile` (API avec FFmpeg) et `--target migrate` ;
   [DEPLOIEMENT-ET-REPRISE.md](DEPLOIEMENT-ET-REPRISE.md) ; planifier `dist/backup.js create` et refaire
   l'exercice de restauration ([BACKUP-RESTORE.md](BACKUP-RESTORE.md)).
9. Fixer `EXPO_PUBLIC_API_URL` (HTTPS de la préproduction) dans l'environnement EAS, puis
   `eas build --profile preview` (Android et iOS). La vidéo en direct ne fonctionne que dans ces versions installables
   (absente d'Expo Go).
10. Configurer les secrets de production : SMTP du domaine, Twilio, APNs/FCM, LiveKit (nouvelle clé), S3, base.
11. **Recette** des 11 parcours ([PLAN-DE-RECETTE.md](PLAN-DE-RECETTE.md)) sur les appareils de
    [APPAREILS-COMPATIBLES.md](APPAREILS-COMPATIBLES.md) ; corriger (aucune anomalie bloquante ni majeure ouverte).
12. **Procès-verbal** signé par Hiba ; **remise** des comptes et accès ; **formation**
    ([GUIDE-ADMINISTRATION.md](GUIDE-ADMINISTRATION.md)) ; publication sur les stores ; **garantie 60 jours**.

## 5. Points d'attention connus

- À vérifier sur appareil (jamais essayés en réel) : écran d'appel vidéo, directs (vidéo), push, SMS, version iOS.
- L'APK Android du 13/10/2026 ne contient pas les directs ni l'équipe : refaire un build.
- Un autre processus a lancé des tests dans `Desktop\CHOOFCV` (dossier distinct) : éviter que deux outils modifient
  le même projet en parallèle.
- Projet **LiveKit** : clé `APIwxVRweKkiNvz` en service (la première clé, exposée, a été supprimée) ; en production,
  créer une nouvelle clé dédiée.
