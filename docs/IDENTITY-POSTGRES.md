# Authentification et PostgreSQL — lot de recette

Implémentation du 7 octobre 2026. Le module permet de tester Speed Meetings avec des comptes inscrits et vérifiés, des profils enregistrés, une entreprise validée par un administrateur et un stockage PostgreSQL. Il complète la démo fictive ; il ne certifie pas la livraison du MVP complet.

## Accès sur ce poste

- Application de recette : <http://127.0.0.1:3000/recruitment>.
- Codes e-mail capturés dans Mailpit : <http://127.0.0.1:8025>.
- Administration : connexion sur la même application avec `admin@choofcv.example`, puis « Mon compte ». Le mot de passe aléatoire est conservé dans `C:/Users/omare/AppData/Local/Temp/choofcv-private/admin-password`, hors dépôt. Il n'est pas affiché dans les logs.
- Ancienne démo à comptes fictifs : commande `pnpm demo:speed-meetings`, port 3100, fichier local indépendant.

Les e-mails sont capturés localement, sans envoi dans une boîte externe. La configuration de recette et les textes légaux de test sont interdits en production. Les profils créés dans cette version sont de vrais enregistrements locaux, pas des comptes de production.

## Parcours de recette

1. Ouvrir l'application, inscrire un candidat avec un e-mail et un mot de passe d'au moins douze caractères. Choisir le rôle, accepter explicitement les textes de test et le traitement des données.
2. Consulter le message correspondant dans Mailpit, saisir le code à six chiffres dans l'application, puis se connecter. Le code expire après dix minutes, est utilisable une seule fois et est bloqué après cinq mauvaises tentatives. Un renvoi invalide le précédent code.
3. Enregistrer ville, titre, compétences et choix d'alertes urgentes dans « Mon compte ».
4. Dans une autre fenêtre, inscrire et vérifier un recruteur. Compléter identité de l'entreprise, ville, secteur, fonction du représentant, téléphone et description. Son statut est `pending` et la publication est bloquée.
5. Se connecter comme administrateur dans une troisième fenêtre. Vérifier les informations, saisir le motif et valider ou refuser l'entreprise.
6. Le recruteur actualise son statut dans « Mon compte ». Une entreprise vérifiée peut publier un Speed Meeting. Une modification de sa fiche exige une nouvelle validation.
7. Tester inscription, liste d'attente, promotion après retrait, salle d'attente, entretien et décision. Le nom de l'entreprise publié provient de sa fiche approuvée, même si un client tente d'en envoyer un autre.
8. Redémarrer l'API : comptes, sessions non expirées, profils, événements, créneaux, candidatures aux événements, notifications et décisions persistent. La signalisation audiovisuelle reste en mémoire ; les appels doivent être rejoints après redémarrage.
9. Tester « Mot de passe oublié », récupérer le code dans Mailpit et choisir un nouveau mot de passe. Tous les anciens tokens du compte doivent être refusés.

L'interface française/arabe et le RTL sont conservés. Le module admin de cette étape gère uniquement la vérification des entreprises ; ce n'est pas encore la console d'administration complète du CDC.

## Démarrage et secrets

La configuration privée `.env` de ce poste a été complétée, sans mise en Git. Le secret HMAC et le mot de passe admin sont dans un répertoire privé temporaire hors dépôt. Pour un poste durable, déplacer ces fichiers vers un emplacement privé pérenne, puis mettre à jour leurs chemins dans `.env` ; conserver le même secret HMAC pour les challenges en cours.

Sous Windows, garder cette commande ouverte dans un terminal pendant la recette :

```powershell
pnpm.cmd dev:keepalive
```

Dans un autre terminal :

```powershell
pnpm.cmd dev:identity
```

Les services systemd ne maintiennent pas à eux seuls une instance WSL active ; la commande de maintien évite leur arrêt pendant la recette. [Documentation Microsoft WSL](https://learn.microsoft.com/en-us/windows/wsl/systemd).

Sur un autre poste, préparer les services du runbook et les variables de `.env.example` :

| Variable | Usage |
| --- | --- |
| `AUTH_ENABLED=true` | Active comptes réels et stockage métier PostgreSQL |
| `AUTH_HMAC_KEY_FILE` | Fichier privé hors dépôt, secret aléatoire d'au moins 32 caractères |
| `AUTH_DELIVERY=mailpit` | Capture dans le Mailpit local existant |
| `AUTH_MAILPIT_URL` | Adresse HTTP de boucle locale, défaut `http://127.0.0.1:8025` |
| `AUTH_DELIVERY=outbox` | Alternative de test : messages locaux dans le répertoire privé configuré |
| `AUTH_OUTBOX_DIRECTORY` | Répertoire privé de cette alternative, jamais publié |
| `DATABASE_SCHEMA` | Défaut `choofcv_v1`, nom validé et isolé du schéma `public` existant |
| `AUTH_ADMIN_EMAIL`, `AUTH_ADMIN_PASSWORD_FILE` | Bootstrap admin, uniquement via CLI |

Commandes depuis la racine :

```powershell
pnpm.cmd --filter @choofcv/api build
pnpm.cmd --filter @choofcv/api db:migrate
pnpm.cmd --filter @choofcv/api auth:admin
pnpm.cmd --filter @choofcv/api start
```

Exécuter `auth:admin` une seule fois sur une base nouvelle : elle refuse de remplacer ou de promouvoir un compte existant. Aucun endpoint public ne crée un administrateur. Le schéma et les tables de recette sont créés par le rôle PostgreSQL local propriétaire de la base ; en production, prévoir un rôle de migration distinct du rôle applicatif.

## Stockage et protections

- Migration SQL versionnée dans `apps/api/migrations/001-identity-and-meetings.sql`, registre et checksum dans le schéma dédié. Migration idempotente ; changement d'un fichier déjà appliqué refusé. Les tables préexistantes de `public` sont conservées.
- Utilisateurs et rôles, consentements versionnés/date, profils candidat, entreprises et décisions admin, challenges, sessions, limites de tentatives, outbox et audit d'identité.
- Tables métier `live_events`, `live_slots`, `live_registrations`, `live_notifications` et `live_audit`, avec clés étrangères et contraintes d'unicité d'inscription et de place.
- Transactions et verrou PostgreSQL pour préserver la capacité avec deux instances concurrentes. Les droits entreprise et critères utilisent le répertoire courant sous verrou. Pour cette première étape, le repository charge l'état métier sous un verrou global ; pagination et granularité des verrous restent à optimiser avant une charge importante.
- Mots de passe scrypt avec sel aléatoire (`N=131072`, `r=8`, `p=1`). Tokens de 32 octets aléatoires, seuls leurs SHA-256 sont stockés ; expiration après huit heures, révocation au logout et lors d'un reset.
- Codes HMAC liés au challenge ; payloads de l'outbox chiffrés AES-256-GCM, effacés après livraison locale. L'outbox non livrée est retentée toutes les quinze secondes. Les retries peuvent produire plusieurs copies du même message, avec le même code.
- Limites persistées par compte/adresse réseau, clés HMAC sans e-mail ni IP en clair dans les clés de throttling ; messages d'authentification génériques pour les identifiants incorrects et demandes de code.
- Le mot de passe du rôle PostgreSQL WSL est lu directement dans son fichier existant, sans copie Windows ni affichage.
- Aucune dépendance npm, licence nouvelle ou prestation payante ajoutée.

API : `/v1/auth/*`, `/v1/profiles/*`, `/v1/speed-meetings/*`. OpenAPI : `/docs`. Les routes métier utilisent un token Bearer ; les anciens comptes de démonstration ne permettent pas une connexion dans l'API réelle.

## Vérifications réalisées

- 61 tests unitaires/API réussis, comprenant les régressions de la démo et la cryptographie/configuration d'identité.
- 10 tests d'intégration réussis sur le PostgreSQL local réel, dans un schéma temporaire isolé ensuite supprimé : migrations, code unique/expiration/tentatives, consentements, vérification entreprise, capacité concurrente et promotion, persistance des sessions, droits et reset de mot de passe.
- Parcours HTTP réel exécuté sur l'API démarrée : santé 200, inscription, réception/capture du message dans Mailpit, vérification, connexion, profil candidat, liste Speed Meeting et déconnexion. Un compte fictif de recette technique a été conservé à cette occasion.
- Build, lint/typecheck API et syntaxe du client web vérifiés. Pas de certification de l'interface en navigateur automatisé ni du direct audiovisuel sur téléphones pendant cette étape.
- Les contrôles globaux de format/licences ont les limites préexistantes décrites dans `SPEED-MEETINGS.md` ; ils ne sont pas présentés comme validés.

En CI, les tests d'intégration utilisent Testcontainers. Pour utiliser explicitement les services locaux déjà en place sur Windows, en conservant la session WSL ouverte :

```powershell
$env:CHOOFCV_TEST_EXISTING_DATABASE='true'
pnpm.cmd --filter @choofcv/api exec vitest run --config vitest.integration.config.mts test/integration/identity-meetings.test.ts
```

## Suite avant livraison

Le parcours mobile de comptes/profils/inscriptions et notifications in-app est maintenant disponible : voir [MOBILE-RECRUITMENT.md](MOBILE-RECRUITMENT.md). Les notifications push et la visio native restent à intégrer. Il faut également approuver les textes légaux et le fournisseur e-mail/SMS de production, compléter les profils du CDC (expériences, formations, documents, visibilité), la modération et les droits de conservation/export/suppression, valider le direct/TURN et sa présence multi-instance, puis faire recette appareils/réseaux, sauvegarde/restauration et remise des accès. Les données de test et leurs secrets temporaires ne doivent pas être repris tels quels pour la production.
