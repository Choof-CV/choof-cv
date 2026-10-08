# Démonstration du fil des talents

Script `apps/api/db/recette/demo-feed.ts` : remplit le fil vidéo des recruteurs (onglet **Talents**, CDC §7.2) avec
des candidats de démonstration, pour montrer le défilement vertical vidéo après vidéo. **Base de développement
`choofcv_dev` uniquement** (refus sinon). Test : `apps/api/test/integration/demo-feed.int.test.ts`.

## Vidéos à fournir

- De **vraies personnes, filmées avec leur accord** pour cette démonstration. Aucune vidéo de tiers.
- Format vertical **9:16** (téléphone tenu debout), **30 à 90 secondes**, MP4 ou MOV, 100 Mo au plus.
- Les vidéos passent par les contrôles réels de l'API : une vidéo refusée (orientation, durée, format) est
  signalée avec son motif, et les autres sont quand même publiées.

## Fichier facultatif `demo.json`

Placé dans le même dossier que les vidéos. Sans lui, chaque vidéo devient « Candidat N Démo », avec le premier
métier, la première ville et les premières compétences actifs. Métier, ville et compétences : code ou libellé
français d'un référentiel existant.

```json
[
  {
    "file": "sara.mp4",
    "firstName": "Sara",
    "lastName": "B.",
    "headline": "Développeuse web",
    "title": "Sara, développeuse web",
    "occupation": "Développeur",
    "city": "Casablanca",
    "skills": ["JavaScript"]
  }
]
```

## Commandes

Depuis `apps/api`, avec l'API démarrée (stockage S3 et FFmpeg configurés, pour l'encodage et la miniature) :

```bash
node --env-file=<.env> db/recette/demo-feed.ts seed --videos <dossier des vidéos> [--api http://127.0.0.1:3000]
node --env-file=<.env> db/recette/demo-feed.ts status
node --env-file=<.env> db/recette/demo-feed.ts cleanup
```

- Comptes : `demo-feed-<n>@choofcv.test` (domaine réservé), vérifiés, profil visible, marqués « Profil de
  démonstration » ; consentements fictifs `DEMO_LOCALE`. Mot de passe : `~/.choofcv/recette/demo-feed-comptes.txt`
  (mode 600, hors dépôt).
- `seed` peut être relancé pour ajouter des vidéos : la numérotation continue.
- `cleanup` supprime tous les candidats de démonstration ; leurs fichiers sont mis en file de suppression et
  purgés par l'API.
- Pour voir le résultat : se connecter avec un compte **recruteur**, onglet **Talents**.
