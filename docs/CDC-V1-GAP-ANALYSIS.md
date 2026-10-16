# CHOOF CV — comparaison CDC / code et préparation de la V1 testable

Date : 7 octobre 2026. Source : CDC Hiba Ghiati, version 1.0 du 18 septembre 2026, texte joint à la conversation. Dépôt examiné : branche `poc/feed-perf`, commit `600169c`.

> État actuel après restauration et intégration métier : voir [CDC-V1-CURRENT-AUDIT.md](CDC-V1-CURRENT-AUDIT.md). Les conclusions ci-dessous sont historiques et ne doivent pas être utilisées comme état actuel de livraison.

> Audit de référence réalisé avant l'ajout demandé ensuite du module Speed Meeting. Une démonstration locale a depuis été ajoutée : voir [SPEED-MEETINGS.md](SPEED-MEETINGS.md) pour les fonctions implémentées et les limites restantes avant livraison.

> Lots suivants : [comptes réels et PostgreSQL](IDENTITY-POSTGRES.md), puis [parcours mobile de recette](MOBILE-RECRUITMENT.md). Les états « absent » ci-dessous décrivent l'audit initial ; consulter ces comptes rendus pour l'avancement et les limites actuelles.

## Conclusion

Le dépôt contient un socle technique, une documentation de cadrage et un prototype de fil vidéo. Il ne contient pas encore les parcours métier nécessaires à une V1 MVP testable par des candidats, recruteurs et administrateurs. La livraison fonctionnelle à Mme Hiba n'est donc pas prête.

Un document de conception, un module technique ou un test unitaire vert ne constitue pas une fonctionnalité livrée. Selon le CDC §15, il faut un fonctionnement sur l'environnement de test, les règles métier, les maquettes validées, l'absence d'anomalie bloquante et la documentation.

Cette analyse porte sur les fichiers locaux et les contrôles indiqués ci-dessous. Elle ne certifie ni un environnement externe, ni les comptes cloud/stores, ni des appareils physiques. Aucun pourcentage d'avancement n'est donné : les tâches ont des charges très différentes et le périmètre comporte encore des décisions ouvertes.

## Ce qui existe réellement

| Élément | Preuve dans le dépôt | Limite pour la livraison |
| --- | --- | --- |
| Monorepo pnpm/Turborepo, TypeScript, ESLint, Prettier | `package.json`, `packages/config`, `turbo.json` | Socle de développement, pas application métier |
| Configuration locale PostgreSQL, S3 et messagerie de test | `compose*.yaml`, `infra/docker`, `scripts/dev-services.*` | Configuration présente ; services non démarrés pendant cet audit |
| API NestJS, configuration validée, logs corrélés, erreurs normalisées, Helmet et versionnement | `apps/api/src` | Aucun module métier dans `app.module.ts` |
| Contrôle de santé PostgreSQL et documentation OpenAPI | `health/health.controller.ts`, `openapi/openapi.ts` | Seul contrôleur applicatif : `GET /health`. Les contrôleurs dans les tests sont des fixtures |
| Processus worker et arrêt propre | `worker/worker-lifecycle.service.ts` | Heartbeat uniquement ; aucun traitement de travaux |
| Dockerfile et workflow CI | `apps/api/Dockerfile`, `.github/workflows/ci.yml` | Configuration présente ; exécution distante de CI non vérifiée ici |
| Tests du socle et de l'outillage | `apps/api/test`, `scripts/*.test.mjs` | Aucun scénario métier candidat/recruteur/admin |
| POC mobile Expo/React Native | `apps/feed-poc/App.tsx`, `src/feed` | Un écran de test, sans navigation ni authentification |
| Défilement vertical et gestion des lecteurs vidéo HLS | `FeedScreen.tsx`, `FeedItem.tsx`, `playerPool.ts` | Catalogue synthétique local ; aucun vrai profil candidat ni favoris persistants |
| Instrumentation et outils de performance vidéo | `src/metrics`, `tools`, `docs/poc/feed-perf.md` | Le rapport déclare qu'aucune mesure Android/iPhone n'a été réalisée |
| Cadrage, périmètre, décisions, roadmap, runbook et politique de licences | `docs`, `CONTRIBUTING.md`, `license-policy.json` | Propositions et décisions ouvertes ne valent pas acceptation de Hiba |

Le README sous-décrit l'état actuel : il annonce encore LOT 01, alors que le squelette API et le POC sont présents. Inversement, l'existence du POC ne permet pas de déclarer le fil recruteur livré.

## Matrice des écarts fonctionnels

**Absent** signifie : aucune implémentation métier trouvée dans ce dépôt. **Partiel** signifie : un élément technique existe, mais le parcours CDC reste indisponible.

| Module / CDC | État | À construire pour une V1 conforme |
| --- | --- | --- |
| Inscription et connexion (§6.1, §7.1, §11) | Absent | Candidat/recruteur, vérification par code, sessions, récupération, limitation des tentatives, contrôle des rôles |
| Consentements et textes légaux (§6.1, §11) | Absent | Acceptation explicite et conservation de la version/date ; affichage des textes |
| Français, arabe et RTL (§6.1, §12.2) | Absent | Traductions et navigation complète dans les deux langues ; RTL vérifié |
| Profil candidat (§6.2) | Absent | Identité, ville/mobilité, métier, expériences, formations/certifications, compétences, langues/niveaux, disponibilité, contrats, photo et PDF facultatifs |
| Confidentialité (§5, §6.2, §7.1) | Absent | Profil visible/masqué/après candidature ; accès aux coordonnées contrôlé côté serveur |
| Création CV vidéo (§6.3) | Absent | Capture/import, permissions caméra/micro, guide, aperçu, reprise, titre/tags/métier, contrôle 9:16 et durée configurable |
| Traitement et publication vidéo (§6.3, §12) | Partiel technique | Upload, compression/encodage, miniature, traitements worker, états brouillon/traitement/publié/refusé/archivé, erreurs, accès privé/signé et diffusion adaptative |
| Profil entreprise (§7.1, §7.5) | Absent | Représentant, identité, logo, secteur, ville, taille, description, site/réseaux, page et offres actives |
| Vérification entreprise (§7.1, §10) | Absent | Validation manuelle admin et restrictions effectives avant vérification |
| Gestion des offres (§7.4) | Absent | Créer/publier/modifier/dupliquer/suspendre/clôturer ; critères obligatoires/souhaités, contrat, lieu et date limite |
| Recherche d'emploi (§6.4) | Absent | Liste recommandée, recherche et filtres métier/ville/contrat/expérience ; détail d'offre |
| Fil recruteur (§7.2) | Partiel POC | Vrais profils autorisés, critères objectifs affichés, lecture/pause/son, profil complet, pagination, préchargement, anti-répétition |
| Filtres recruteur (§7.3) | Absent | Métier/secteur/compétences, localisation/mobilité/télétravail, expérience, disponibilité, contrats, langues/niveaux, formation |
| Favoris et invitations (§6.4, §7.2) | Absent | Sauvegarde persistante profils/offres, ignorer, inviter à postuler, droits d'accès |
| Matching explicable (§8) | Absent | Score structuré, pondérations administrables, raisons conservées, tri/recommandations ; exclusion des données sensibles |
| Candidatures candidat (§6.4) | Absent | Choix vidéo/PDF, candidature, suivi envoyé/consulté/présélectionné/entretien/retenu/refusé/retiré ; retrait |
| Gestion des candidatures recruteur (§7.4) | Absent | Liste par offre, transitions de statut autorisées, historique, notes privées, export autorisé, invitations et demandes d'information |
| Messagerie (§9.1) | Absent | Conversations autorisées, texte, pièces jointes limitées, messages système, archivage, anti-spam, blocage et signalement ; conservation des preuves |
| Notifications (§9.2) | Absent | In-app, push, événements transactionnels e-mail/SMS selon besoin ; préférences, rappels et suivi des erreurs |
| Speed Meetings / urgent (§9.4) | Absent | Création, critères, diffusion, ciblage et consentement push, invitations, confirmation, éligibilité, capacité, attente, désinscription, créneaux et rappels |
| Déroulement Speed Meeting (§9.4) | Absent | Salle d'attente, présence, ordre de passage, vidéo 1:1 courte, absences, décisions et tableau de bord ; mode présentiel |
| Administration web (§10) | Absent | Console responsive sécurisée pour utilisateurs, entreprises, vidéos, signalements, référentiels, FAQ/textes/bannières/notifications, paramètres et statistiques |
| Signalement/blocage/modération (§9–§11) | Absent | Motifs, urgence, pièces/preuves, traitement, décisions, retrait, notifications et journal d'audit |
| Statistiques produit (§14) | Absent | Acquisition/vérification, activation, vues/recherches/favoris/messages, candidatures/entretiens, modération et conversion |
| Mesure technique (§12, §14) | Partiel | Logs API et instrumentation POC présents ; monitoring produit, crashs, disponibilité, alertes et indicateurs d'upload à intégrer |
| Données et droits (§11) | Absent | Export, demande de suppression traçable, conservation/minimisation, journal des actions sensibles |
| Base métier et migrations (§12–§13) | Absent | Schéma implémenté/versionné : utilisateurs, profils, vidéos, entreprises, offres, candidatures, conversations, favoris, signalements, événements |
| Sauvegarde et restauration (§11, §15) | Non démontré | Automatisation, procédure de restauration et preuve d'une restauration réussie ; volume Docker persistant insuffisant |
| Préproduction et applications livrables (§12, §16) | Non démontré | Environnement de test séparé et accessible, apps métier installables Android/iOS, comptes de recette, données de test et procédure d'installation |
| Recette et transfert (§15–§16) | Partiel documentaire | Maquettes validées, tests métier/E2E, résultats/anomalies, accès remis, documentation finale, formation admin et reprise par un tiers |

## Décisions de périmètre à fermer

Le CDC fourni reste la référence. `MVP-SCOPE.md` v0.2 est un cadrage explicitement non définitif ; ses arbitrages A1–A14 sont indiqués comme ouverts. Il ne peut pas retirer un critère du CDC à lui seul.

1. **Publicité / annonces** : §4 place les options sponsorisées en évolution, mais §15 exige une campagne sponsorisée identifiée, ciblée et mesurable. Il faut un accord écrit sur le critère de recette : annonces professionnelles gratuites pour V1, ou campagne sponsorisée incluse. Le ciblage/les résultats ne doivent pas être écartés automatiquement sous prétexte que la facturation est post-MVP.
2. **Direct** : Speed Meeting et recrutement urgent sont explicitement MVP obligatoire. Les entretiens privés et lives/pitchs un-vers-plusieurs sont décrits au §9.3 ; le détail de leur livraison doit être confirmé, sans présenter leur exclusion comme déjà validée.
3. **Web recruteur** : recommandé au §12.1 et à arbitrer au §19. La console web admin, elle, est obligatoire.
4. **Partage dans l'équipe** : action demandée au §7.2, alors que les collaborateurs sont post-MVP. Définir le comportement attendu en V1.
5. **Sous-titres manuels** : souhaitables ; automatiques explicitement en évolution.
6. **Règles métier** : modération avant/après publication, défaut de visibilité des coordonnées, compte à rôle unique ou multiple, plafonds gratuits, durée vidéo, critères d'éligibilité et droits de messagerie.
7. **Conditions de livraison** : appareils/versions OS, maquettes, hébergement, propriété des comptes, services/coûts autorisés, conservation et responsabilités d'exploitation. La conformité juridique n'est pas certifiée par cet audit de code.

## Ordre proposé pour terminer la V1

Les lots détaillés existent déjà dans `DEVELOPMENT-ROADMAP.md`. Le séquencement ci-dessous est une proposition d'exécution, pas un nouveau devis ni une estimation de délai.

1. Fermer les arbitrages qui changent la recette ; terminer la validation du POC vidéo sur appareil et le choix de la solution vidéo/live. Installer un staging de démonstration.
2. Implémenter migrations, authentification, rôles, consentements et base des apps mobile/admin avec FR/AR/RTL.
3. Construire profils candidat/entreprise, vérification, confidentialité, référentiels et paramètres admin.
4. Livrer capture/import/upload/traitement/modération/publication CV vidéo et fil recruteur avec recherche/filtres/favoris/matching.
5. Livrer offres, candidatures, historique partagé, notes/export et invitations.
6. Livrer messagerie autorisée, blocage/signalements et notifications ; connecter les décisions de modération.
7. Livrer Speed Meetings complets et recrutement urgent ; intégrer les fonctions conditionnelles acceptées.
8. Compléter analytics, suppression/export, sauvegardes/restauration, monitoring et documentation. Ces exigences doivent être intégrées aux modules dès leur construction.
9. Faire la recette sur Android/iPhone et connexion mobile moyenne, corriger les anomalies, puis préparer les accès et la remise à Mme Hiba.

La solution vidéo/live influence l'architecture et les coûts ; elle doit être éprouvée avant de construire toute l'expérience dessus. Les parties gratuites et réversibles peuvent progresser sans attendre les décisions commerciales qui ne les affectent pas.

## Checklist pour déclarer « V1 MVP testable »

Un build qui compile ne suffit pas. Chaque ligne doit avoir une preuve reproductible sur la version livrée.

- [ ] Hiba dispose d'une URL admin et de versions Android/iOS installables reliées au staging.
- [ ] Comptes de test candidat, recruteur non vérifié, recruteur vérifié et admin ; données et notice de démonstration.
- [ ] Inscription, code, session, récupération, rôle et consentements vérifiés.
- [ ] Profil candidat complet ; les trois niveaux de visibilité sont respectés par l'API et les médias.
- [ ] Enregistrement ET import vidéo, aperçu, publication, récupération après relancement ; erreurs réseau compréhensibles.
- [ ] Traitement, miniature, durée/format, modération, refus motivé et retrait fonctionnels.
- [ ] Fil de vraies vidéos autorisées, critères visibles, filtres actifs et favoris persistants.
- [ ] Entreprise vérifiée/non vérifiée : droits et restrictions contrôlés.
- [ ] Offre créée/publiée/modifiée/dupliquée/suspendue/clôturée ; recherche candidat cohérente.
- [ ] Candidature avec vidéo choisie et PDF optionnel ; statuts synchronisés chez les deux parties, retrait et notes privées.
- [ ] Matching expliqué et pondérations testées sans critères sensibles.
- [ ] Messagerie autorisée, pièces jointes bornées, archivage, blocage, signalement et conservation des preuves.
- [ ] In-app/push et messages transactionnels reçus sur appareils ; préférences respectées.
- [ ] Speed Meeting complet : inscription/capacité/attente, invitation, rappels, créneaux, salle d'attente, vidéo, absence et décision ; urgence ciblée.
- [ ] Administration : vidéo, entreprise et signalement traités ; utilisateurs, référentiels, contenus et paramètres gérables.
- [ ] Publicité/direct/web recruteur testés selon les arbitrages écrits, ou report explicitement accepté.
- [ ] Export/suppression traçables, permissions et isolement des données testés.
- [ ] Restauration d'une sauvegarde démontrée ; staging séparé de la production.
- [ ] FR/AR/RTL et performance validés sur les appareils/versions convenus et réseau mobile moyen.
- [ ] Tests critiques, PV de recette, documentation, accès/propriété et formation prêts ; aucune anomalie bloquante ou majeure ouverte.

Le terme « 100 % testable » désigne ici la couverture de tous les parcours du périmètre accepté avec une version accessible et des preuves de recette. Il ne signifie pas une garantie d'absence de tout bug.

## Contrôles de cet audit

- Inspection du CDC fourni, des fichiers source, des manifests, de la configuration CI, du périmètre et de la roadmap ; recherche des contrôleurs et du schéma SQL.
- `pnpm.cmd test` : succès (3 tâches). API : 32 tests réussis, résultat rejoué du cache Turbo. POC : 99 tests, 98 réussis et 1 ignoré sous Windows. Tests racine également réussis.
- `pnpm.cmd typecheck` : succès (4 tâches) ; résultats API/config issus du cache Turbo.
- Tests Docker/PostgreSQL d'intégration, build natif, tests physiques, déploiement externe, performance réelle et restauration non exécutés pendant cet audit.
- Aucune modification du code métier ; seul ce rapport est ajouté.
