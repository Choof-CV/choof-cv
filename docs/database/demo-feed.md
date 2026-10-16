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

## Fil public sans compte (`--public`)

Ajouter `--public` à `seed` partage aussi chaque vidéo dans le fil public visible sans compte (D-067), avec
l'accord daté et la version du texte en vigueur. **Uniquement** si les personnes filmées ont accepté que leur
vidéo de démonstration soit montrée publiquement.

## Speed Meetings en direct (`demo-live.ts`)

Pour montrer le bouton « ● 3 en direct » du fil : une entreprise de démonstration vérifiée
(`demo-live-recruteur@choofcv.test`) ouvre un Speed Meeting **en direct** par famille de métiers (les premières
actives), à distance, accès public, pendant deux heures. Un candidat ne compte que ceux de son domaine (métier de
son CV vidéo publié) ; les directs se clôturent seuls à l'heure de fin.

```bash
node --env-file=<.env> db/recette/demo-live.ts seed [--count 5] [--api http://127.0.0.1:3000]
node --env-file=<.env> db/recette/demo-live.ts status
node --env-file=<.env> db/recette/demo-live.ts close
node --env-file=<.env> db/recette/demo-live.ts account
```

Base de développement `choofcv_dev` uniquement (refus sinon) ; mot de passe du compte renouvelé à chaque commande,
jamais affiché : écrit dans `~/.choofcv/recette/demo-live-recruteur.txt` (mode 600).

## Démonstration sans vidéo filmée (`demo-referentials.ts`, `demo-videos.ts`)

Sans vidéo réelle : `demo-referentials.ts` ajoute des référentiels réalistes (codes `DEMO_*` : 7 familles, 8 métiers,
villes, compétences, en français et en arabe), puis `demo-videos.ts <dossier>` génère 8 CV vidéo **fictifs** (aucune
personne réelle, marqués « Profil de démonstration », 32 s, 9:16) et leur `demo.json`, à publier avec
`demo-feed.ts seed --videos <dossier> --public`.
