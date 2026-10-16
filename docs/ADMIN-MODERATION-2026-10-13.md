# Administration et modération — réalisation du 13 octobre 2026

Suite de la priorité 1 de l’[audit CDC](CDC-CODE-AUDIT-2026-10-13.md). Implémentation locale des §10, §11 et console responsive §12.1, raccordée à l’identité actuelle. Cela ne constitue pas une réception complète de l’application.

## Réalisé

| Domaine | Résultat |
|---|---|
| Console | Workspace apps/admin ; console sur http://127.0.0.1:4174, API de ce dépôt sur port 3002. |
| Permissions | ADMIN/MODERATOR séparés côté serveur ; provisionnement contrôlé, aucune inscription publique staff. |
| Utilisateurs | Recherche, filtres, vérification d’e-mail consultable, activité, suspension/réactivation et historique. Les nouveaux inscrits apparaissent même sans utilisation des routes métier. |
| Sessions | Suspension/suppression révoquent les sessions et appareils actuels ; réactivation impose une nouvelle connexion. |
| Entreprises | Vérification, refus, restriction, offres et décisions. Ancienne validation entreprise et nouvelle console utilisent le même circuit. |
| Vidéos | File de modération après publication, lecture privée, approbation/refus motivé, retrait du fil, notification et historique. |
| Signalements | Catégorie, urgence, preuve figée et pièces jointes privées, prise en charge, clôture/décision, notification et journal. |
| Offres/compétences | Retrait des offres ; validation/rattachement/création ou refus de compétences proposées ; notifications. |
| Référentiels | Administration FR/AR ; changements synchronisés avec les valeurs lues par le mobile. |
| Contenus | FAQ, règles, aide, textes légaux, brouillons/publication, versions figées, bannières et communications administratives. |
| Consentements | Inscription utilisant les documents légaux publiés ; refus d’un identifiant devenu obsolète ; conservation du contenu exact, de la version et de l’empreinte acceptés. |
| Paramètres/statistiques | Limites, versions minimales, pondérations du matching ; statistiques depuis PostgreSQL et mesures techniques observées, sans résultats inventés. |
| Export | JSON du compte connecté, données métier et consentements ; aucun mot de passe, jeton ou clé de stockage. |
| Suppression | Confirmation par le mot de passe actuel, désactivation immédiate, demande tracée ; annulation ADMIN ; effacement candidat dans les deux schémas, suppression des médias et reprise après panne. |
| Annonces | API de base raccordée aux écrans existants : création/publication, fil ciblé, métriques dédupliquées et retrait par le personnel. Médias des annonces dans la priorité 2. |

La décision existante de modérer les vidéos **après publication** est conservée. Un refus retire du fil sans supprimer automatiquement une preuve.

## Vérification

- **43/43 scénarios PostgreSQL** : 13 administration, 14 métier, 4 équipe, 12 identité/réunions, dans des schémas de test isolés. Le test des migrations a été actualisé pour la migration 004.
- **88/88 tests API**, **344/344 tests mobile**, **14/14 tests console**.
- Compilations TypeScript API/mobile/console et builds API, console et espace recruteur réussis.
- Lint des fichiers concernés et contrôle des licences ; inventaire régénéré.
- Migrations identité et métier appliquées à la base locale, sans suppression de données existantes.
- **231 chemins OpenAPI** sur l’API de ce dépôt ; santé 200, configuration 200, nouvelles routes privées 401 sans session. [Relevé](ADMIN-ROUTES-2026-10-13.json).
- Console et relais API vérifiés par HTTP sur le port 4174. Ces contrôles ne remplacent pas une recette visuelle authentifiée.

Le navigateur intégré n’était pas disponible dans cette session. Aucun rendu navigateur, appel audiovisuel réel, performance en charge ni réception Hiba n’est déclaré validé. La CI globale n’a pas été certifiée dans ce lot.

## Lancement et fonctionnement

Voir le [guide de la console](../apps/admin/README.md) pour les commandes, ports et provisionnement du personnel. La console conserve la session en mémoire ; elle exige une nouvelle connexion après rechargement.

Migrations : identité 004-administration.sql ; métier analytics_events, api_request_metrics, signup_origin, identity_directory. Les anciennes migrations ne sont pas réécrites. Les états et consentements métier sont synchronisés avec le schéma d’identité courant ; les mutations sensibles utilisent une transaction commune.

## Avant clôture de l’application

1. Faire la recette visuelle avec un compte du personnel, puis les parcours Android/iPhone FR/AR/RTL et l’appel live à deux participants.
2. Fournir/publier les textes et libellés approuvés. Les textes de recette portent toujours CHOOFCV_LOCAL_DEMO_ONLY tant qu’aucun document approuvé n’est publié.
3. Valider la politique de conservation et le traitement des dossiers retenus : entreprise associée, preuve de signalement, historique de modération ou réunion historique. Ces dossiers restent PENDING ; aucune durée arbitraire n’est imposée. La purge des sauvegardes dépend de sa procédure.
4. Poursuivre les médias des annonces, logos/coordonnées, streaming adaptatif, fournisseurs externes et préproduction prévus dans les priorités suivantes de l’audit.

L’effacement traite les données applicatives et médias du candidat sans dossier retenu. Un fichier dont la suppression échoue maintient completed=false et un travail durable de reprise. Les preuves de consentement sont détachées du compte ; aucun compte de test permanent ni texte juridique définitif n’est créé automatiquement.
