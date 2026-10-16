# CHOOF CV — audit d'avancement du CDC

Date : **14 octobre 2026**. Référence : cahier des charges fonctionnel et technique v1.0 du **18 septembre 2026**, fourni dans le fichier « Pasted text.txt » de cette conversation.

> Suivi après cet audit : les médias image/vidéo des annonces entreprise ont été implémentés. Voir [CAMPAIGNS-MEDIA.md](CAMPAIGNS-MEDIA.md) pour le parcours, la migration et la validation. Les tableaux ci-dessous conservent les constats de l'audit initial.

## Verdict

**Une grande partie des fonctions métier du MVP est implémentée. Le CDC complet n'est pas encore livré ni réceptionnable pour le lancement.** Les parcours candidat/recruteur, le fil vidéo, la recherche, les candidatures, la messagerie, le matching de base et le métier des Speed Meetings sont présents. La console d'administration, la modération, les contenus, les paramètres et les demandes de données sont désormais raccordés.

Le travail restant concerne les intégrations de production, certains écarts fonctionnels, la qualification sur appareils, l'exploitation et la remise d'une version complète du code. Aucun pourcentage d'avancement n'est donné : une fonction écrite, un service réellement opérationnel et un livrable réceptionné représentent des niveaux différents.

## Méthode et limites

- Inspection de l'arbre de travail actuel de `C:\Users\omare\Desktop\CHOOFCV`, y compris les fichiers modifiés et non suivis : écrans, navigation, adaptateurs clients, modules montés, contrôleurs, règles métier, SQL, fournisseurs, configuration et tests.
- Le chemin d'identité réellement utilisé a été suivi ; les anciens contrôleurs présents mais non montés n'ont pas été comptés comme disponibles.
- Les anciens audits et README ont servi de pistes. Ils comportent des informations dépassées, notamment sur l'administration et les campagnes.
- Tests et contrôles TypeScript relancés pendant cet audit ; résultats ci-dessous. Aucun code applicatif corrigé, aucun déploiement ni modification de compte réel effectué.
- Pas de recette visuelle authentifiée, de test sur téléphone, d'appel audiovisuel réel, de réception push réelle ni de test de charge dans cette session.
- Les tests PostgreSQL n'ont pas pu exécuter leurs scénarios : échec de préparation lié au fichier du mot de passe local. Les résultats historiques du 13 octobre ne sont pas présentés comme des résultats du jour.

**Légende :**

| Statut | Sens |
|---|---|
| **Fait dans le code** | Interface et serveur/règles nécessaires sont implémentés et raccordés. La réception selon le §15 reste à effectuer. |
| **Partiel** | Une base existe, avec un manque, un écart ou une intégration encore conditionnelle. |
| **Pas encore fait** | Aucune implémentation du besoin n'a été trouvée dans le périmètre inspecté. |
| **À démontrer** | Une preuve d'environnement, d'appareil, d'accès, de document ou d'accord externe est nécessaire. L'absence de preuve dans le dépôt ne prouve pas l'absence hors dépôt. |

## 1. Parcours candidat

| CDC | Besoin | Statut | Ce qui existe / ce qui reste |
|---|---|---|---|
| §6.1 | Inscription candidat/recruteur, vérification par code, connexion et récupération | **Partiel** | E-mail, OTP, rôles et récupération implémentés. Fournisseurs courants limités à Mailpit/outbox locaux ; authentification expressément interdite en production avec cette configuration. |
| §6.1 | Inscription par téléphone | **Pas fonctionnelle dans le chemin actif** | Le formulaire propose le téléphone/SMS, mais son adaptateur envoie l'identifiant dans le champ `email`, validé comme une adresse e-mail. Le CDC autorise téléphone **ou** e-mail : l'absence du téléphone n'est pas seule bloquante, mais la promesse actuelle du formulaire doit être corrigée ou raccordée. |
| §6.1, §11 | Consentements explicites et versionnés | **Fait dans le code** | Documents affichés, consentements enregistrés, versions/empreintes/contenus exacts conservés et refus des documents obsolètes. Textes définitifs approuvés à démontrer ; un contenu de recette explicitement marqué reste disponible en repli. |
| §5, §6.1, §12.2 | Français/arabe, choix de langue et RTL | **Fait dans le code ; recette à démontrer** | Catalogues FR/AR complets, préférences persistantes et changement de direction. Validation de l'affichage et des transitions sur Android/iPhone encore nécessaire. |
| §6.2 | Identité, titre, ville, mobilité, disponibilité et types d'emploi | **Fait dans le code** | Profil progressif, contrôles de données et indicateur de complétude. |
| §6.2 | Expériences, formations/certifications, langues/niveaux et compétences | **Fait dans le code** | Édition des sections, référentiels et proposition de compétence avec validation/refus administrateur. |
| §6.2 | Photo facultative et CV PDF | **Fait dans le code** | Import/capture, remplacement/suppression, contrôle des fichiers et accès privé. Le stockage doit être configuré. |
| §6.2 | Visibilité visible/masquée/après candidature | **Fait dans le code** | Règles appliquées au fil, aux détails et aux médias, avec exclusions des comptes suspendus/blocages. Le mode après candidature autorise aussi certaines inscriptions à un Speed Meeting : extension à valider. |
| §5, §7.1 | Contrôle indépendant des coordonnées | **Partiel** | Visibilité du profil et préférences de notifications présentes. Aucun réglage opérationnel indépendant de partage des coordonnées ni circuit complet d'accès après vérification d'entreprise identifié ; un PDF peut lui-même contenir ces coordonnées. |
| §6.3 | Capture/import du CV vidéo, aperçu et recommencer | **Fait dans le code ; recette native à démontrer** | Caméra/galerie système, aperçu, réessai et remplacement. Le guide en cinq étapes est affiché avant la capture ; il n'est pas superposé à la caméra système. |
| §6.3 | Titre, métier, compétences, miniature, durée administrable et statuts | **Fait dans le code** | Métadonnées, paramètres min/max modifiables par l'admin, traitement de fond et états brouillon/traitement/publié/refusé/archivé. |
| §6.3, §12.1 | Compression et encodage automatiques | **Partiel / conditionnel** | Véritable processeur FFmpeg avec transcodage H264/AAC, réduction de taille et miniature. Sans `VIDEO_FFMPEG_PATH`, le serveur utilise seulement un processeur de vérification. FFmpeg n'est pas installé dans l'image API actuelle. |
| §6.3 | Vidéo verticale 9:16 | **Écart au CDC** | Le code accepte désormais paysage, carré et portrait et conserve les proportions. Faire valider ce changement ou imposer/convertir le format prévu. |
| §6.3 | Sous-titres | **Pas encore fait** | Aucune saisie/correction manuelle ni génération automatique trouvée. La génération automatique est une évolution ; le manuel est souhaitable dans le CDC. |
| §6.4 | Recherche d'emploi et recommandations | **Fait dans le code** | Filtres mots-clés/métier/localisation/contrat/expérience, fiches d'offres et recommandations structurées. Qualification des règles de matching détaillée plus bas. |
| §6.4 | Postuler, choisir vidéo/PDF, suivi, favoris et retrait | **Fait dans le code** | Candidature avec snapshots, historique et sept statuts attendus, offres enregistrées et retrait. Nouvelle candidature après retrait interdite et retrait limité avant décision finale : choix métier à confirmer. |

Preuves principales : [identité](../apps/api/src/identity/controller.ts), [adaptateur d'authentification actif](../apps/mobile/src/services/auth/recipeAuthApi.ts), [profil](../apps/api/src/restored/candidate-profile/candidate-profile.schemas.ts), [sections](../apps/api/src/restored/candidate-profile/candidate-sections.schemas.ts), [vidéo](../apps/api/src/restored/candidate-profile/candidate-video.service.ts), [processeur FFmpeg](../apps/api/src/restored/media/local-video-processor.ts), [choix du processeur](../apps/api/src/restored/media/media.module.ts), [candidatures](../apps/api/src/restored/candidate-jobs/candidate-jobs.service.ts).

## 2. Parcours recruteur et entreprise

| CDC | Besoin | Statut | Ce qui existe / ce qui reste |
|---|---|---|---|
| §7.1 | Représentant et fiche entreprise complète | **Partiel** | Informations, secteur, ville, taille, description, site/réseaux et édition présents. Logo enregistré côté entreprise, mais non transmis au chemin utilisé par l'espace candidat. |
| §7.1, §10 | Vérification manuelle et restrictions | **Fait dans le code** | Validation/refus/restriction, historique, notifications, plafonds avant vérification et suspension d'offres lors des restrictions. |
| §7.2 | Fil vidéo, lecture/pause/son et profil complet | **Fait dans le code** | Fil paginé, informations professionnelles visibles et préchargement de la vidéo suivante. Performance réelle à mesurer. |
| §7.2 | Favoris, ignorer, signaler, partager et inviter | **Fait dans le code** | Persistance, anti-répétition, partage interne, invitations et contrôle de visibilité. Signalement accessible dans le détail du profil. |
| §7.3 | Recherche et filtres candidats | **Fait dans le code** | Métier/secteur/compétences, localisation/mobilité/télétravail, expérience/responsabilité, disponibilité, contrats, langue/niveau et formation/certification. |
| §7.4 | Créer/modifier/publier/dupliquer/pause/clôture des offres | **Fait dans le code** | Cycle complet et critères obligatoires/souhaités. |
| §7.4 | Pipeline, notes internes, CSV et invitations | **Fait dans le code** | Statuts/historique, notes privées, export autorisé, demande d'information et invitation entretien. Entretiens classiques limités au présentiel/téléphone ; vidéo traitée dans les Speed Meetings. |
| §7.5 | Espace entreprise côté candidat | **Partiel** | Présentation, offres, événements et annonces. Raccordement du logo à corriger ; listes limitées aux vingt premières offres/événements sans pagination complète de cet espace. |
| §7.5, §15 | Annonces/campagnes professionnelles et sponsorisées | **Partiel** | API effectivement montée, texte, CTA, fin de diffusion, ciblage professionnel, mention sponsorisée, retrait par le personnel et métriques dédupliquées. Images/vidéos de campagne absentes. Facturation/coût absents ; coût conditionnel dans le CDC. |
| §4, §7.1 | Collaborateurs et rôles entreprise | **Partiel — évolution** | Invitations/acceptation, rôles propriétaire/membre et partage privé déjà présents. Retrait d'un collaborateur, changement de rôle, transfert de propriété et permissions fines absents ; invitations e-mail encore locales. |
| §12.1 | Espace recruteur web responsive | **Fait dans le code ; recette visuelle à démontrer** | Portail desktop/mobile, FR/AR, offres/candidatures/messages/équipe/Speed Meetings/campagnes et visio navigateur. |

Preuves principales : [offres et candidatures recruteur](../apps/api/src/restored/recruiter/recruiter.controller.ts), [pipeline](../apps/api/src/restored/recruiter/recruiter-applications.service.ts), [recherche](../apps/api/src/restored/recruiter/recruiter-discovery.schemas.ts), [équipe](../apps/api/src/restored/team/team.service.ts), [campagnes](../apps/api/src/restored/campaigns/campaigns.service.ts), [portail web](../apps/mobile/src/web/RecruiterWebShell.tsx).

**Logo : écart de raccordement précis.** L'upload courant écrit `logo_bytes/logo_metadata` dans l'identité ([mobile-service.ts](../apps/api/src/identity/mobile-service.ts), ligne 331). La [passerelle](../apps/api/src/restored/business-identity-bridge.ts), ligne 153, synchronise la fiche sans son logo. L'espace candidat lit `logo_key/logo_mime` dans le schéma métier ([company-space.repository.ts](../apps/api/src/restored/company-space/company-space.repository.ts), lignes 86 et 137), et sa route média refuse une clé absente. Ce constat vient du flux de code ; le défaut n'a pas été capturé sur téléphone dans cette session.

**Arbitrage du CDC :** le §4 range les options sponsorisées/annonces avancées dans les évolutions, tandis que le §15 inclut une campagne sponsorisée dans la recette. Fixer par écrit le format exigé au lancement. La facturation, les abonnements et l'automatisation avancée restent des évolutions en l'absence de décision contraire.

## 3. Matching, messagerie, notifications et direct

| CDC | Besoin | Statut | Ce qui existe / ce qui reste |
|---|---|---|---|
| §8 | Score explicable, six critères, pondérations administrables et raisons conservées | **Fait dans le code** | Pondérations initiales 30/20/15/15/10/10, versions, composantes et explications persistées. Tri conserve les profils autorisés même à score nul ; aucune utilisation de photo/sexe/origine trouvée dans le moteur. |
| §2, §8 | Qualité du score et prise en compte des préférences | **Partiel** | Préférences de contrat/télétravail absentes des features du score. Offre avec télétravail possible reçoit le plein score localisation sans vérifier cette préférence. Périodes d'expérience simultanées additionnées, pouvant gonfler les années et le classement. Recette numérique à renforcer. |
| §9.1 | Messagerie autorisée, texte/pièces jointes, système, archive/blocage/signalement | **Fait dans le code MVP** | Relation contrôlée, fichiers privés, anti-spam et preuves figées pour signalements. Actualisation par polling : conversation 5 s, liste 20 s ; latence à qualifier. |
| §9.2 | Notifications dans l'application | **Fait dans le code** | Messages, invitations, candidatures/statuts, réunions, modération, non-lus et préférences. |
| §9.2 | Push Android/iPhone | **Partiel / à démontrer** | Vrais transports FCM/APNs, appareils, permissions, retries et consentements codés. Livraison sur appareils ouverts/en arrière-plan/fermés, credentials et signatures de production non validés ici. |
| §9.2 | E-mails/SMS transactionnels réels | **Partiel** | Vérification/récupération et invitations traitées localement. Pas de fournisseur d'identité production raccordé ; SMS absent du chemin courant. |
| §9.4 | Speed Meetings et recrutement urgent | **Fait dans le code métier ; intégrations partielles** | Création/critères/créneaux/places, invitations, éligibilité, attente/promotion, consentement urgent, rappels, salle d'attente, présence/absences, décisions et tableau de bord. Vidéo et push réels à réceptionner. |
| §9.3 | Entretiens vidéo privés dans un Speed Meeting | **Partiel pour livraison** | Véritable intégration LiveKit native/web, autorisation backend et salle à deux participants. Fournisseur activé seulement si configuré ; appel réel, reconnexion et réseau mobile à tester. |
| §9.3 | Entretiens vidéo indépendants, pitchs et lives avec spectateurs | **Pas encore fait** | Aucun parcours de visio indépendant des Speed Meetings, pitch candidat en direct ou diffusion publique avec spectateurs trouvé. Clarifier le périmètre exact des événements emploi en direct. |

Preuves : [moteur matching](../apps/api/src/restored/matching/matching.engine.ts), notamment lignes 64, 209 et 235 ; [expérience calculée](../apps/api/src/restored/recruiter/recruiter-discovery.repository.ts), ligne 54 ; [messagerie](../apps/api/src/restored/messaging/messaging.service.ts) ; [FCM/APNs](../apps/api/src/restored/notifications/native-push-provider.ts) ; [métier réunions](../apps/api/src/restored/speed-meetings/speed-meetings.service.ts) ; [LiveKit](../apps/api/src/restored/speed-meetings/livekit-provider.ts).

## 4. Administration, données et indicateurs

| CDC | Besoin | Statut | Ce qui existe / ce qui reste |
|---|---|---|---|
| §10 | Console responsive et permissions ADMIN/MODERATOR | **Fait dans le code** | Console React, sessions privées, rôles serveur et accès selon le rôle. Recette visuelle authentifiée à effectuer. |
| §10 | Utilisateurs, entreprises, vidéos et signalements | **Fait dans le code** | Recherche, suspension/réactivation avec révocation, vérification/restrictions, file vidéo après publication, refus/retrait motivé, preuves/pièces, traitement et historique. |
| §10 | Référentiels, contenus, FAQ/aide/règles/légal et communications | **Fait dans le code** | Administration FR/AR, propositions de compétences, brouillon/publication, versions figées, bannières et annonces administratives. Contenus métier/juridiques approuvés à fournir ou démontrer. |
| §10 | Durée vidéo, limites, poids matching et versions minimales | **Fait dans le code** | Édition administrateur et journalisation. |
| §11, §15 | Export personnel | **Fait dans le code** | Export JSON du compte connecté avec données métier/consentements, sans mots de passe, jetons ni clés de stockage ; demande tracée. |
| §11, §15 | Suppression du compte et conservation | **Partiel** | Confirmation du mot de passe, désactivation/révocation immédiates, suivi admin, effacement candidat dans les deux schémas et reprise des suppressions de médias. Entreprise associée, preuves de signalement et certains historiques bloquent l'effacement pour revue de conservation. Politique et traitement de ces dossiers, délais et purge des sauvegardes à finaliser. |
| §13, §14 | Modèle métier et événements pseudonymisés | **Fait dans le code** | Entités principales/migrations, historique/preuves et événements avec pseudonyme stable. |
| §10, §14 | Statistiques et conversion | **Partiel** | Tableau général déjà présent : inscriptions/origine/vérification, activation, engagement, recrutement, modération et mesures API. Complétude réelle, définitions de périodes, coût d'acquisition et crashs mobiles incomplets ; détails ci-dessous. |

Preuves : [modules réellement montés](../apps/api/src/restored/business.module.ts), [contrôleurs admin](../apps/api/src/restored/admin/admin.controller.ts), [plateforme admin](../apps/api/src/restored/admin-platform/admin-platform.controller.ts), [console](../apps/admin/src/App.tsx), [export/suppression](../apps/api/src/restored/account/account.service.ts), [effacement](../apps/api/src/restored/account/account-erasure.service.ts), [statistiques](../apps/api/src/restored/admin-platform/admin-platform.repository.ts).

**Limites concrètes des mesures :**

- L'API expose un endpoint de remontée d'erreurs mobile, mais le client actif utilise uniquement `consoleSink` : aucun envoi à `/v1/telemetry/errors` trouvé. Le compteur d'erreurs mobiles ne suffit donc pas à affirmer une supervision effective. Voir [errorReporting/index.ts](../apps/mobile/src/services/errorReporting/index.ts), ligne 7, et [telemetry.controller.ts](../apps/api/src/restored/analytics/telemetry.controller.ts), ligne 53.
- `candidatesWithProfile` compte la présence d'une fiche, pas un profil complet (§14). Les vues sur trente jours additionnent des compteurs cumulatifs dont la dernière vue est récente, ce qui peut inclure des vues plus anciennes. Voir [admin-platform.repository.ts](../apps/api/src/restored/admin-platform/admin-platform.repository.ts), lignes 214 et 234.
- Les délais API et battements de présence sont réellement instrumentés. Ils ne prouvent ni l'affichage d'un écran en moins de deux secondes sur téléphone, ni une disponibilité externe de bout en bout. Voir [request-metrics.ts](../apps/api/src/restored/analytics/request-metrics.ts).

## 5. Technique, exploitation et livrables

| CDC | Exigence | Statut | Évaluation |
|---|---|---|---|
| §12.1 | Base maintenable Android/iOS, API documentée et migrations | **Fait dans le code** | Expo/React Native/TypeScript, NestJS/OpenAPI, PostgreSQL et migrations. Historique Git des ajouts à compléter. |
| §11 | Hachage, OTP, limitation, sessions et permissions | **Fait dans le code** | Scrypt robuste, sel aléatoire, codes bornés, sessions opaques hachées, révocation, rôles serveur, SecureStore et médias privés. |
| §11, §12.1 | HTTPS/chiffrement et stockage de production | **À démontrer** | Stockage privé et accès contrôlés codés ; environnement réel, TLS, chiffrement au repos et configuration d'hébergement non vérifiés. |
| §12.1 | Streaming adaptatif | **Pas encore fait dans le produit** | Flux vidéo unique avec HTTP Range/206. Aucun HLS/DASH adaptatif raccordé au CV vidéo métier. Le HLS du POC séparé n'établit pas cette livraison. |
| §12.2 | Fil progressif, upload et performance | **Partiel** | Pagination/préchargement et erreurs d'envoi claires présents. Pas de reprise par morceaux trouvée, mais le CDC accepte une erreur claire comme alternative. Cible de deux secondes, charge et réseau mobile moyen non démontrés. |
| §12.2 | Tests automatisés et CI | **Partiel** | Tests présents et unitaires du jour réussis. Contrôle TypeScript global en échec ; nouvelles suites d'intégration dépendantes de `.env` local, non préparé par la CI. |
| §12.2 | Préproduction séparée accessible | **Pas trouvée ; à démontrer hors dépôt** | Aucun déploiement/staging livré et vérifié ici ; le runbook les réserve aux lots ultérieurs. |
| §11, §12.1, §15 | Sauvegardes automatiques et restauration testée | **Pas encore livrées dans les éléments inspectés** | Volumes persistants locaux présents. Aucune chaîne opérationnelle de sauvegarde ni exercice de restauration fourni. Le runbook prévu dans le cadrage est absent. |
| §11 | Procédure incident et conservation/exercice des droits | **Partiel** | Actions/export/suppression tracés ; procédures opérationnelles, traitement des dossiers retenus et politique finale à compléter. Conformité juridique non certifiée par cet audit de code. |
| §12.3, §16, §17.1 | Code complet avec historique accessible | **Partiel — prioritaire** | `git ls-files apps/mobile apps/admin apps/api/src/restored` ne renvoie aucun fichier : ces modules sont présents sur disque mais non suivis dans ce checkout. Un clone de ses commits ne reproduit pas l'application auditée. Aucun commit effectué pendant l'audit. |
| §12.3, §16 | Propriété/remise dépôts, cloud, domaines, stores et services | **À démontrer** | La titularité des comptes et les accès de Hiba ne peuvent pas être certifiés depuis les sources locales. |
| §12.3, §16 | Documentation et reprise par un tiers | **Partiel** | Guides locaux/API/modules détaillés ; README à actualiser. Déploiement, sauvegarde/restauration et exercice de reprise par un tiers encore à démontrer. |
| §16 | Applications prêtes à soumettre aux stores | **À démontrer** | Configuration native présente, mais version `0.0.0` et identifiants de développement par défaut. Builds de livraison signés, matrice OS/appareils, TestFlight/Play Console et préparation à la soumission non vérifiés. |
| §15–16 | Maquettes validées, PV de recette, formation et garantie | **À démontrer** | Aucun jeu complet de preuves de réception fourni pour l'ensemble du CDC. |
| §17–22 | Planning/jalons, chiffrage, coûts 1k/10k/100k, accords et signatures | **À démontrer hors application** | Cadrage/roadmap/décisions présents ; ils ne remplacent pas devis, arbitrages écrits, contrat, remise d'accès et validations signées. |

Preuves : [blocage production](../apps/api/src/config/app-config.ts), lignes 127–129, et [AppModule](../apps/api/src/app.module.ts), ligne 21 ; [image API](../apps/api/Dockerfile) ; [CI](../.github/workflows/ci.yml), lignes 40–52 ; [runbook local](LOCAL-RUNBOOK.md), ligne 196 ; [configuration mobile](../apps/mobile/app.config.ts) ; [procédures annoncées au cadrage](PROJECT-TECHNICAL-FRAMING.md), lignes 859 et 866.

## 6. Vérifications exécutées le 14 octobre

| Contrôle | Résultat du jour |
|---|---|
| `pnpm.cmd test` | **Réussi**, cinq tâches sans résultat repris du cache. API **88/88**, mobile **344/344**, administration **14/14**, scripts **34/34**, POC **103 réussis + 1 ignoré**. Test POC ignoré : création d'un lien symbolique non autorisée sur ce poste. |
| `pnpm.cmd typecheck` | **Échec** à la racine dans `scripts/share-preview.mjs` et `scripts/share-preview.test.mjs` : types implicites, valeurs potentiellement absentes et contrats d'objets. Aucun correctif apporté dans cet audit. |
| TypeScript API/mobile/admin séparément | **Réussi** : `pnpm.cmd --filter @choofcv/api --filter @choofcv/mobile --filter @choofcv/admin -r typecheck`. |
| Quatre suites PostgreSQL identité/métier/équipe/administration | **Préparation en échec ; 43 scénarios non exécutés**. `DATABASE_PASSWORD_FILE is not readable`. Aucun scénario métier en échec n'est déduit de ce problème d'environnement. |
| Recette navigateur/appareils, push et live réels | **Non exécutée dans cette session**. |
| `pnpm check`, lint/format globaux, scan secrets, licences, builds stores, charge et restauration | **Non certifiés par cet audit**. La réussite des tests unitaires ne vaut pas réussite de cette chaîne complète. |

Les suites PostgreSQL sélectionnées utilisent des schémas de test aléatoires distincts, des médias et fournisseurs simulés, avec nettoyage limité aux schémas de test. L'échec du jour intervient à la lecture de configuration avant leur création. [Journal de cette tentative](../.local/cdc-audit-integration-2026-10-14.log).

**Défaut de CI identifié par lecture :** le job d'intégration lance toutes les suites dans un checkout propre sans créer `.env` ni fournir leur configuration locale. Les nouveaux tests administration, équipe et métier appellent `process.loadEnvFile` sans condition. Il faut rendre ces suites autonomes/configurables ou préparer explicitement leur environnement. Voir [administration.test.ts](../apps/api/test/integration/administration.test.ts), ligne 125, [team-sharing.test.ts](../apps/api/test/integration/team-sharing.test.ts), ligne 135, [restored-business.test.ts](../apps/api/test/integration/restored-business.test.ts), ligne 203, et [ci.yml](../.github/workflows/ci.yml), ligne 52.

## 7. Priorités de clôture

| Priorité | Travail concret | Preuve attendue pour le clore |
|---|---|---|
| **P0** | Intégrer la totalité du produit dans un dépôt contrôlé par Choof CV | Un checkout propre récupère mobile/admin/API métier/migrations/docs et reproduit la version auditée. |
| **P0** | Corriger le contrôle TypeScript global et les préconditions de la CI | Chaîne qualité complète et scénarios PostgreSQL passent sur un checkout propre ; aucun secret personnel requis. |
| **P0** | Brancher un fournisseur réel de vérification/récupération et d'e-mails d'équipe | Inscription et récupération depuis une version de préproduction, puis configuration de production autorisée et fonctionnelle. Corriger aussi le téléphone annoncé au formulaire. |
| **P0** | Livrer préproduction, déploiement sécurisé, sauvegarde/restauration et procédures | Environnement distinct accessible, restauration de test démontrée, exploitation et reprise documentées. |
| **P1** | Raccorder le logo côté candidat, industrialiser FFmpeg et compléter le streaming adaptatif | Logo visible sur le parcours candidat ; vidéo traitée et lue à plusieurs qualités sur réseau variable. |
| **P1** | Arrêter puis livrer le périmètre des campagnes et du direct | Accord écrit sur formats/lives du MVP ; scénarios correspondants exécutables et mesurables. |
| **P1** | Réceptionner push et entretiens LiveKit sur Android/iPhone | Deux participants réels, caméra/micro, arrière-plan, reconnectivité et notifications urgentes selon consentement. |
| **P1** | Finaliser textes approuvés, conservation et suppression des dossiers retenus | Documents publiés, demandes traçables avec règles/délais clairs, traitement des médias et sauvegardes. |
| **P2** | Qualifier matching et indicateurs, raccorder les erreurs mobiles | Cas chiffrés de score, expériences simultanées correctes, préférences respectées, mesures correspondant à leurs libellés et erreurs réellement remontées. |
| **P1 avant lancement** | Recette des parcours §15, packaging stores et remise des livrables | Android/iPhone FR/AR/RTL, maquettes validées, anomalies traitées, PV de recette, accès remis, formation et garantie formalisées. |

Les fonctions d'IA avancée, abonnements/facturation, sous-titres automatiques, internationalisation étendue et publicité avancée ne sont pas comptées comme des manques obligatoires du MVP : le §4 les place dans les évolutions. Les collaborateurs entreprise sont déjà partiellement développés au-delà du socle de lancement.

**Décision de réception proposée :** poursuivre la clôture du MVP ; ne pas déclarer l'ensemble du CDC livré sur la seule base des écrans et des tests unitaires. Chaque parcours du §15 doit disposer de sa preuve de fonctionnement, de ses règles validées et de sa documentation dans l'environnement de recette.
