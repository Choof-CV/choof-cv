# CHOOF CV — Runbook de l'environnement local (LOT 02)

| Élément | Valeur |
|---|---|
| Portée | Services de développement locaux du LOT 02 uniquement |
| Poste de référence | Windows 10 ou 11 + WSL2 + Ubuntu 24.04 LTS (D-038, D-039 ; statut du poste Windows 10 : O-031) |
| Décisions et preuves | [TECHNICAL-DECISIONS.md](TECHNICAL-DECISIONS.md), sections 4 ter à 4 septies |

Ce document est un guide opérationnel : il dit **quoi faire, dans quel ordre**. Les justifications, versions vérifiées, empreintes et résultats de tests sont dans TECHNICAL-DECISIONS.md.

## Services du LOT 02

| Service | Version | Accès (poste local uniquement) | Fichier Compose | Données |
|---|---|---|---|---|
| PostgreSQL | 18.6 | `127.0.0.1:5432`, base et rôle `choofcv_dev` | `compose.yaml` | volume `choofcv-postgres-data` |
| SeaweedFS (S3) | 4.47 | `http://127.0.0.1:8333`, bucket `choofcv-dev` | `compose.s3.yaml` | volume `choofcv-s3-data` |
| Mailpit (e-mail) | v1.31.2 | SMTP `127.0.0.1:1025` ; web et API `http://localhost:8025` | `compose.mailpit.yaml` | aucune (volontaire) |

Images épinglées par version et empreinte (D-043), téléchargées depuis Docker Hub (`docker.io`), registre autorisé par D-044. Aucun port n'est exposé sur le réseau local.

**Valkey (magasin clé-valeur) n'est pas installé au LOT 02** : choix accepté (O-027), installation prévue au **LOT 09**.

## 1. Prérequis

- Windows 10 ou 11 avec la virtualisation activée et au moins 10 Go libres sur le disque système (images, volumes, distribution Ubuntu).
- Droits administrateur Windows (installation de WSL uniquement).
- Git, Node.js et pnpm pour l'outillage du dépôt : voir [README](../README.md#prérequis).
- **Docker Desktop et Podman ne sont pas utilisés** (D-038).

## 2. WSL2 et Ubuntu 24.04

Dans PowerShell **administrateur** :

```powershell
wsl --install -d Ubuntu-24.04
```

Redémarrer si demandé, ouvrir « Ubuntu 24.04 » et créer l'utilisateur Linux. Vérifier ensuite :

```powershell
wsl -l -v
```

Attendu : `Ubuntu-24.04`, `VERSION 2`. Dans Ubuntu :

```bash
systemctl is-system-running
```

Attendu : `running` (ou `degraded`). Si systemd est absent, ajouter dans `/etc/wsl.conf` les lignes `[boot]` et `systemd=true`, puis exécuter `wsl --shutdown` dans PowerShell et rouvrir Ubuntu.

## 3. Docker Engine et Docker Compose (dans Ubuntu)

1. Installer Docker Engine et le plugin Compose depuis le **dépôt officiel Docker** en suivant `https://docs.docker.com/engine/install/ubuntu/` (méthode « Install using the apt repository », paquets `docker-ce`, `docker-ce-cli`, `containerd.io`, `docker-buildx-plugin`, `docker-compose-plugin`). Ne pas installer le paquet Ubuntu `docker.io`. Versions validées : Docker Engine 29.8.1, Compose 5.5.1.
2. Autoriser l'utilisateur sans `sudo` (D-045 : privilèges équivalents à root, choix accepté pour le poste de développement) :

   ```bash
   sudo usermod -aG docker "$USER"
   ```

   Fermer puis rouvrir le terminal Ubuntu.
3. Vérifier :

   ```bash
   docker version
   docker compose version
   systemctl is-enabled docker
   docker info --format '{{.ServerVersion}}'
   ```

   Attendu : versions affichées sans `sudo`, service `enabled`.

## 4. Dépôt et secrets locaux (hors Git)

Toutes les commandes suivantes s'exécutent **dans Ubuntu**, à la racine du dépôt. Le dépôt peut rester sur le disque Windows, par exemple `cd /mnt/c/Users/<utilisateur>/Desktop/CHOOFCV`.

Les secrets vivent dans `~/.choofcv` (Ubuntu), **jamais dans le dépôt**. Les commandes ci-dessous n'écrasent jamais un fichier existant.

1. Mots de passe PostgreSQL :

   ```bash
   install -d -m 700 ~/.choofcv
   install -d -m 755 ~/.choofcv/postgres/secrets
   for f in postgres_superuser_password choofcv_dev_password; do
     p=~/.choofcv/postgres/secrets/$f
     [ -e "$p" ] || { head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32 > "$p"; chmod 644 "$p"; }
   done
   ```

2. Configuration S3 locale (clés générées, jamais affichées ; refus d'un répertoire situé dans le dépôt) :

   ```bash
   bash infra/docker/seaweedfs/generate-local-s3-config.sh
   ```

3. Fichier `.env` local (ignoré par Git, ne contient que des chemins) :

   ```bash
   [ -e .env ] || cp .env.example .env
   sed -i "s#/home/<utilisateur>#$HOME#g" .env
   grep -E '^CHOOFCV_' .env
   ```

   Attendu : deux chemins absolus sous votre répertoire personnel Ubuntu.

## 5. Démarrer les services

Depuis Windows (PowerShell, à la racine du dépôt) :

```powershell
pnpm dev:up
```

ou directement dans Ubuntu :

```bash
bash scripts/dev-services.sh up
```

Le script valide d'abord les trois fichiers Compose (une variable manquante arrête tout avec un message explicite), télécharge si besoin les images épinglées, démarre les services, attend qu'ils soient prêts puis affiche leur état.

**Important** : WSL arrête Ubuntu environ 10 s après la fermeture de la dernière session, ce qui arrête aussi les services. **Garder un terminal Ubuntu ouvert** pendant le développement ; les services repartent seuls à la réouverture (`restart: unless-stopped`).

## 6. Vérifier la santé

```bash
bash scripts/dev-services.sh status
```

Attendu : trois conteneurs `running` (SeaweedFS et Mailpit `healthy`) et trois sondes `OK` (PostgreSQL `pg_isready`, S3 `/healthz`, Mailpit `/readyz`). L'interface Mailpit s'ouvre dans un navigateur Windows sur `http://localhost:8025`.

## 7. Arrêter

```powershell
pnpm dev:down
```

ou `bash scripts/dev-services.sh down` dans Ubuntu. Conteneurs et réseaux sont supprimés ; **les volumes et donc les données sont conservés**. Ne jamais utiliser `docker compose ... down -v`, qui supprime les données.

## 8. Redémarrer

- Après un arrêt par `dev:down` : relancer `dev:up`.
- Après un redémarrage de Windows ou `wsl --shutdown` : rouvrir Ubuntu ; les services démarrés repartent automatiquement. Vérifier avec `status`.

## 9. Vérifier la persistance

```bash
docker exec choofcv-postgres psql -U choofcv_dev -d choofcv_dev -c "create table runbook_persistance (id int); insert into runbook_persistance values (1);"
bash scripts/dev-services.sh down
bash scripts/dev-services.sh up
docker exec choofcv-postgres psql -U choofcv_dev -d choofcv_dev -Atc "select count(*) from runbook_persistance;"
docker exec choofcv-postgres psql -U choofcv_dev -d choofcv_dev -c "drop table runbook_persistance;"
```

Attendu : `1` après le redémarrage, puis table supprimée. Les volumes `choofcv-postgres-data` et `choofcv-s3-data` restent listés par `docker volume ls`. Mailpit n'a **pas** de persistance : sa boîte est vide après chaque redémarrage (choix documenté).

## 10. Dépannage minimal

| Symptôme | Cause probable | Action |
|---|---|---|
| `Définir CHOOFCV_..._SECRETS_DIR` | `.env` absent ou incomplet | Refaire l'étape 4.3 |
| `permission denied ... docker.sock` | Utilisateur hors du groupe `docker` | Étape 3.2, puis rouvrir le terminal |
| `le démon Docker ne répond pas` | Service arrêté | `sudo systemctl start docker` |
| Services arrêtés sans action | Arrêt automatique de WSL | Garder un terminal Ubuntu ouvert ; `status` |
| `port is already allocated` | Port 5432, 8333, 1025 ou 8025 déjà utilisé | Arrêter l'autre outil local |
| Avertissement `volume ... already exists but was not created by Docker Compose` | Volume PostgreSQL créé avant la configuration Compose | Sans effet ; le volume est bien utilisé |
| `bad interpreter` ou `\r` dans un script | Fins de ligne Windows | Le dépôt impose LF (`.gitattributes`) ; recloner sans conversion |

## 11. Emplacement des secrets

| Élément | Emplacement (Ubuntu) |
|---|---|
| Mots de passe PostgreSQL | `~/.choofcv/postgres/secrets/` (`postgres_superuser_password`, `choofcv_dev_password`) |
| Configuration et clés S3 | `~/.choofcv/s3/` (`s3.json`, `admin_*_key`, `app_*_key`) |
| Chemins vers ces répertoires | `.env` à la racine du dépôt (ignoré par Git) |

Mailpit n'utilise aucun secret.

## 12. Ce qui ne doit jamais être commité

- le fichier `.env` et tout autre fichier `.env.*` réel (seul `.env.example`, sans valeur, est versionné) ;
- le contenu de `~/.choofcv/` : mots de passe, clés S3, `s3.json` ;
- des sauvegardes ou exports de base, des e-mails capturés par Mailpit, des objets du bucket local.

Avant chaque commit : `pnpm secrets:scan:staged` (gitleaks) si gitleaks est installé ; la CI analyse de toute façon l'historique complet.

## 13. Prévu maintenant / reporté

| Élément | Statut |
|---|---|
| PostgreSQL 18.6, SeaweedFS 4.47, Mailpit v1.31.2 | Installés et validés (LOT 02) |
| `pnpm dev:up` / `pnpm dev:down` | Disponibles (LOT 02) |
| Valkey 9.1.x | Choix accepté (O-027) ; **installation au LOT 09** |
| API, applications, migrations, ORM | LOT 03 et suivants |
| Environnements staging et production | Lots ultérieurs (hébergeur : O-001) |

## Annexe — Validation sur poste vierge

Critère du roadmap : « poste vierge opérationnel via le runbook seul ». Procédure à dérouler sur une machine ou une VM Windows **sans** WSL, Docker ni secrets CHOOF CV, en n'utilisant que ce document :

| # | Étape | Résultat attendu |
|---|---|---|
| 1 | Sections 1 et 2 | `wsl -l -v` : `Ubuntu-24.04`, version 2 ; systemd `running` |
| 2 | Section 3 | `docker version` et `docker compose version` sans `sudo` |
| 3 | Clonage du dépôt, `corepack enable`, `pnpm install` (README) | Installation sans erreur |
| 4 | Section 4 | Secrets créés sous `~/.choofcv`, `.env` avec deux chemins ; `git status` n'affiche ni `.env` ni secret |
| 5 | Lancer `dev:up` **avant** l'étape 4.3 (test négatif) | Arrêt avec un message `Définir CHOOFCV_..._SECRETS_DIR` ; aucun service démarré |
| 6 | Section 5 | Trois services démarrés |
| 7 | Section 6 | Trois sondes `OK` ; `http://localhost:8025` s'ouvre sous Windows |
| 8 | Section 9 | Donnée PostgreSQL conservée après `down` / `up` |
| 9 | Section 7 | Services arrêtés, volumes listés |

Consigner la date, la machine, les versions obtenues et tout écart dans l'historique de TECHNICAL-DECISIONS.md.
