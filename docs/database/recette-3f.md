# Données de recette du Lot 3.F (`choofcv_dev` uniquement)

Autorisation écrite de l'utilisateur du 29/09/2026 : données de **recette** dans la base de développement `choofcv_dev`, pour la recette iPhone du Lot 3.F. **Toutes les données sont synthétiques** : aucune donnée réelle, personnelle ou de production ; aucun référentiel présenté comme officiel.

| Élément | Valeur |
|---|---|
| Script | [`apps/api/db/recette/lot3f.ts`](../../apps/api/db/recette/lot3f.ts) (`seed`, `status`, `cleanup`) |
| Base autorisée | `choofcv_dev` uniquement (le script refuse toute autre base et l'environnement `production`) |
| Identification | codes de référentiel `RECETTE_3F_*` ; libellés « Recette 3F — … (fictif) » ; entreprise « Entreprise fictive de recette 3F » ; comptes `@choofcv.test` (domaine réservé, RFC 2606) ; langue `qaa` (plage ISO 639-2 réservée à l'usage local) |
| Identifiants des comptes | fichier **hors dépôt** `~/.choofcv/recette/lot3f-comptes.txt` dans Ubuntu (mode 600), réécrit à chaque `seed`, supprimé par `cleanup` ; mots de passe aléatoires, jamais dans le dépôt ni dans les journaux |

Le préfixe `TEST_` n'est pas utilisé : il est réservé aux bases jetables des tests automatisés et aux contrôles d'absence dans `choofcv_dev`.

## 1. Données créées

| Catégorie | Contenu | Moyen |
|---|---|---|
| Régions | 2 : `RECETTE_3F_REGION_NORD`, `RECETTE_3F_REGION_SUD` | SQL |
| Villes | 3 : `RECETTE_3F_VILLE_A`, `_B` (Nord), `_C` (Sud) ; coordonnées fictives (0, 0) | SQL |
| Types de contrat | 3 : `RECETTE_3F_CONTRAT_CDI`, `_CDD`, `_STAGE` | SQL |
| Secteur | 1 : `RECETTE_3F_SECTEUR` | SQL |
| Métiers | 2 familles (`RECETTE_3F_FAMILLE_INFO`, `_COMMERCE`), 4 métiers (`RECETTE_3F_METIER_DEV`, `_SUPPORT`, `_VENTE`, `_COMPTA`) | SQL |
| Compétences | 3, validées (APPROVED) : `RECETTE_3F_COMPETENCE_JS`, `_VENTE`, `_TABLEUR` | SQL |
| Langue | 1 : `qaa` « Recette 3F — Langue fictive » | SQL |
| Entreprise | « Entreprise fictive de recette 3F », rattachée au compte recruteur de recette | SQL (aucune route avant le lot recruteur) |
| Offres | **29** : **24 disponibles** (8 intitulés × 3 villes ; CDI, CDD, stage ; expérience 0, 1, 2, 3, 5 ans ou non précisée ; 6 en télétravail ; une avec date limite dans 30 jours ; compétences et langue sur certaines) et **5 non disponibles** : brouillon, en pause, clôturée, archivée, date limite passée (intitulés « … invisible (recette 3F) ») | SQL |
| Compte candidat | `candidat.recette3f@choofcv.test` : profil « Candidat Recette 3F » (Ville A), CV PDF fictif d'une page, CV vidéo **publié** | API (inscription, code du pilote journal, profil, CV PDF, CV vidéo : validations réelles) |
| Compte recruteur | `recruteur.recette3f@choofcv.test` (membre de l'entreprise de recette) | API (inscription, vérification) |

Le CV vidéo de recette est un conteneur MP4 **synthétique** (structure valide, durée 45 s, format vertical, sans images) : il passe toutes les validations et se publie, mais **ne se lit pas** sur l'iPhone ; sa miniature est également synthétique. Pour une vidéo lisible, l'enregistrer sur l'iPhone (« Recommencer » dans l'onglet Profil) : c'est aussi un contrôle réel des médias figés (une candidature envoyée avant garde la vidéo d'origine).

## 2. Commandes (Ubuntu, depuis `apps/api` du dépôt)

API démarrée au préalable (LOCAL-RUNBOOK section 14.8), journal écrit dans un fichier (codes de vérification du pilote journal) :

```bash
node --env-file=<chemin du .env> db/recette/lot3f.ts seed --log <journal de l'API>
node --env-file=<chemin du .env> db/recette/lot3f.ts status
node --env-file=<chemin du .env> db/recette/lot3f.ts cleanup
```

- `seed` : refuse si des données de recette existent déjà ; affiche un contrôle par l'API (page 1 : 20 offres, page 2 : 4 offres).
- `cleanup` : supprime tout, en une transaction (tout ou rien) : candidatures et favoris posés sur les offres de recette (par n'importe quel compte), comptes de recette et leurs profils, entreprise, offres, référentiels `RECETTE_3F_*`, langue `qaa` de recette, fichier d'identifiants. Si un compte hors recette utilise encore un référentiel de recette (ex. ville de son profil), la base refuse et **rien** n'est supprimé : retirer ce choix dans l'application, puis relancer. Les fichiers de stockage libérés passent dans la file `media_storage_deletions` et sont supprimés par la purge de l'API (à la prochaine opération sur un fichier).
- Recréer : `cleanup` puis `seed` (nouveaux mots de passe).

Cycle vérifié le 29/09/2026 : `seed`, `cleanup` (3 fichiers mis en file), `seed` (file purgée), contrôle en lecture seule par l'API.

## 3. État après préparation (29/09/2026)

| Contrôle | Résultat |
|---|---|
| Migration 3.F appliquée à `choofcv_dev` | Oui |
| Offres visibles par le candidat | 24 (aucune offre non disponible listée) |
| Recherche « developpeur » | 6 ; « brouillon » : 0 |
| Filtres | Ville A : 8 ; CDD : 10 ; débutant (0 an) : 8 ; télétravail : 6 |
| Détail | compétence, langue, date limite affichées |
| Candidat de recette | profil, CV vidéo publié, CV PDF |
| Accès | recruteur : 403 ; sans session : 401 |
| Favoris, candidatures | 0 (réservés à la recette iPhone) |
