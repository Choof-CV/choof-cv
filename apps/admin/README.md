# Console d’administration CHOOF CV

Console responsive React/TypeScript du §10 du CDC, raccordée à l’identité actuelle du projet. Les rôles ADMIN et MODERATOR restent contrôlés dans l’API.

## Lancement local

Depuis la racine :

```powershell
pnpm install --frozen-lockfile
pnpm --filter @choofcv/api build
pnpm --filter @choofcv/api db:migrate
pnpm --filter @choofcv/api db:migrate:business
$env:PORT = '3002'
pnpm --filter @choofcv/api start
```

Dans un second terminal :

```powershell
$env:ADMIN_API_TARGET = 'http://127.0.0.1:3002'
pnpm dev:admin
```

Ouvrir http://127.0.0.1:4174. Le port 4173 reste disponible pour l’espace recruteur. Le relais /v1 est activé en développement et en prévisualisation. Il doit viser l’API compilée dans **ce dépôt**. Pour un déploiement, servir le build avec un reverse proxy HTTPS sur la même origine.

Un compte existant admin/modérateur est nécessaire. Le provisionnement contrôlé utilise les variables AUTH_ADMIN_EMAIL et AUTH_ADMIN_PASSWORD_FILE, puis la commande ci-dessous ; le fichier du mot de passe reste hors dépôt. Ne pas inscrire un compte personnel depuis le formulaire public.

```powershell
# ADMIN par défaut ; mettre 'moderator' pour créer un modérateur.
$env:AUTH_STAFF_ROLE = 'admin'
pnpm --filter @choofcv/api auth:admin
```

## Fonctions

- Tableau de bord : comptes, vidéos, offres, candidatures, conversion, modération et mesures techniques réellement observées.
- Utilisateurs : recherche, filtres, vérification consultable, suspension/réactivation, activité, historique et consentements. La vérification d’e-mail reste effectuée par le code envoyé au titulaire.
- Entreprises : validation/refus/restriction, représentant, offres et historique. L’ancienne interface de validation utilise le même circuit de décisions.
- Vidéos : file, lecture privée, approbation/refus motivé et retrait du fil après publication. La décision historique de modération après publication est conservée.
- Signalements : catégorie, urgence, preuve figée, pièces jointes privées limitées aux messages de la preuve, prise en charge, clôture, décision et notification de l’auteur.
- Offres et compétences proposées : retrait motivé, validation ou refus, notification et historique.
- Référentiels : création/modification/désactivation des valeurs FR/AR, synchronisées avec les recherches mobiles.
- Contenus : FAQ, règles, aide, textes légaux, versions publiées immuables, bannières et communications. Les textes légaux publiés sont lus à l’inscription ; identifiants, contenu et empreinte des documents acceptés sont conservés.
- Paramètres : vidéo, limites, versions minimales et poids du matching.
- Demandes de données : suivi, annulation motivée, effacement confirmé et reprise d’un effacement interrompu.
- Annonces professionnelles : consultation et retrait ; le backend de base est raccordé, les médias des annonces restent dans la priorité suivante.
- Speed Meetings signalés : inspection et retrait via l’identifiant du signalement, sans inventer une liste générale absente de l’API.

ADMIN accède à toutes les fonctions. MODERATOR accède au tableau de bord, vidéos, signalements, offres, compétences proposées, annonces et modération des Speed Meetings. Gestion des comptes, entreprises, contenus, paramètres et demandes de données : ADMIN seulement.

## Sessions et données

Le jeton reste en mémoire. Un rechargement nécessite une nouvelle connexion. Aucun jeton dans une URL ou dans le stockage du navigateur. Les médias sont lus avec Bearer et sans cache ; les URLs Blob sont libérées à la fermeture. Le lecteur charge actuellement le fichier entier.

La suspension et la demande de suppression révoquent les sessions et les appareils dans l’identité actuelle et désactivent le compte métier. La réactivation ne rétablit jamais les anciens jetons. La confirmation de suppression vérifie le mot de passe actuel, y compris après une réinitialisation.

L’export JSON contient les données du compte connecté et ses consentements, sans mots de passe, jetons ni clés de stockage. L’effacement applicatif retire le candidat dans les deux schémas. Il reste en attente tant qu’un fichier n’a pas été supprimé. Une entreprise associée, une preuve de signalement, un historique de modération ou un dossier de réunion nécessitant une conservation bloque l’effacement ; aucune durée de conservation arbitraire n’est appliquée. Les preuves de consentement sont détachées du compte supprimé. La purge des sauvegardes nécessite la procédure de conservation avant livraison.

Les textes de recette existants restent explicitement marqués CHOOFCV_LOCAL_DEMO_ONLY tant qu’aucun texte approuvé n’est publié. Le module d’identité interdit toujours la production avec le fournisseur local d’e-mail.

## Validation

```powershell
pnpm --filter @choofcv/admin test
pnpm --filter @choofcv/admin typecheck
pnpm --filter @choofcv/admin lint
pnpm build:admin
pnpm --filter @choofcv/api test:integration -- test/integration/administration.test.ts
```

Tests PostgreSQL isolés : permissions, révocation, décisions entreprise/vidéo, signalements, contenus/référentiels, versions légales, export, suppression/annulation, reprise du stockage et annonces. Les tests de la console couvrent les contrats, le transport privé, les droits, les confirmations et le rendu échappé.

Une recette visuelle navigateur et une réception FR/AR sur appareils restent nécessaires avant clôture CDC. Aucun staging, déploiement, fournisseur externe ou réception Hiba n’est déclaré validé par ces tests.
