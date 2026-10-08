# CHOOF CV — Prototype UI-0

Maquettes interactives haute fidélité de la nouvelle direction UI/UX, **isolées de l'application** :
aucun lien avec `apps/mobile`, l'API ou la base de données.

> **Proposition de design.** La palette et la typographie ne sont pas validées officiellement par Choof CV.
> Le wordmark « CHOOF CV » est provisoire : aucun logo officiel n'est inventé.
> Toutes les données (candidats, entreprises, offres) sont **fictives**. Aucune API n'est appelée.

## Lancer le prototype

Ouvrir `index.html` dans un navigateur (double-clic) : tout est dans ce seul fichier (HTML, CSS, JavaScript),
sans dépendance ni connexion réseau.

Sur ordinateur, les écrans s'affichent dans un cadre d'iPhone 15 Pro (393 × 852). La barre de gauche donne
accès aux écrans, le panneau de droite décrit chaque écran (références CDC, éléments à tester, états de
démonstration). Les flèches ← et → du clavier passent d'un écran à l'autre.

Sur téléphone (largeur ≤ 760 px), le prototype occupe tout l'écran, sans cadre. Le petit bouton en bas à gauche
ramène à l'index.

## Écrans

| N°  | Écran                              | Espace               |
| --- | ---------------------------------- | -------------------- |
| 1   | Accueil                            | Commun               |
| 2   | Inscription (3 étapes)             | Commun               |
| 3   | Code de vérification               | Commun               |
| 4   | Offres                             | Candidat             |
| 5   | Détail d'une offre                 | Candidat             |
| 6   | Talents (fil vidéo vertical)       | Recruteur            |
| 7   | Profil candidat (et vue recruteur) | Candidat / Recruteur |
| 8   | Candidature reçue                  | Recruteur            |
| —   | Design system                      | Référence            |

## Limites connues

- Les vidéos sont des illustrations animées (« Aperçu vidéo simulé ») : aucune vraie vidéo n'est lue.
- Les textes arabes ne sont pas rédigés (décision O-015) : le mode « العربية » montre la mise en page de droite
  à gauche avec les textes français.
- Les écrans hors périmètre UI-0 (suivi des candidatures, paramètres, offres recruteur, entreprise…) affichent
  un message « hors du périmètre UI-0 ».
- L'onglet Messages est masqué jusqu'au lot 3.J.
