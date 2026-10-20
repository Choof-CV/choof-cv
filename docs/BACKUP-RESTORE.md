# Sauvegarde et restauration — base de données et fichiers

CDC §11 « sauvegardes automatiques testées », §12.1 « sauvegarde et restauration », §12.3 « procédure de
sauvegarde et de reprise par un tiers », §15 « Sauvegarde : une restauration de test est démontrée avant mise en
production ». Outil : `apps/api/src/backup.ts` (compilé en `dist/backup.js`), décision D-061.

## Ce qui est sauvegardé

Une sauvegarde est un dossier `choofcv-<date UTC>` (ex. `choofcv-20261010T142614Z`) qui contient :

| Élément             | Contenu                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------- |
| `database.dump`     | `pg_dump` au format personnalisé de la base de l'API (schéma, données, historique des migrations) |
| `media/<uuid>`      | chaque fichier privé **référencé par la base** (photos, CV PDF, vidéos, miniatures, logos, pièces jointes, médias des annonces) |
| `manifest.json`     | date, version du serveur, migrations, **nombre de lignes de chaque table**, taille et SHA-256 de chaque fichier |

**Cohérence.** La liste des fichiers, le comptage des lignes et le `pg_dump` utilisent le **même instantané
PostgreSQL** (`pg_export_snapshot`) : les fichiers sauvegardés sont exactement ceux de la base sauvegardée, même si
l'application tourne pendant la sauvegarde.

**Sauvegarde incomplète.** Un fichier référencé par la base mais absent du stockage est listé dans
`media.missing`, la sauvegarde est marquée `"complete": false` et la commande se termine avec le code 1 (alerte).
Une sauvegarde incomplète n'est jamais supprimée automatiquement ni comptée dans la conservation.

**Secrets.** Le mot de passe de la base est transmis aux outils PostgreSQL par la variable `PGPASSWORD`, jamais
dans les arguments ni dans la sortie ; le manifeste ne contient aucun secret. Dossiers et fichiers créés en
lecture/écriture pour le seul propriétaire (`0700` / `0600`).

## Prérequis

- API compilée : `pnpm --filter @choofcv/api build`.
- Même configuration que l'API : `DATABASE_*` et, si des fichiers existent, `MEDIA_S3_*` (voir `.env.example`).
- Outils clients PostgreSQL **18** :
  - soit `pg_dump` et `pg_restore` installés sur la machine (paquet `postgresql-client-18`) ;
  - soit Docker et `BACKUP_PG_WRAPPER=apps/api/scripts/pg-client-docker.sh`, qui lance les outils depuis l'image
    PostgreSQL 18.6 épinglée de `compose.yaml` (empreinte vérifiée par `test/postgres-image.test.ts`).

## Créer une sauvegarde

Depuis `apps/api` :

```sh
node --env-file=/chemin/.env dist/backup.js create --dir /chemin/sauvegardes --keep 14
```

`--keep <n>` conserve les `n` sauvegardes complètes les plus récentes et supprime les plus anciennes ; sans
`--keep`, rien n'est supprimé. **La valeur de conservation est à décider par Choof CV (O-013)** : 14 n'est qu'un
exemple.

## Sauvegarde automatique

Planifier la commande sur la machine qui héberge l'API. Exemple Linux (`crontab -e`), tous les jours à 3 h :

```cron
0 3 * * * cd /srv/choofcv/apps/api && node --env-file=/srv/choofcv/.env dist/backup.js create --dir /var/backups/choofcv --keep 14 >> /var/log/choofcv-backup.log 2>&1
```

Un code de sortie différent de 0 (échec ou sauvegarde incomplète) doit déclencher une alerte : à brancher sur la
supervision de l'hébergeur (O-001).

### Sur le serveur (préproduction, production)

Image `choofcv-backup` (outils PostgreSQL 18.6 compris) et service `backup` de `infra/preproduction/compose.yaml`
(D-073), planifié par la crontab du serveur ; exercice de restauration sans Docker supplémentaire
(`scripts/restore-drill-local.sh`, serveur PostgreSQL jetable dans le conteneur). Commandes :
[PREPRODUCTION-SCALEWAY.md](PREPRODUCTION-SCALEWAY.md), étape 8. Validé en CI par `infra/preproduction/validate.sh`.

## Vérifier une sauvegarde

```sh
node dist/backup.js verify /chemin/sauvegardes/choofcv-20261010T142614Z
```

Recalcule le SHA-256 du dump et de chaque fichier ; code 1 et liste des écarts si un élément manque ou a changé.

## Restaurer

```sh
node --env-file=/chemin/.env dist/backup.js restore /chemin/sauvegardes/choofcv-20261010T142614Z --database choofcv_restauree
```

1. La sauvegarde est **vérifiée** (empreintes) : refus si elle n'est pas intègre.
2. Une **nouvelle base** est créée sur le serveur configuré : refus si elle existe déjà (la base de production n'est
   donc jamais écrasée). Le compte doit avoir le droit `CREATEDB`.
3. `pg_restore --exit-on-error --single-transaction` : tout ou rien.
4. Contrôle : même historique de migrations et **même nombre de lignes dans chaque table** que dans le manifeste.
5. Fichiers : ceux qui manquent dans le stockage configuré sont réécrits ; ceux qui existent sont conservés.
   `--skip-media` restaure la base seule.

Pour remettre le service en route sur la base restaurée : arrêter l'API et le worker, pointer `DATABASE_NAME` vers
la base restaurée, redémarrer, contrôler `/health` et quelques lectures représentatives.

## Exercice de restauration (preuve §15)

```sh
cd apps/api
ENV_FILE=/chemin/.env scripts/restore-drill.sh /chemin/sauvegardes/choofcv-20261010T142614Z
```

Restaure la sauvegarde sur un **serveur PostgreSQL 18.6 neuf et jetable** (conteneur supprimé à la fin) avec tous
les contrôles ci-dessus ; les fichiers sont seulement vérifiés dans le stockage, aucun n'est remplacé. Aucune base
existante n'est modifiée.

### Exercice réalisé le 10/10/2026 (environnement de développement local)

Sauvegarde de `choofcv_dev` et du stockage local SeaweedFS, puis exercice :

```text
Sauvegarde complète : /home/omare/.choofcv/backups/choofcv-20261010T142614Z
  base choofcv_dev : 375850 octets, 27 migrations
  fichiers : 9 (70570352 octets), absents : 0
Sauvegarde intègre.
Restauration terminée dans la base choofcv_restore_drill : 71 tables vérifiées
  fichiers réécrits : 0, déjà présents : 9
Exercice réussi ; serveur jetable supprimé.
```

Une comparaison indépendante table par table (base source et base restaurée) a donné le même nombre de lignes
dans les 71 tables. Données de développement uniquement : **l'exercice devra être refait sur la préproduction puis
la production** (O-001, O-029).

## Tests automatisés

`test/integration/backup.int.test.ts` (PostgreSQL et S3 jetables, vrais `pg_dump`/`pg_restore` 18.6) : sauvegarde
complète, fichier altéré détecté et restauration refusée, perte de la base **et** d'un fichier puis restauration à
l'identique, base cible existante refusée (y compris la base source), nom de base invalide refusé, nombre de lignes
différent du manifeste détecté, fichier absent signalé (sauvegarde incomplète), conservation des N plus récentes.

## Ce qui reste à décider ou à brancher (hors code)

- **Copie hors site et chiffrement** des sauvegardes (autre région ou autre fournisseur) : dépend de l'hébergeur
  (O-001) ; les dossiers produits sont prêts à être copiés tels quels.
- **Fréquence, durée de conservation, objectifs de perte et d'indisponibilité (RPO/RTO)** : O-013.
- **Alerte** sur échec de la tâche planifiée : supervision de l'hébergeur.
- **Fréquence des exercices de restauration** après le lancement : O-013 (proposition : trimestrielle).
