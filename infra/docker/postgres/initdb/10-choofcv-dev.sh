#!/usr/bin/env bash
# Création du rôle applicatif et de la base de développement CHOOF CV (LOT 02, D-006).
# Exécuté par l'image officielle PostgreSQL uniquement lors de l'initialisation d'un volume vide.
# Aucun secret ici : le mot de passe est lu dans /run/secrets/choofcv_dev_password (secret Compose).
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<'EOSQL'
\set devpw `cat /run/secrets/choofcv_dev_password`
CREATE ROLE choofcv_dev LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'devpw';
\unset devpw
CREATE DATABASE choofcv_dev OWNER choofcv_dev;
REVOKE ALL ON DATABASE choofcv_dev FROM PUBLIC;
EOSQL
