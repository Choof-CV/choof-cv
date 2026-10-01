# Référentiels — schéma et état des données (LOT 08)

| Élément | Valeur |
|---|---|
| Migration | [`apps/api/db/migrations/20260927120000000_lot08_referentials.sql`](../../apps/api/db/migrations/20260927120000000_lot08_referentials.sql) |
| Décisions | D-007, O-002, O-021 — [TECHNICAL-DECISIONS.md, section 4 nonies](../TECHNICAL-DECISIONS.md) |
| Cadrage | [PROJECT-TECHNICAL-FRAMING.md](../PROJECT-TECHNICAL-FRAMING.md), F.0 (conventions) et F.3 (référentiels) |
| Commandes | [LOCAL-RUNBOOK.md, section 14.6](../LOCAL-RUNBOOK.md) |
| État au 27/09/2026 | **Structure créée et testée ; aucune donnée importée** (aucune source validée) |

## 1. Règles communes

Toutes les tables de référentiels partagent les colonnes suivantes :

| Colonne | Type | Règle |
|---|---|---|
| `id` | `uuid` | Clé primaire, `gen_random_uuid()` (UUID v4 natif, sans extension) |
| `code` | `text` | Obligatoire, **unique**, stable (identifiant fonctionnel pour les clients et les imports). Format : majuscules, chiffres, séparateurs `_` ou `-` isolés, 64 caractères au plus (`^[A-Z0-9]+([_-][A-Z0-9]+)*$`) ; `languages` : code ISO 639 en minuscules |
| `label_fr` | `text` | Obligatoire, au moins un caractère non blanc, 200 caractères au plus (O-021) |
| `label_ar` | `text` | Mêmes règles que `label_fr` (O-021) |
| `is_active` | `boolean` | Obligatoire, `true` par défaut ; `false` = suppression logique |
| `sort_order` | `integer` | Obligatoire, `0` par défaut, positif ou nul |
| `created_at` | `timestamptz` | Obligatoire, `now()` par défaut ; jamais modifié (déclencheur) |
| `updated_at` | `timestamptz` | Obligatoire ; mis à l'heure de la transaction par déclencheur **uniquement si la ligne change** ; toujours `>= created_at` |

- **Suppression** : logique (`is_active = false`). Une ligne référencée ne peut pas être supprimée physiquement (`ON DELETE RESTRICT`, SQLSTATE `23001`) ; une ligne non référencée peut l'être (F.3).
- **Contraintes nommées** `<table>_<colonne>_check`, `<table>_code_key`, `<table>_pkey`, `<table>_<colonne>_fkey` : les erreurs PostgreSQL sont identifiables sans analyser de texte.
- **Horodatages** : `timestamptz` stocke un instant UTC ; le fuseau par défaut de l'image PostgreSQL est `Etc/UTC`.
- **Hors périmètre** (validation du 27/09/2026) : provinces/préfectures, pays, endpoints API, `pg_trgm`, `unaccent`, recherche avancée.

## 2. Tables

| Table | Colonnes spécifiques | Contraintes spécifiques | Index | Exigence CDC |
|---|---|---|---|---|
| `regions` | — | — | — | §7.3 (filtre région), §8 (localisation) |
| `cities` | `region_id uuid`, `latitude double precision`, `longitude double precision` (WGS 84, degrés décimaux) | `region_id` obligatoire → `regions(id)` `ON DELETE RESTRICT` ; latitude ∈ [-90 ; 90], longitude ∈ [-180 ; 180], coordonnées obligatoires (NaN et infinis refusés) | `cities_region_id_idx` | §6.2, §7.1, §7.3, §8 (distance, mobilité) |
| `languages` | — | `code` ISO 639 : `^[a-z]{2,3}$` (639-1, sinon 639-2/3) | — | §6.2, §7.3, §8 |
| `contract_types` | — | — | — | §6.4, §7.3 |
| `education_levels` | — | L'ordre de l'échelle est porté par `sort_order` | — | §6.2, §7.3, §8 |
| `sectors` | — | — | — | §7.1, §7.3, §8 |
| `occupations` | `kind text`, `parent_id uuid`, `parent_kind text`, `synonyms_fr text[]`, `synonyms_ar text[]` | `kind` ∈ {`FAMILY`, `OCCUPATION`} ; famille : sans parent ; métier : parent obligatoire, de type famille (clé étrangère composite `(parent_id, parent_kind)` → `(id, kind)`, `MATCH FULL`, `ON DELETE RESTRICT`) : deux niveaux au plus ; une famille ayant des métiers ne peut être ni supprimée ni transformée en métier | `occupations_parent_id_idx` | §6.2, §6.3, §7.3, §8 |
| `skills` | `status text`, `synonyms_fr text[]`, `synonyms_ar text[]` | `status` obligatoire ∈ {`APPROVED`, `PENDING`, `REJECTED`}, sans valeur par défaut | — | §6.2, §6.3, §7.3, §8 (30 % du score) |

**Synonymes** (`occupations`, `skills`) : tableau à une dimension, vide par défaut ; chaque élément non NULL, non blanc, 200 caractères au plus, sans doublon (fonction `referential_synonyms_are_valid`).

## 3. Règles d'import des données

Aucune donnée n'est insérée par les migrations. Un import de référentiel n'est réalisé que si **toutes** les conditions suivantes sont remplies :

1. source réelle identifiée et **validée par écrit par Choof CV** ;
2. licence vérifiée et compatible (réutilisation, stockage dans le dépôt, redistribution éventuelle par l'API) ;
3. fichier de données versionné accompagné de sa provenance : URL, date d'extraction, **SHA-256**, licence, mention d'attribution exigée ;
4. aucune valeur inventée : pas de traduction arabe ni de libellé rédigé sans source ou sans validation de Choof CV (O-015) ;
5. import idempotent (réexécution sans effet), testé sur base jetable.

## 4. État des sources au 27/09/2026 : aucun référentiel importable

Constats faits en lecture seule le 27/09/2026. « À VÉRIFIER » : information non établie ; « À VALIDER » : décision de Choof CV attendue.

| Référentiel | Source candidate | Licence (constat) | Blocage |
|---|---|---|---|
| `regions` | Wikidata (requête SPARQL du cadrage LOT 08 : 12 entités `MA-01` à `MA-12`, libellés FR et AR présents) ; ou texte officiel du découpage régional de 2015 | Wikidata : données structurées sous **CC0** (page *Wikidata:Licensing*, consultée le 27/09/2026) ; texte officiel : **À VÉRIFIER** ; utilisation des codes ISO 3166-2 comme `code` : **À VÉRIFIER** | Choix de la source **À VALIDER** ; libellés AR de style hétérogène (préfixe « جهة » présent sur certains seulement) : règle de normalisation **À VALIDER** (O-015) ; régions du Sud (`MA-10` à `MA-12`) : découpage officiel marocain, décision produit **À VALIDER** |
| `cities` | Aucune retenue ; pistes : liste officielle (HCP / découpage communal), Wikidata (coordonnées), GeoNames | Liste officielle : **À VÉRIFIER** ; Wikidata : CC0 ; GeoNames : CC BY 4.0 (attribution) **À VÉRIFIER** | Ensemble de villes à retenir (communes, municipalités ou liste curée) **À VALIDER** ; coordonnées obligatoires dans le schéma : la source doit les fournir |
| `languages` | Codes ISO 639-3 (SIL, autorité d'enregistrement) ; noms FR/AR : Unicode CLDR | ISO 639-3 : conditions d'utilisation SIL (consultées le 27/09/2026) — attribution à iso639-3.sil.org, identifiants non modifiés, **le produit ne doit pas fournir de moyen de redistribuer le jeu de codes** ; CLDR : **Unicode License V3** (licence permissive, avis de copyright à reproduire), consultée le 27/09/2026 | Liste des langues retenues **À VALIDER** ; compatibilité d'un sous-ensemble versionné (et d'une future API) avec la clause de non-redistribution **À VALIDER** ; Unicode License V3 absente de `license-policy.json` (politique limitée aux paquets npm) : politique de licences des **données** **À VALIDER** ; nommage de l'arabe et de la darija (O-015) |
| `contract_types` | Liste du cadrage F.3 : CDI, CDD, stage, alternance, mission, temps partiel (document de cadrage, pas de source externe) | Sans objet (liste interne) | Liste définitive **À VALIDER** (ex. « temps partiel » relève du temps de travail plutôt que du contrat ; sens de « mission ») ; libellés AR à fournir ou valider par Choof CV (O-015) |
| `education_levels` | Aucune ; F.3 : « échelle marocaine à définir avec Choof CV » | Sans objet | Échelle et ordre **À VALIDER** par Choof CV ; libellés AR |
| `sectors` | Aucune ; piste : nomenclature marocaine des activités (HCP) | **À VÉRIFIER** (licence de réutilisation, disponibilité en arabe) | Source **À VALIDER** |
| `occupations` | Aucune ; pistes : REM de l'ANAPEC, ROME (France Travail), ESCO (Union européenne) | **À VÉRIFIER** pour chacune (licence, disponibilité en arabe) | Source **À VALIDER** ; correspondance avec la hiérarchie famille → métier |
| `skills` | Aucune ; pistes : ESCO, ROME | **À VÉRIFIER** | Source **À VALIDER** ; propositions d'utilisateurs (`PENDING`) : lot ultérieur |
