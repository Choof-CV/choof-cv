# CHOOF CV — Mise en préproduction chez Scaleway, pas à pas (20/10/2026)

Guide d'exécution de [NEXT-STEPS-TO-HOSTING.md](NEXT-STEPS-TO-HOSTING.md) §4 pour l'hébergeur retenu (Scaleway, Paris).
Référence des variables et des commandes : [DEPLOIEMENT-ET-REPRISE.md](DEPLOIEMENT-ET-REPRISE.md). Lancement du serveur :
[`infra/preproduction/compose.yaml`](../infra/preproduction/compose.yaml) (D-071).

Règles : tous les comptes au nom de Choof CV (§12.3) ; **aucun secret dans la conversation ni dans le dépôt** — les
mots de passe et clés vont directement dans des fichiers du serveur. Base, stockage et secrets de la préproduction sont
distincts de ceux de la future production.

## Architecture

```
Téléphones ──HTTPS──► recette.<domaine> ──┐
Navigateur ─HTTPS──► admin-recette.<domaine> ─┤  Instance Ubuntu (Docker Compose)
                                           │   proxy (Caddy, HTTPS automatique, console)
                                           │   api (HTTP interne) + worker (vidéos, push, rappels)
                                           ├──TLS vérifié──► PostgreSQL géré (Scaleway)
                                           └──HTTPS───────► Object Storage privé (Scaleway)
```

## Étape 0 — Prérequis (Choof CV)

- Carte de paiement et vérification d'identité sur Scaleway ; Omar invité sur l'organisation.
- Nom de domaine acheté ; accès à sa zone DNS.

## Étape 1 — Base PostgreSQL gérée

Console Scaleway → **Managed Databases** → *Create a Database Instance* :

1. Région **Paris (fr-par)** ; moteur **PostgreSQL 18**. **Si la version 18 n'est pas proposée : s'arrêter** (le code
   exige PostgreSQL ≥ 18 ; adaptation à décider avant d'aller plus loin).
2. Plus petit type de nœud, sans haute disponibilité (préproduction) ; sauvegardes automatiques **activées**.
3. Nom d'instance : `choofcv-preproduction`. L'utilisateur administrateur demandé à la création reste réservé à
   l'exploitation : son mot de passe est noté dans le gestionnaire de mots de passe de Choof CV, pas ailleurs.
4. Onglet *Databases* : créer `choofcv_preproduction`.
5. Onglet *Users* : créer `choofcv_preproduction`, **sans** droit administrateur ; permission **All** sur la base
   `choofcv_preproduction` (les migrations créent les tables). Mot de passe long et aléatoire.
6. Télécharger le **certificat TLS** de l'instance (`postgres-ca.pem`) et noter l'**adresse** et le **port** du point
   d'accès public.
7. Après l'étape 3 : restreindre les accès réseau (*Allowed IPs*) à la seule adresse du serveur.

## Étape 2 — Stockage des fichiers (Object Storage)

1. **Object Storage** → *Create bucket* : `choofcv-preproduction-medias`, région **fr-par**, visibilité **privée**.
2. **IAM** → *Applications* → créer `choofcv-preproduction-api`, avec une politique *ObjectStorageFullAccess* limitée au
   projet ; générer une **clé d'API** pour cette application (identifiant d'accès et clé secrète, affichée une seule
   fois).
3. Valeurs : `MEDIA_S3_ENDPOINT=https://s3.fr-par.scw.cloud`, `MEDIA_S3_REGION=fr-par`,
   `MEDIA_S3_BUCKET=choofcv-preproduction-medias`.

## Étape 3 — Serveur

1. Sur le PC : `ssh-keygen -t ed25519 -C choofcv-preproduction` ; ajouter la clé **publique** (`.pub`) dans Scaleway
   (*Project* → *SSH keys*).
2. **Instances** → *Create Instance* : **fr-par-1**, **Ubuntu 24.04**, 2 à 4 vCPU et 8 Go (ex. POP2-2C-8G : l'encodage
   des vidéos est fait par le serveur), 40 Go au moins, adresse IPv4 publique.
3. *Security group* : entrées autorisées **22/tcp** (SSH), **80/tcp**, **443/tcp** et **443/udp** ; tout le reste refusé.
4. DNS du domaine : deux enregistrements **A** vers l'adresse du serveur — `recette` et `admin-recette`.

## Étape 4 — Préparer le serveur

```sh
ssh root@<adresse du serveur>
apt-get update && apt-get -y upgrade
# Docker Engine et Compose, dépôt officiel (https://docs.docker.com/engine/install/ubuntu/)
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
apt-get update && apt-get -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin git
```

Code : clé de déploiement **en lecture seule** (GitHub → dépôt `choof-cv` → *Settings* → *Deploy keys*), créée sur le
serveur (`ssh-keygen -t ed25519 -f ~/.ssh/choofcv-deploy`), puis :

```sh
GIT_SSH_COMMAND="ssh -i ~/.ssh/choofcv-deploy" git clone git@github.com:Choof-CV/choof-cv.git /opt/choofcv
```

## Étape 5 — Configuration et secrets (sur le serveur seulement)

```sh
install -d -m 0750 -o root -g 1000 /etc/choofcv/secrets
cp /opt/choofcv/infra/preproduction.env.example /etc/choofcv/choofcv.env
nano /etc/choofcv/choofcv.env     # remplacer chaque example.test (base, S3, SMTP) ; garder les chemins /run/secrets/...
```

Un fichier par secret dans `/etc/choofcv/secrets/`, saisi avec `nano` (jamais dans une commande, qui resterait dans
l'historique) : `database-password`, `postgres-ca.pem` (copié depuis le PC avec `scp`), `s3-access-key`,
`s3-secret-key`, `smtp-password`, puis ceux de Twilio, APNs, FCM et LiveKit quand les comptes existent. Ensuite :

```sh
chown root:1000 /etc/choofcv/secrets/* && chmod 0640 /etc/choofcv/secrets/*
```

Le compte « node » des conteneurs (uid 1000) lit les secrets ; personne d'autre sur le serveur.

Variables de Compose, `/opt/choofcv/infra/preproduction/.env` (hors dépôt, ignoré par Git) :

```sh
CHOOFCV_API_SITE=recette.<domaine>
CHOOFCV_ADMIN_SITE=admin-recette.<domaine>
CHOOFCV_ENV_FILE=/etc/choofcv/choofcv.env
CHOOFCV_SECRETS_DIR=/etc/choofcv/secrets
```

## Étape 6 — Construire, contrôler, migrer, démarrer

Depuis `/opt/choofcv` (alias pratique : `alias dc='docker compose -f infra/preproduction/compose.yaml'`) :

```sh
V=$(git rev-parse --short HEAD)
docker build -f apps/api/Dockerfile -t choofcv-api:preproduction .
docker build -f apps/api/Dockerfile --target migrate -t choofcv-migrate:preproduction .
docker build -f apps/admin/Dockerfile -t choofcv-proxy:preproduction .
docker build -f apps/api/Dockerfile --target backup -t choofcv-backup:preproduction .
docker tag choofcv-api:preproduction choofcv-api:$V   # version gardée pour un retour arrière

dc run --rm --no-deps api node dist/preflight.js --connect   # code 0 attendu (TLS, PostgreSQL ≥ 18, rôle non admin)
dc --profile outils run --rm migrate up                     # toutes les migrations, contrôle d'ordre conservé
dc up -d
dc ps                                                       # api « healthy », worker et proxy « running »
curl -fsS https://recette.<domaine>/health                  # {"status":"ok","checks":{"database":"up"}}
```

Le relais obtient seul les certificats HTTPS au premier démarrage (DNS de l'étape 3 nécessaires). Journaux :
`dc logs -f api worker proxy`.

## Étape 7 — Comptes du personnel

Mot de passe dans un fichier temporaire, supprimé juste après :

```sh
nano /root/staff-password
dc run --rm --no-deps -v /root/staff-password:/run/staff-password:ro api \
  node db/staff.ts create --role ADMIN --email <adresse de Hiba> --password-file /run/staff-password
shred -u /root/staff-password
```

Puis se connecter à `https://admin-recette.<domaine>` ; même commande avec `--role MODERATOR` si besoin.

## Étape 8 — Sauvegardes et exercice de restauration (§15 « Sauvegarde »)

Service `backup` du lancement du serveur (D-073) : base **et** fichiers, même instantané, empreintes SHA-256
([BACKUP-RESTORE.md](BACKUP-RESTORE.md)). Dossier des sauvegardes, réservé au compte des conteneurs :

```sh
install -d -m 0700 -o 1000 -g 1000 /var/backups/choofcv
dc --profile outils run --rm backup        # première sauvegarde : « Sauvegarde complète : /backups/choofcv-… »
```

Chaque nuit à 3 h (heure du serveur), avec `crontab -e` :

```cron
0 3 * * * cd /opt/choofcv && docker compose -f infra/preproduction/compose.yaml --profile outils run --rm backup >> /var/log/choofcv-backup.log 2>&1
```

Conservation : les 14 dernières sauvegardes complètes (`CHOOFCV_BACKUP_KEEP` dans `infra/preproduction/.env` ; durée à
décider par Choof CV, O-013). Une sauvegarde incomplète (fichier absent du stockage) n'est jamais supprimée et se
voit dans le journal.

**Exercice de restauration** (preuve exigée avant la production) : la dernière sauvegarde est restaurée dans un
serveur PostgreSQL jetable lancé dans le conteneur, puis contrôlée (migrations, nombre de lignes de chaque table,
empreintes des fichiers) ; aucune base existante n'est touchée.

```sh
dc --profile outils run --rm backup sh -c 'sh scripts/restore-drill-local.sh "$(ls -d /backups/choofcv-* | tail -1)"'
```

Copier la sortie (« Restauration terminée … tables vérifiées », « Exercice réussi ») dans `docs/evidence/`.

**Copie hors site** : les sauvegardes restent sur le disque du serveur. En complément, les sauvegardes automatiques de
la base gérée (étape 1) et le stockage des fichiers chez Scaleway sont indépendants du serveur. Copie chiffrée dans
une autre région : à décider (O-001, O-013).

## Étapes suivantes

- **Supervision** : surveillance externe de `https://recette.<domaine>/health`.
- **Envois réels** : e-mail du domaine, SMS, push, appel LiveKit, preuves dans `docs/evidence/`.
- **Application** : `EXPO_PUBLIC_API_URL=https://recette.<domaine>` dans l'environnement EAS, puis
  `eas build --profile preview`, et la recette ([PLAN-DE-RECETTE.md](PLAN-DE-RECETTE.md)).

## Mise à jour

```sh
cd /opt/choofcv && GIT_SSH_COMMAND="ssh -i ~/.ssh/choofcv-deploy" git pull --ff-only
# reconstruire les quatre images (étape 6), puis :
dc --profile outils run --rm migrate up && dc up -d
```

Retour arrière : `docker tag choofcv-api:<version précédente> choofcv-api:preproduction && dc up -d` (les migrations
déjà appliquées restent ; voir [DEPLOIEMENT-ET-REPRISE.md](DEPLOIEMENT-ET-REPRISE.md) §5).
