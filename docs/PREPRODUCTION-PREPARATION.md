# CHOOF CV — Préparation de préproduction (13/10/2026)

Reprise du dépôt **CHOOFCV-auth**, branche feat/v1-mvp-lots-3f-10, passation 806d22a et dernier commit fonctionnel 41202e1. Ce bilan concerne ce dépôt. Les ajouts réalisés dans CHOOFCV (espace recruteur web, autre circuit d’identité) ne sont pas transférés automatiquement.

## Analyse de la passation

La formule « toutes les fonctions obligatoires sont codées et testées » décrit l’avancement du code. La [checklist](DELIVERY-CHECKLIST.md) contient encore des états YELLOW/RED : préproduction, builds iOS/Android à jour, push et SMS réels, recettes sur appareils, textes/maquettes approuvés et décisions de conservation. Aucun de ces états n’est transformé en livraison acquise par ce lot.

Le dépôt était propre sauf apps/mobile/eas.json, qui contient un tunnel temporaire. Ce fichier reste inchangé dans ce lot. Aucun compte tiers n’est créé, aucun secret local modifié, aucune migration existante réécrite, aucun déploiement lancé.

## Étape technique commencée

Le guide exigeait PostgreSQL chiffré sans variable TLS utilisable. Ajout de :

- DATABASE_SSL_MODE : disable (développement local par défaut) ou verify-full ; aucun mode sans vérification.
- DATABASE_SSL_CA_FILE : autorité de confiance PEM de l’hébergeur, lisible par le service et située hors dépôt. Obligatoire en verify-full.
- Vérification de la chaîne, du nom ou de l’adresse configurée dans DATABASE_HOST ; TLS au minimum 1.2. Certificat refusé : connexion refusée.
- Configuration commune pour le pool API, le worker, les migrations, les comptes du personnel et les clients de sauvegarde/restauration.
- pg_dump/pg_restore utilisent verify-full et le même certificat. Les variables PG* héritées ne peuvent pas rediriger leur connexion. Le wrapper Docker monte uniquement le certificat fourni, en lecture seule.

Références : [TLS node-postgres](https://node-postgres.com/features/ssl), [vérification PostgreSQL](https://www.postgresql.org/docs/18/libpq-ssl.html), [variables libpq](https://www.postgresql.org/docs/18/libpq-envars.html).

## Modèle de configuration

[infra/preproduction.env.example](../infra/preproduction.env.example) rassemble les variables de préproduction sans secret. Le copier hors dépôt, remplacer les adresses example.test, ajuster les chemins montés et remplir les services disponibles. Ne pas utiliser ce modèle sans adaptation ni reprendre les secrets du développement. Le port 3000 est celui de l’image derrière le proxy HTTPS ; le domaine réel de recette reste à fournir.

## Contrôle de préparation

Depuis apps/api, après compilation, avec la configuration de préproduction dans un fichier hors dépôt :

~~~sh
node --env-file=/chemin/hors-depot/preproduction.env dist/preflight.js
node --env-file=/chemin/hors-depot/preproduction.env dist/preflight.js --connect
~~~

La commande sans --connect vérifie la configuration et les encodeurs FFmpeg locaux ; elle n’effectue aucun envoi et ne se connecte pas à la base. --connect ajoute une requête en lecture seule : PostgreSQL ≥18, TLS actif et rôle non super-utilisateur. Si TLS vérifié manque, la connexion n’est pas tentée. Codes de sortie : 0 configuration contrôlée, 1 préparation incomplète ou échec, 2 arguments invalides. Le résultat affiche des états et des noms de variables, jamais de valeur secrète.

Le code 0 ne prouve pas la réception des notifications, les droits S3, la séparation des environnements, le domaine SMTP, les sauvegardes, les textes approuvés ou la recette. OpenAPI public activé est signalé. La commande doit être exécutée à l’intérieur de l’environnement cible pour lire les chemins montés.

## Préparation à fournir par Choof CV

| Élément | Informations nécessaires, sans secret dans la conversation |
| --- | --- |
| Hébergeur et domaine | Choix, région, domaine de recette ; accès à transmettre par le canal prévu |
| PostgreSQL | Serveur, base de préproduction séparée, rôle applicatif et autorité PEM |
| S3 | Endpoint HTTPS, région, compartiment privé distinct |
| E-mail | Domaine expéditeur et paramètres du fournisseur de lancement |
| Apple / Firebase | Comptes Choof CV et fichiers APNs/FCM à déposer hors dépôt |
| Twilio | Compte Choof CV et expéditeur autorisé |
| LiveKit | Configuration de recette ; clé dédiée lors de la mise en production |

L’état de ces comptes et le domaine ne sont pas encore confirmés dans cette reprise. Les validations de Hiba restent celles de la passation, notamment maquettes, textes, conservation et arabe. L’utilisateur a déjà demandé la réalisation de l’espace recruteur web dans cette session. Il est réalisé dans CHOOFCV, mais son intégration dans CHOOFCV-auth reste à faire ; le choix de ce dépôt ne vaut pas abandon de cette demande.

## Vérification du lot

- API : **290/290 tests unitaires** réussis ; les 17 tests de configuration/TLS/préparation ont été rejoués après la vérification explicite du nom de serveur.
- PostgreSQL TLS : **3/3 tests d’intégration** réussis sous WSL : pool API, migrations réelles, pg_dump/pg_restore via le wrapper Docker, refus d’une autre autorité et d’un certificat pour un autre nom.
- Typecheck API, compilation, lint et format des fichiers concernés : réussis. Contrôle Git des espaces : réussi. Aucune migration requise pour ce changement de connexion.
- Licences : **890 paquets contrôlés, 0 non autorisé**. Les index pnpm locaux manquants ont été réparés par réinstallation des versions figées ; le lockfile est inchangé et ses contrôles de supply-chain passent.
- Contrôle de préparation exécuté sur la configuration locale : code 1 attendu. FFmpeg et ses trois encodeurs, SMTP chiffré et LiveKit sont configurés ; mode production, PostgreSQL TLS, S3 HTTPS, Twilio et APNs/FCM restent à fournir pour la préproduction. La connexion PostgreSQL non chiffrée n’a pas été tentée.

Les tests TLS utilisent un conteneur PostgreSQL neuf, des certificats éphémères générés par OpenSSL et une base de restauration distincte. Aucune base de développement ou de production n’est utilisée par ces tests. Ces preuves ne constituent pas une recette mobile, une validation de fournisseurs ni une certification de la CI globale. La passation reste le point de référence pour les parties non modifiées.

## Suite

Une fois l’hébergeur et le domaine disponibles : créer la préproduction séparée, configurer ses fichiers hors dépôt, exécuter ce contrôle dans l’image, appliquer les migrations avec contrôle d’ordre conservé, tester santé et console, puis reconstruire les versions EAS avant la recette. Sauvegarde et restauration sont à démontrer sur cet environnement. Les [11 parcours de recette](PLAN-DE-RECETTE.md) et le procès-verbal restent nécessaires pour clôturer.
