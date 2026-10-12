# CHOOF CV — Runbook de l'environnement local (LOT 02, API du LOT 03)

| Élément | Valeur |
|---|---|
| Portée | Services de développement locaux du LOT 02 ; API locale du LOT 03 (section 14) |
| Poste de référence | Windows 10 ou 11 + WSL2 + Ubuntu 24.04 LTS (D-038, D-039 ; statut du poste Windows 10 : O-031) |
| Décisions et preuves | [TECHNICAL-DECISIONS.md](TECHNICAL-DECISIONS.md), sections 4 ter à 4 octies |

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
| API NestJS (squelette : `/health`, OpenAPI, erreurs RFC 9457, logs JSON) et worker | Disponibles (LOT 03, section 14) |
| Applications mobile et d'administration, ORM, migrations, authentification, logique métier | Lots suivants |
| Environnements staging et production | Lots ultérieurs (hébergeur : O-001) |

## 14. API (LOT 03)

L'API (`apps/api`, NestJS) et son worker n'ont **aucune logique métier** au LOT 03. Les tests unitaires et API tournent sous Windows (`pnpm test`) ; ce qui a besoin de Docker (démarrage contre PostgreSQL, tests d'intégration Testcontainers, image) s'exécute **dans Ubuntu**, avec un Node.js propre à Ubuntu.

### 14.1 Node.js dans Ubuntu (une fois)

Binaire officiel Node.js 24.12.0 (version de `.nvmrc`), vérifié par SHA-256, installé dans le répertoire de l'utilisateur, sans `sudo` :

```bash
V=24.12.0; F=node-v$V-linux-x64.tar.xz
mkdir -p ~/.local/opt && cd /tmp
curl -fsSLO https://nodejs.org/dist/v$V/SHASUMS256.txt
curl -fsSLO https://nodejs.org/dist/v$V/$F
grep " $F\$" SHASUMS256.txt | sha256sum -c -
tar -xJf "$F" -C ~/.local/opt && ln -sfn ~/.local/opt/node-v$V-linux-x64 ~/.local/opt/node
echo 'export PATH="$HOME/.local/opt/node/bin:$PATH"' >> ~/.profile
```

Rouvrir le terminal Ubuntu, puis vérifier : `node --version` (attendu `v24.12.0`).

**Important** : les dépendances sont installées **depuis Windows** (`pnpm install`, qui récupère aussi les binaires natifs Linux, voir `pnpm-workspace.yaml`). Ne **jamais** lancer `pnpm` dans Ubuntu sur ce dépôt : pnpm voudrait réinstaller le `node_modules` partagé pour Linux et casserait l'installation Windows. Dans Ubuntu, on appelle `node` directement, comme ci-dessous.

### 14.2 Configuration

Ajouter au `.env` local la variable de l'API (chemin du mot de passe créé à l'étape 4.1, jamais le mot de passe lui-même) :

```bash
grep -q '^DATABASE_PASSWORD_FILE=' .env || echo "DATABASE_PASSWORD_FILE=$HOME/.choofcv/postgres/secrets/choofcv_dev_password" >> .env
```

Les autres variables ont des valeurs par défaut (voir `.env.example`) ; une variable obligatoire manquante arrête l'API avec un message explicite.

### 14.3 Démarrer l'API

Services démarrés (section 5), puis dans Ubuntu :

```bash
cd apps/api
node node_modules/typescript/bin/tsc -p tsconfig.build.json
node --env-file-if-exists=../../.env dist/main.js
```

Le premier démarrage peut prendre plusieurs minutes (lecture des modules sur le disque Windows). Ensuite, dans un navigateur Windows :

| Adresse | Attendu |
|---|---|
| `http://localhost:3000/health` | `{"status":"ok","checks":{"database":"up"}}` |
| `http://localhost:3000/docs` | Documentation OpenAPI (Swagger UI) |
| `http://localhost:3000/openapi.json` | Contrat OpenAPI 3 |
| `http://localhost:3000/v1/...` | Routes de l'API (aucune au LOT 03 : 404 `application/problem+json`) |

L'API écoute sur `127.0.0.1` uniquement. Worker : `node --env-file-if-exists=../../.env dist/worker.js` (aucun traitement au LOT 03). Arrêt : `Ctrl+C`.

### 14.4 Tests

- Unitaires et API, sous Windows : `pnpm test`.
- Intégration PostgreSQL (Testcontainers), dans Ubuntu, depuis `apps/api` :

  ```bash
  node node_modules/vitest/vitest.mjs run --config vitest.integration.config.mts
  ```

  Le test démarre puis supprime son propre conteneur PostgreSQL (même image épinglée que `compose.yaml`) ; les services de développement ne sont pas touchés. Durée : plusieurs minutes depuis le disque Windows.

### 14.5 Image Docker de l'API

Dans Ubuntu, à la racine du dépôt :

```bash
docker build -f apps/api/Dockerfile -t choofcv-api:local .
docker build -f apps/api/Dockerfile --target migrate -t choofcv-migrate:local .
bash apps/api/scripts/validate-image.sh choofcv-api:local choofcv-migrate:local
```

La validation démarre une base et l'API dans des conteneurs temporaires (supprimés à la fin), applique les migrations avec l'image d'outillage (puis vérifie qu'un second passage n'a rien à faire) et vérifie l'utilisateur non root, `/health`, OpenAPI, le format d'erreur, les logs, FFmpeg (encodeur OpenH264, licence et sources présentes) et la commande des comptes du personnel. La CI exécute les mêmes commandes. Déploiement : [DEPLOIEMENT-ET-REPRISE.md](DEPLOIEMENT-ET-REPRISE.md).

### 14.6 Migrations de la base (LOT 08)

Migrations SQL versionnées dans `apps/api/db/migrations/` (D-007, node-pg-migrate 9.0.0 : O-002). Elles ne s'exécutent **jamais** au démarrage de l'API : uniquement par la commande ci-dessous. Configuration : la même que l'API (section 14.2, `DATABASE_PASSWORD_FILE`).

Services démarrés (section 5), puis dans Ubuntu, depuis `apps/api` :

```bash
node --env-file-if-exists=../../.env db/cli.ts up     # applique toutes les migrations en attente
node --env-file-if-exists=../../.env db/cli.ts down   # annule la DERNIÈRE migration appliquée (une seule)
```

- `up` relancé sans nouvelle migration : « Aucune migration à exécuter (up). », aucun changement.
- Suivi des migrations appliquées : table `schema_migrations`. Deux exécutions simultanées sont impossibles (verrou PostgreSQL) ; une migration qui échoue est entièrement annulée.
- `down` supprime les tables de la migration **et leurs données** : ne l'utiliser sur la base de développement qu'en connaissance de cause. Les tests de retour arrière s'exécutent sur des bases jetables (section 14.4), jamais sur `choofcv_dev`.
- Schéma et état des données des référentiels : [database/referentials.md](database/referentials.md).

### 14.7 Fichiers privés : photo de profil et CV PDF (Lot 3.D)

Stockage compatible S3 ; en développement, SeaweedFS (section 5, `compose.s3.yaml`, D-041). Configuration **facultative** de l'API : sans elle, l'API démarre et les routes de fichiers répondent 503.

1. Stockage démarré et configuration générée (sections 4 et 5 : `generate-local-s3-config.sh`, `docker compose -f compose.s3.yaml up -d`).
2. Dans `.env`, décommenter les variables `MEDIA_S3_*` de `.env.example` : adresse `http://127.0.0.1:8333`, bucket `choofcv-dev`, chemins des fichiers `app_access_key` et `app_secret_key` (identité `choofcv-app`, limitée à ce bucket). Les clés restent hors du dépôt.
3. Appliquer les migrations (section 14.6 : `up` applique aussi celles des lots 3.B et 3.C dont dépend la migration 3.D), puis redémarrer l'API.

Symptômes : une route de fichier qui répond **503** `storage_unavailable` signale un stockage non configuré (variables `MEDIA_S3_*` absentes du fichier d'environnement réellement passé à l'API) ou injoignable ; une erreur 500 sur `/v1/candidate/profile/*` signale en général des migrations non appliquées. Lancée depuis Ubuntu sur les fichiers du dépôt Windows (`/mnt/c`), l'API peut mettre environ deux minutes à répondre sur `/health` après un redémarrage de WSL (lecture lente des modules) : attendre avant de conclure à une panne.

Recette sur appareil (Expo Go), API et bundler démarrés, compte candidat avec profil de base enregistré (code de vérification : journal de l'API, pilote journal) :

| Photo | CV PDF |
|---|---|
| 1. Profil → « Choisir une photo » (galerie), recadrer, valider | 1. Profil → « Ajouter mon CV PDF », choisir un PDF |
| 2. Photo affichée à la place des initiales, message « Photo enregistrée. » | 2. Nom, taille et date affichés, message « CV enregistré. » |
| 3. « Changer de photo » : la nouvelle photo s'affiche | 3. « Ouvrir le CV » : le PDF s'ouvre dans une application du téléphone |
| 4. « Prendre une photo » : autorisation refusée → message, aucune ouverture de l'appareil photo | 4. « Remplacer » par un autre PDF : nouveau nom affiché, nouveau contenu à l'ouverture |
| 5. « Supprimer la photo » (confirmation) → retour aux initiales | 5. « Supprimer le CV » (confirmation) → « Aucun CV ajouté. » |
| 6. Erreur : API arrêtée pendant un envoi → message d'erreur, photo précédente conservée | 6. Erreur : document non PDF ou de plus de 10 Mo → message, CV précédent conservé |

Contrôles côté serveur après la recette : une seule ligne active par fichier dans `candidate_media`, file `media_storage_deletions` vide (anciens objets supprimés).

CV vidéo (Lot 3.E), mêmes prérequis (migration 3.E appliquée) : Profil → CV vidéo → guide, puis enregistrer (autorisations caméra et micro) ou importer une vidéo verticale de 30 à 90 s ; aperçu ; envoi → « En cours de traitement » puis « Brouillon » ; lecture ; « Recommencer » (nouvelle vidéo) ; archivage ; suppression. Erreurs attendues : vidéo horizontale ou de moins de 30 s refusée avec un message. La publication exige les référentiels `occupations` et `skills` (vides tant qu'aucune source n'est validée).

Recette iPhone des lots 3.D et 3.E réalisée le 29/09/2026 : résultats et limitations dans [database/candidate-profile.md](database/candidate-profile.md), section 6.

- Les fichiers ne sont jamais servis par une adresse publique : l'application les lit par l'API, avec la session (`/v1/candidate/profile/{photo,cv}/content`). Le port S3 reste limité à `127.0.0.1`.
- Modèle, limites, stratégie de remplacement et de suppression : [database/candidate-profile.md](database/candidate-profile.md), section 3.
- Stockage de production : **D-009, à valider** (aucun fournisseur retenu).

### 14.8 Offres, favoris et candidatures (Lot 3.F)

Migration 3.F appliquée (section 14.6), API redémarrée. Aucune route de création d'offre n'existe (lot recruteur) : sans données, **le fil est vide**. Données de recette synthétiques (autorisées par écrit le 29/09/2026, `choofcv_dev` uniquement) : [database/recette-3f.md](database/recette-3f.md), script `apps/api/db/recette/lot3f.ts` (création, état, suppression).

Recette sur appareil (Expo Go), compte candidat avec profil de base, CV vidéo **publié** et, pour tester le CV PDF, un CV PDF :

| Écran | Étapes | Attendu |
|---|---|---|
| Offres | Ouvrir l'onglet ; tirer vers le bas ; faire défiler | Offres les plus récentes ; actualisation ; page suivante en fin de liste, sans doublon |
| Offres | Rechercher un mot-clé ; ouvrir « Filtres » (métier, ville, contrat, expérience, télétravail) puis « Appliquer » ; « Réinitialiser » | Liste filtrée ; état vide « Aucune offre ne correspond… » et « Effacer la recherche » |
| Offres | Couper le réseau puis « Réessayer » | Message « Serveur injoignable… », puis liste après retour du réseau |
| Détail | Ouvrir une offre ; « Ajouter aux favoris » puis « Retirer des favoris » | Informations complètes ; message de confirmation ; marque « ★ Favori » dans le fil au retour |
| Postuler | « Postuler » : profil, CV vidéo, CV PDF (joindre / ne pas joindre), résumé, « Confirmer et envoyer » | Confirmation « Candidature envoyée », statut « Envoyée » |
| Postuler | Postuler de nouveau à la même offre | Bouton « Postuler » remplacé par « Voir ma candidature » |
| Candidatures | Ouvrir l'onglet, puis une candidature | Offre, entreprise, date, statut, historique, CV vidéo et CV PDF envoyés |
| Candidatures | « Retirer ma candidature » (confirmation) | Statut « Retirée » ; plus de retrait possible |
| Mes favoris | Depuis le fil, « Mes favoris » ; ouvrir, retirer | Liste, détail, retrait |
| Session | Session expirée (déconnexion depuis un autre appareil) puis action | Retour à la connexion |
| Arabe | Paramètres → العربية, redémarrer | Mise en page de droite à gauche ; textes en français (O-015) |

Contrôles côté serveur : une ligne par candidature (`applications`), historique dans `application_status_history`, fichiers figés présents dans le stockage même après remplacement ou suppression du CV vidéo ou du CV PDF. Règles et décisions ouvertes : [database/jobs-applications.md](database/jobs-applications.md).

### 14.9 Espace recruteur (Lot 4)

Migration du Lot 4 appliquée (section 14.6), API redémarrée. Référentiels nécessaires : secteurs, villes, métiers, types de contrat (en développement : données de recette, [database/recette-3f.md](database/recette-3f.md)).

Recette sur appareil (Expo Go), compte recruteur (par exemple le recruteur de recette 3F, déjà rattaché à l'entreprise fictive de recette) :

| Écran | Étapes | Attendu |
|---|---|---|
| Profil | Nouveau compte recruteur : remplir la fiche (raison sociale, secteur, ville, présentation, représentant), « Créer l'entreprise » | « Vérification en attente » ; offres ouvertes : 0 |
| Profil | « Choisir un logo » puis « Supprimer le logo » | Logo affiché puis retiré |
| Offres | « Nouvelle offre » : intitulé, description, métier, ville, contrat, compétence obligatoire, langue souhaitée, date limite ; « Enregistrer » | Détail de l'offre en « Brouillon » |
| Détail d'une offre | « Publier » (confirmation) | « Publiée » ; l'offre apparaît dans le fil d'un compte candidat |
| Détail d'une offre | « Mettre en pause », « Reprendre », « Modifier », « Dupliquer », « Clôturer », « Archiver » | Statuts et fil candidat cohérents ; copie en brouillon |
| Candidatures | Après la candidature d'un compte candidat : choisir l'offre, ouvrir la candidature | Profil, CV vidéo lisible, CV PDF ouvrable, statut « Consultée » (visible aussi du candidat) |
| Détail d'une candidature | « Présélectionner », « Passer en entretien », « Retenir » ; ajouter une note | Historique mis à jour ; plus d'action après « Retenue » ; note visible seulement ici |
| Détail d'une offre | « Exporter (CSV) » | Fichier CSV ouvert ou partagé |
| Accès | Compte candidat : aucun écran recruteur ; compte recruteur : aucun écran candidat | Espaces séparés |

Règles, statuts et décisions ouvertes : [database/recruiter-company.md](database/recruiter-company.md).

### 14.10 Fil recruteur de découverte des candidats (Lot 3.H)

Migration du Lot 3.H appliquée (section 14.6), API redémarrée. Au moins un compte candidat avec un profil **visible** et un CV vidéo **publié** (par exemple le candidat de recette 3F, profil rendu « visible » dans l'application), et un compte recruteur avec entreprise.

| Écran | Étapes | Attendu |
|---|---|---|
| Talents | Ouvrir l'onglet | CV vidéo vertical plein écran, lecture automatique ; nom, métier, ville, expérience, disponibilité, compétences |
| Talents | Faire défiler | Vidéo suivante, lecture ; la précédente s'arrête |
| Talents | Rechercher un mot-clé ; « Filtres » (métier, compétences, ville, région, expérience, disponibilité, type de poste, langue, formation) puis « Appliquer » | Fil filtré ; état vide si aucun profil |
| Talents | « Enregistrer le profil », puis « Profils enregistrés » | Profil listé ; retrait possible |
| Profil candidat | « Voir le profil » | Vidéo, informations, expériences, formations ; aucune coordonnée |
| Visibilité | Côté candidat : profil « masqué » ; côté recruteur : actualiser | Le profil disparaît du fil et des profils enregistrés |
| Réseau | Couper le réseau puis « Réessayer » | Message d'erreur, puis fil |

Règles, visibilité et décisions ouvertes : [database/recruiter-discovery.md](database/recruiter-discovery.md).

### 14.11 Invitations du recruteur vers le candidat (Lot 3.I)

Migration du Lot 3.I appliquée (section 14.6), API redémarrée. Un compte recruteur avec entreprise et au moins une offre **publiée** ; un compte candidat avec un profil **visible** et un CV vidéo **publié** (par exemple le candidat de recette 3F, profil rendu « visible »). Limite quotidienne : 20 invitations par recruteur sur 24 heures (valeur provisoire, O-046).

| Écran | Étapes | Attendu |
|---|---|---|
| Recruteur — Talents → profil | « Inviter à postuler », choisir une offre, message facultatif, « Envoyer l'invitation » | « Invitation envoyée » ; seules les offres ouvertes sont proposées |
| Recruteur — même profil | Inviter de nouveau pour la même offre | Message « Une invitation est déjà en cours » |
| Candidat — Candidatures → « Mes invitations » | Ouvrir l'invitation | Type, entreprise, offre, statut « En attente », message ; aucune coordonnée |
| Candidat — détail | « Accepter » puis confirmer | Statut « Acceptée » ; bouton « Postuler » |
| Candidat — détail | « Postuler » : parcours de candidature habituel jusqu'à l'envoi ; revenir à l'invitation | Candidature envoyée ; « Voir la candidature » ; plus de bouton « Postuler » |
| Recruteur — candidature reçue | « Inviter à un entretien » : présentiel, date et heure futures, lieu ; « Envoyer » | « Invitation à un entretien envoyée » ; présentiel sans lieu ou date passée : message d'erreur |
| Candidat — Mes invitations | Ouvrir l'invitation à un entretien, « Accepter » | Modalité, date et heure, lieu ; statut « Acceptée » ; le statut de la candidature ne change pas |
| Recruteur — candidature reçue | « Demander une information », saisir une question, « Envoyer » | « Demande d'information envoyée » |
| Candidat — Mes invitations | Ouvrir la demande, saisir une réponse, « Envoyer la réponse » | Statut « Répondue » ; pas de seconde réponse possible |
| Recruteur — Talents → « Invitations envoyées » | Consulter la liste | Les trois invitations, statuts à jour, réponse du candidat visible |
| Recruteur — Invitations envoyées | Envoyer une nouvelle invitation à postuler, puis « Annuler l'invitation » et confirmer | Statut « Annulée » ; côté candidat : plus d'acceptation possible |
| Expiration | Inviter à postuler sur une offre, puis clôturer l'offre ; côté candidat : actualiser | Statut « Expirée » |
| Réseau | Couper le réseau sur une liste, puis « Réessayer » | Message d'erreur, puis liste |

Règles, routes et décisions ouvertes : [database/invitations.md](database/invitations.md).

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


## Continuation de durcissement — 05/10/2026

Procédures locales et de test, Lots 3.J à 10.B : [HARDENING-OPERATIONS.md](HARDENING-OPERATIONS.md). Ce complément couvre les variables, migrations, sauvegarde/restauration jetables, mesures API, incidents et reprise par un tiers. Le worker autonome reste un squelette ; les traitements périodiques métier tournent actuellement dans le processus API. Il ne constitue ni déploiement ni validation sur appareils réels.
