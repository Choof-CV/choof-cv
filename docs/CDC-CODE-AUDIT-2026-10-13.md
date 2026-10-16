# Comparaison du CDC original et du code actuel — 13 octobre 2026

> **Mise à jour après réalisation de la priorité 1 :** administration, modération, contenus, export/suppression et console sont maintenant raccordés. Voir le [bilan de réalisation](ADMIN-MODERATION-2026-10-13.md). Les constats et relevés ci-dessous décrivent l’état initial avant ces changements.


## Conclusion

**Le CDC n’est pas entièrement couvert.** Le cœur candidat/recruteur, le matching et le métier des Speed Meetings sont présents. Le partage en équipe et l’espace recruteur web demandés dans cette conversation sont implémentés. Administration complète, droits sur les données, annonces, contenus, statistiques et validations avant lancement restent incomplets.

Un écran ou une migration ne suffit pas à déclarer une fonctionnalité disponible : son API doit être activée. Un test client avec API simulée ne démontre pas la disponibilité du serveur réel.

## Source et méthode

- Source : `C:/Users/omare/Desktop/Cahier_des_charges_Choof_CV (1).docx`, CDC v1.0 du 18/09/2026, 485 paragraphes non vides extraits. Original laissé intact.
- SHA-256 : `b76e4b4e4a773e1cbfaa1b8c25e52e36f86ec9313c07e5daf94d44e3361ad4c4`.
- Périmètre : arbre de travail actuel de **CHOOFCV**, incluant les fichiers non suivis. HEAD `600169c`. À la collecte : 533 entrées Git modifiées/non suivies, dont 508 non suivies. Le dernier commit ne représente donc pas toute l’application actuelle.
- Lecture des modules montés, contrôleurs, services, schémas, migrations, clients API, écrans/navigation, configuration et tests. Les rapports des 7–8 octobre servent d’historique et ne remplacent pas la comparaison actuelle.
- Compilation, TypeScript, tests client/API, scénarios PostgreSQL en schémas isolés et relevé HTTP d’une instance éphémère reconstruite, avec tâches de fond désactivées.
- La copie voisine **CHOOFCV-auth** et son serveur existant ne prouvent pas l’état de ce dossier. Le serveur existant a été préservé.
- Aucun déploiement public, e-mail externe, modification de compte réel ou changement de code métier pendant cet audit.

**Statuts :** Présent = code client/serveur raccordé ; Partiel = une partie existe ; Non raccordé = interface/table présente mais API absente ; À démontrer = recette, environnement ou document externe nécessaire. Présent ne signifie pas réceptionné par Hiba.

## Matrice du CDC

| CDC | Demande | État | Preuves et limites |
|---|---|---|---|
| §1–3 | Produit emploi exploitable Android/iPhone ; candidats, recruteurs et admin ; propriété Choof CV | Partiel | Application Expo, espaces distincts et API modulaire présents. Administration complète et remise des builds/comptes à démontrer. Partenaires et écoles relèvent des évolutions. |
| §4 | Ensemble du MVP obligatoire | Partiel | Recrutement, messagerie, Speed Meetings et notifications in-app présents. Bloc obligatoire administration/modération/statistiques incomplet. |
| §5 | Mobile first, fil vertical, critères objectifs, contrôle visibilité/notifications, réseau moyen | Partiel | Fil paginé, lecture, préchargement du voisin, détails ; visibilité du profil et préférences push présentes. Pas de réglage indépendant des coordonnées ; performance sur réseau mobile moyen non mesurée. |
| §6.1 | Compte, code, rôle, consentements, FR/AR | Présent en local ; partiel pour lancement | [Identité](../apps/api/src/identity/controller.ts), [modèle](../apps/api/src/identity/model.ts), [service](../apps/api/src/identity/service.ts). E-mail, OTP, consentements versionnés, connexion/récupération. Livraison Mailpit/outbox et textes juridiques de test. |
| §6.2 | Identité, photo, ville/mobilité, expériences, diplômes/certifications, compétences, langues, disponibilité, PDF, visibilité | Présent ; ajouts manuels partiels | [Module profil](../apps/api/src/restored/candidate-profile/candidate-profile.module.ts), schémas et écrans de sections. Photo/PDF privés, trois niveaux de visibilité et proposition de compétence présents. Circuit admin de validation des propositions absent. |
| §6.3 | Capture/import, aperçu, guide, durée, métadonnées, traitement, statuts | Partiel | [Service vidéo](../apps/api/src/restored/candidate-profile/candidate-video.service.ts), [capture/import](../apps/mobile/src/screens/candidate/video/videoDevice.ts), [FFmpeg](../apps/api/src/restored/media/local-video-processor.ts). Miniature, guide et cycle complet présents. Édition admin de durée absente ; écarts 9:16/sous-titres détaillés plus bas. |
| §6.4 | Recommandations, recherche, offres, postuler, suivi, favoris, retrait | Présent | [Candidatures](../apps/api/src/restored/candidate-jobs/candidate-jobs.controller.ts), écrans jobs/applications. SENT, VIEWED, SHORTLISTED, INTERVIEW, HIRED, REJECTED et WITHDRAWN présents. Publication, candidature, accès et retrait testés avec PostgreSQL. |
| §7.1 | Représentant, entreprise/logo, vérification et limites avant vérification | Partiel | [Entreprise active](../apps/api/src/identity/mobile-service.ts), [passerelle](../apps/api/src/restored/business-identity-bridge.ts), limites dans recruiter-jobs.service.ts. Vérification manuelle présente. Logo et contrôle des coordonnées comportent des écarts détaillés plus bas. |
| §7.2 | Fil recruteur, détails, favoris, ignorer, partage, signalement, invitation, message selon droits | Présent | [Découverte](../apps/api/src/restored/recruiter/recruiter-discovery.controller.ts), [équipe](../apps/api/src/restored/team/team.controller.ts) et écrans discovery/team. Anti-répétition et respect de visibilité, invitations et conversations autorisées. |
| §7.3 | Filtres métier/secteur, compétences, ville/région/mobilité/télétravail, expérience/responsabilité, disponibilité, contrat, langues/formation/certification | Présent dans le code | [Schémas](../apps/api/src/restored/recruiter/recruiter-discovery.schemas.ts), recruiter-discovery.repository.ts, DiscoveryFiltersPanel.tsx et SearchPreferencesCard.tsx. Responsabilité et domaine d’études présents. Recette exhaustive et synchronisation des référentiels à démontrer. |
| §7.4 | Créer/modifier/dupliquer/pause/clôture offres ; critères, candidatures, notes, export, invitations | Présent | [Contrôleurs recruteur](../apps/api/src/restored/recruiter/recruiter.controller.ts), invitations et écrans. Notes privées, CSV autorisé, demandes d’informations, invitations entretien. Vidéo hors Speed Meeting : portée distincte à arbitrer. |
| §7.5 | Espace entreprise, offres/événements, annonces/campagnes professionnelles | Partiel ; annonces non raccordées | [Espace entreprise](../apps/api/src/restored/company-space/company-space.repository.ts) expose présentation, offres et événements. Écrans/client/migration campagnes présents, aucun contrôleur actif correspondant. Médias de campagne absents du contrat client. |
| §8 | Score explicable 30/20/15/15/10/10, poids administrables, classement, raisons conservées | Présent | [Moteur](../apps/api/src/restored/matching/matching.engine.ts), [routes](../apps/api/src/restored/matching/matching.controller.ts), [persistance](../apps/api/src/restored/matching/matching.repository.ts). Critères professionnels structurés, poids versionnés, composantes/raisons conservées, profils autorisés classables même à score nul. Interface admin à compléter. |
| §9.1 | Conversations autorisées, texte/pièces jointes, système, archive/blocage/signalement, anti-spam/preuves | Présent | [Messagerie](../apps/api/src/restored/messaging/messaging.controller.ts), services/repository. Échanges et pièces jointes, fermeture après retrait/blocage et autorisations testés. Traitement admin des signalements absent. |
| §9.2 | Notifications in-app, push et messages transactionnels | Partiel | In-app et préférences présentes. FCM/APNs, appareils, retries/consentements codés et testés avec fournisseur simulé. Identifiants FCM/APNs absents de la configuration locale. E-mail externe/SMS non intégrés à l’identité active. |
| §9.3 | Direct, entretiens privés, Speed Meetings, pitchs/événements emploi | Partiel | [LiveKit 1:1](../apps/api/src/restored/speed-meetings/livekit-provider.ts), composants natif/web présents dans le Speed Meeting. Pas de parcours vidéo indépendant ni de diffusion un-vers-plusieurs. Portée à arbitrer ; appel réel à deux participants à démontrer. |
| §9.4 | Speed Meeting urgent, ciblage/consentement, invitation, inscriptions/attente, rappels, salle, absences/décisions/tableau | Métier présent ; intégrations à valider | [Service](../apps/api/src/restored/speed-meetings/speed-meetings.service.ts), [rappels](../apps/api/src/restored/speed-meetings/speed-meeting-reminders.ts) et écrans. Tests concurrence, liste d’attente, invitations, rappels événement/créneau, absences et décisions. Push et vidéo réels à réceptionner. |
| §10 | Administration responsive complète | Partiel important | Petite interface web de vérification entreprise, API admin matching et consultation/retrait Speed Meeting. Back-office général utilisateurs/vidéos/signalements/référentiels/contenus/statistiques absent. Tables admin seules insuffisantes. |
| §11 | Sécurité, consentement/conservation, export/suppression, audit, sauvegardes, procédures | Partiel important | Hachage, OTP/throttling, sessions/révocation, droits et médias privés présents. Export/suppression non raccordés ; politique définitive, sauvegarde/restauration, procédures et conformité formelle non démontrées. |
| §12.1 | Mobile, admin web, web recruteur, API/DB, vidéo adaptative, recherche, push/live, mesures | Partiel | Mobile et web recruteur présents ; OpenAPI, migrations, stockage privé, recherche SQL. Admin complet, vidéo adaptative produit et mesures de conversion absents ; intégrations et builds de livraison à valider. |
| §12.2 | Performances, reprise ou erreur claire d’upload, OS, FR/AR/RTL, tests et préproduction | Partiel | Gestion des erreurs d’upload couvre l’alternative prévue par le CDC ; i18n/RTL/tests présents. Objectif <2 s non mesuré, matrice appareils/OS et préproduction séparée accessible à démontrer. |
| §12.3 | Propriété, accès Hiba, documentation, reprise et licences approuvées | Partiel / à démontrer | Docs locales, adaptateurs, inventaire/politique licences et CI présents. Nombreux fichiers métier non suivis. Propriété des comptes/cloud/stores, accès Hiba et démonstration de reprise nécessitent des preuves externes. |
| §13 | Modèle métier, consentements/historique/preuves, analytics pseudonymisées | Partiel | Entités métier et migrations présentes, dont certaines non exploitées. Collecte analytics générale non raccordée. |
| §14 | Acquisition/activation/engagement/recrutement/qualité/technique | Partiel important | Vues anti-répétition, statuts et compteurs Speed Meetings, logs/erreurs masqués. Tableau général et collecte complète des événements/conversions/retours/délais absents ; coût/origine dépendent aussi du marketing. |
| §15 | Livraison complète et 11 parcours de recette | Non atteint pour l’ensemble | Parcours techniques testés ; admin, suppression, restauration et campagne non réceptionnables. Aucun PV global Hiba ni preuve de conformité visuelle complète. |
| §16 | Sources/historique, apps prêtes stores, admin, docs/tests, comptes/formation/garantie | Partiel / à démontrer | Sources/migrations/docs/tests présents. Builds signés prêts stores, remise exhaustive, formation et garantie non démontrés. Version 0.0.0 et identifiants de développement par défaut. |
| §17 | Planning, sprints/démos, backlog suivi, validation périmètre et sauvegarde du code | À démontrer | Roadmap/décisions présentes, mais preuves de toutes les validations/démos/jalons manquantes. Intégrer les fichiers métier dans Git pour une livraison/reprise complète. |
| §18 | Chiffrage, équipe/délais/maintenance, tiers et volumes 1k/10k/100k | À démontrer hors application | Aucun chiffrage signé complet vérifié. Ce ne sont pas des écrans à ajouter. |
| §19 | Arbitrages produit et techniques | Partiel / décisions ouvertes | FR/AR, accès sans paiement, validation manuelle codés ; web demandé ici. Hébergement/région, modèle économique, budget et garantie ne deviennent pas validés par une valeur dans le code. |
| §20–22 | Réponses prestataire, contrat et signatures | À démontrer hors code | Aucun accord signé établi par cet audit ; impossible à certifier depuis les sources. |

## Écarts concrets

### Administration et modération — avant lancement

Le [module métier actif](../apps/api/src/restored/business.module.ts) monte recrutement, équipe, candidatures, messagerie, invitations, espace entreprise, matching et Speed Meetings. Il ne monte aucun module général admin, contenus, campagnes ou droits sur les données.

| Module §10 | Présent | Manque |
|---|---|---|
| Utilisateurs | Statuts en base et refus des comptes suspendus | Recherche, suspension/réactivation par interface/API, historique accessible. |
| Vidéos | Statuts/motifs dans le modèle | File de modération, décisions/retrait, journal et notifications. Publication directe après traitement/complétion. |
| Entreprises | Vérification manuelle et limites de publication | Gestion complète, restrictions, supervision des offres. |
| Signalements | Création, catégories, preuve figée, anti-spam | File, urgence/priorité, traitement, décision et notification. |
| Référentiels | Consultation et validation des identifiants | Édition admin et validation des propositions de compétences. |
| Contenus | Écrans FAQ/aide/règles/juridique et bannière | API de publication/lecture, interface admin et communications administratives. |
| Statistiques | Compteurs métier spécialisés | Vue générale comptes/vidéos/offres/candidatures/conversion/modération et collecte. |
| Paramètres | Poids matching modifiables via API | Interface admin ; réglage opérationnel des durées vidéo, limites et versions minimales. |

Le rôle MODERATOR apparaît dans des helpers, mais la passerelle active transforme seulement candidat/recruteur/admin. Provision et gestion complète de modérateurs non démontrées.

### Export et suppression : écran présent, API absente

[AccountSettings.tsx](../apps/mobile/src/screens/account/AccountSettings.tsx) affiche les actions. [account.ts](../apps/mobile/src/services/account/account.ts) appelle GET `/v1/account/data-export`, GET `/v1/account/data-requests` et POST `/v1/account/deletion-request`. Le [contrôleur actif](../apps/api/src/identity/mobile-controller.ts) expose seulement les préférences du compte. Export/suppression et traçabilité ne sont pas livrés. Supprimer une photo/vidéo ne supprime pas un compte.

### Annonces, contenus et versions minimales : non raccordés

- [Client campagnes](../apps/mobile/src/services/campaigns/campaigns.ts), CampaignsScreen.tsx, CampaignEditorScreen.tsx et migration existent ; les routes recruiter/candidate campaigns, publication, événements et métriques ne sont pas activées.
- CampaignInput ne contient aucun média image/vidéo : §7.5 reste incomplet même après raccordement serveur.
- [Client contenus](../apps/mobile/src/services/content/content.ts) attend `/v1/content/pages/…`, `/v1/content/banners` et `/v1/app/config`, sans contrôleur actif correspondant.
- `/v1/auth/legal` et `/v1/auth/consent-documents` fournissent des textes de test ; ils ne remplacent pas des contenus définitifs publiés.

**Ambiguïté du CDC :** §4 place les options sponsorisées/annonces avancées en évolution ; §15 exige une campagne sponsorisée identifiée, ciblée et mesurable. MVP-SCOPE propose A1/reformulation, mais une proposition ne vaut pas exclusion validée du CDC original. Ce parcours reste un écart ou un arbitrage écrit à résoudre. Facturation et automatisations avancées restent des évolutions sans décision contraire.

### Vidéo : écarts précis

- Le CDC décrit le 9:16. Le [contrôle actuel](../apps/api/src/restored/media/video-inspection.ts) accepte portrait/paysage/carré et [FFmpeg](../apps/api/src/restored/media/local-video-processor.ts) conserve les proportions, comportement confirmé par video-aspect-ratios.test.ts. Différence avec le texte original à documenter si elle correspond à une évolution produit acceptée.
- Compression/transcodage/miniature serveur présents avec FFmpeg configuré ; sinon VerificationVideoProcessor vérifie seulement le fichier. Il serait incorrect de décrire toute compression comme absente.
- Diffusion produit MP4 progressive avec Range ; aucune chaîne adaptative HLS/DASH du produit trouvée. Le HLS du POC séparé apps/feed-poc ne prouve pas une diffusion adaptative du produit.
- Pas de saisie/correction manuelle de sous-titres trouvée : le CDC la qualifie de souhaitable. Sous-titres automatiques = évolution.
- Capture/import via caméra/galerie système, guide en 5 points, aperçu/recommencer, métadonnées, miniature, statuts et erreurs d’upload présents.

### Logo entreprise et coordonnées : cohérence incomplète

La route active utilise identity/MobileService.uploadLogo et stocke `logo_bytes/logo_metadata` dans la base d’identité. Les lectures entreprise/offres côté candidat utilisent la base métier restaurée et `logo_key/logo_mime` sur S3. [BusinessIdentityBridge.syncCompany](../apps/api/src/restored/business-identity-bridge.ts) ne recopie pas le logo ; le contrôleur entreprise restauré utilisant S3 n’est pas monté. Deux chemins non réunis : restitution côté candidat à corriger/vérifier. Constat par lecture du flux, sans capture d’un défaut sur téléphone.

La visibilité du profil fonctionne. Les réponses recruteur masquent les coordonnées et aucun réglage indépendant de leur partage n’a été trouvé. Le contrôle §5 et l’accès complet après vérification §7.1 ne disposent pas d’une option opérationnelle. Le PDF facultatif peut contenir des coordonnées : masquer le champ e-mail API ne les masque pas dans le document fourni.

### Intégrations et exploitation

- **Identité et invitations équipe** : livraison Mailpit/outbox locale ; adaptateur externe à réaliser. [Configuration](../apps/api/src/config/app-config.ts) et [AppModule](../apps/api/src/app.module.ts) refusent le chemin d’identité local en production.
- **Téléphone/SMS** : absent du chemin actif. §6.1 accepte téléphone **ou** e-mail ; l’e-mail respecte cette alternative. L’envoi transactionnel réel reste à compléter.
- **Push** : FCM/APNs codés ; identifiants absents de la configuration locale. Réception réelle sur appareils verrouillés non démontrée.
- **Live** : LiveKit 1:1 et configuration locale présents ; appel caméra/micro réel à deux participants et réseau mobile non démontrés.
- **Salle d’attente/messagerie** : rafraîchissement périodique présent ; latence et réception temps réel à mesurer. Absence de WebSocket seule insuffisante pour déclarer l’exigence comportementale non respectée.
- **Sauvegardes** : aucune chaîne automatique ni résultat d’exercice de restauration trouvés. Volumes Docker et migrations ne valent pas sauvegarde testée.
- **Mesures** : logs structurés et erreurs masquées vers la console ; supervision externe et KPIs/conversions complets absents. [POC performance](poc/feed-perf.md) indique qu’aucune mesure Android/iPhone n’a été réalisée.
- **Préproduction/stores** : environnement séparé accessible, HTTPS de livraison, builds signés et comptes Choof CV à démontrer. Dockerfile/bundle web ne prouvent pas une production prête.
- **Organisation et données** : textes définitifs, conservation, procédures incidents/droits, validations services/licences, accès, formation et garantie nécessitent des preuves complémentaires. Audit de code, aucune certification juridique.

## Ajouts autorisés dans cette conversation

| Ajout | Résultat | Limites |
|---|---|---|
| §7.2 : plusieurs recruteurs invités par e-mail et partage interne | Implémenté : OWNER/MEMBER ; invitations, acceptation/refus/révocation/expiration ; partages et notes ; isolation entreprise et contrôles à chaque accès. [TEAM-SHARING.md](TEAM-SHARING.md). | Livraison e-mail locale ; envoi externe et recette visuelle avant lancement. |
| §12.1 : espace recruteur web | Implémenté : version dédiée, navigation responsive, rôle recruteur, même API, session par onglet, fichiers privés, entretien web. [RECRUITER-WEB.md](RECRUITER-WEB.md). | Hérite des API manquantes ci-dessus ; pas de publication publique ni de recette navigateur complète/Hiba. |

Ces deux éléments ne sont plus à présenter comme absents ou attendant une autorisation de réalisation. La recette Hiba est différente de l’autorisation déjà donnée.

## Vérifications de cet audit

- Compilation API : réussie.
- TypeScript API : réussi.
- TypeScript application mobile/web : réussi.
- Tests client mobile/web : **344/344 réussis**.
- Tests API sans PostgreSQL : **88/88 réussis**.
- Scénarios PostgreSQL : **30/30 réussis** — 14 parcours métier restaurés, 4 parcours équipe et 12 parcours identité/Speed Meetings, dans des schémas isolés.
- Relevé HTTP : **174 chemins OpenAPI** ; santé PostgreSQL et page `/recruitment` en 200, routes protégées équipe/offres/talents/matching/validation entreprise en 401 sans session. Campagnes, export/suppression, contenus et routes générales admin ci-dessous en 404. [Relevé JSON](CDC-CODE-AUDIT-ROUTES-2026-10-13.json).

Lint/format global, CI complète, tests Testcontainers, charge, performances sur appareils, rendu navigateur/natif et appel live réel non certifiés dans cet audit. Les contrôles ciblés ne prouvent pas que tout le CDC passe. La documentation web signale des erreurs TypeScript préexistantes des scripts racine share-preview, hors compilation de l’application.


### Routes absentes confirmées par HTTP

Les routes ci-dessous sont absentes des 174 chemins OpenAPI et renvoient 404. Les 401 des routes protégées servent de contrôle de présence et ne remplacent pas les tests authentifiés PostgreSQL.

| Méthode | Route contrôlée | Statut |
|---|---|---|
| GET | `/v1/recruiter/campaigns` | 404 |
| POST | `/v1/recruiter/campaigns` | 404 |
| GET | `/v1/candidate/campaigns` | 404 |
| GET | `/v1/account/data-export` | 404 |
| GET | `/v1/account/data-requests` | 404 |
| POST | `/v1/account/deletion-request` | 404 |
| GET | `/v1/content/pages/FAQ?language=fr` | 404 |
| GET | `/v1/content/banners?language=fr` | 404 |
| GET | `/v1/app/config` | 404 |
| GET | `/v1/admin/users` | 404 |
| GET | `/v1/admin/videos` | 404 |
| GET | `/v1/admin/reports` | 404 |
| GET | `/v1/admin/statistics` | 404 |

Configuration réellement chargée lors du relevé : identité et métier activés, stockage privé/FFmpeg/LiveKit configurés, push natif non configuré. Aucun secret n’est inclus dans le relevé.

## Recette §15

| Parcours | Niveau de preuve |
|---|---|
| Inscription/consentements | HTTP local/PostgreSQL et livraison locale ; textes/envoi production à compléter. |
| CV vidéo | Code et tests traitement/statuts ; capture/lecture complètes sur appareils à démontrer. |
| Fil recruteur | HTTP visibilité/médias/favoris ; filtres complets et fluidité sur appareils à démontrer. |
| Offre | Publication et réception de candidature testées ; autres transitions codées. |
| Candidature | Statuts, accès, retrait et visibilité testés. |
| Messagerie | Autorisations, échanges, pièces jointes, blocage et notifications testés. |
| Speed Meeting | Métier/concurrence/ciblage/consentement/rappels/décisions testés ; audiovisuel/push réels à démontrer. |
| Campagne sponsorisée | Non raccordée ; ambiguïté A1 à résoudre par écrit. |
| Admin vidéo/entreprise/signalement | Entreprise partiellement disponible ; circuit complet absent. |
| Suppression traçable | Écran présent, API absente. |
| Restauration sauvegarde | Exercice et résultat non démontrés. |

## Ordre de travail proposé

1. Compléter back-office/modération, contenus et export/suppression avec traçabilité.
2. Raccorder les annonces selon portée retenue, ajouter médias/métriques ; réunir les chemins de logo et définir la visibilité des coordonnées.
3. Compléter KPIs et vidéo adaptative ; préparer identité/e-mail externe, push et supervision.
4. Préparer préproduction, sauvegarde/restauration, builds de livraison et accès documentés.
5. Réaliser les 11 parcours de recette, deux participants live, FR/AR/RTL, Android/iPhone, réseau moyen et performances, puis réception Hiba.

Ce document décrit un audit et un ordre de travail ; les écarts ne sont pas corrigés par sa rédaction.
