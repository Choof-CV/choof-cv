# Fil recruteur de découverte des candidats (Lot 3.H)

| Élément | Valeur |
|---|---|
| Migration | [`20261003090000000_lot3h_recruiter_discovery.sql`](../../apps/api/db/migrations/20261003090000000_lot3h_recruiter_discovery.sql) |
| Source | CDC §7.2 (fil de découverte), §7.3 (recherche et filtres), §8 (principes, sans score), §13 (Favori), §15 « Fil recruteur » |
| Code API | `apps/api/src/recruiter/recruiter-discovery.*` |
| Code mobile | `apps/mobile/src/services/discovery/`, `apps/mobile/src/screens/recruiter/discovery/` |
| Réutilise | CV vidéo (Lot 3.E), profil et rubriques (3.B, 3.C), photo (3.D), candidatures (3.F), entreprise (3.G) : aucune table existante modifiée |
| Hors périmètre | Score de pertinence et recommandations (§8, lot matching) ; messagerie, invitation, notifications ; modération (A7) ; partage dans l'équipe (A4) ; signalement (lot signalement) |

## 1. Modèle

| Objet | Rôle |
|---|---|
| Index `video_cvs_feed_idx` | Fil : CV vidéo publiés, les plus récents d'abord |
| `recruiter_candidate_favorites` | Profils enregistrés par un recruteur (§7.2 « enregistrer ») : clé primaire (recruteur, candidat) — un seul favori ; le recruteur est rattaché à son entreprise (clé étrangère composite vers `company_members`) |

## 2. Visibilité (une seule définition : `VISIBLE_TO_COMPANY`)

Un candidat apparaît dans le fil, son profil, ses fichiers et les favoris d'une entreprise **seulement si** :

1. son CV vidéo est **PUBLIÉ** (jamais brouillon, en traitement, refusé ou archivé) ;
2. **et** son profil est « visible », **ou** « visible uniquement après candidature » avec une candidature **non retirée** à une offre de **cette** entreprise (interprétation du cadrage, décision ouverte O-042). Un profil **masqué** n'apparaît jamais.

Le changement de visibilité ou le retrait d'une candidature s'applique immédiatement (fil, profil, fichiers, favoris). Aucune coordonnée du candidat (A12) ni identifiant de compte n'est exposé : le candidat est désigné par l'identifiant de son CV vidéo publié.

## 3. Routes (`/v1/recruiter/*`, session RECRUTEUR avec entreprise)

| Méthode et chemin | Rôle |
|---|---|
| `GET /candidates` | Fil, recherche, filtres, pagination par curseur |
| `GET /candidates/{videoCvId}` | Profil complet (expériences, formations comprises) |
| `GET /candidates/{videoCvId}/video · thumbnail · photo` | Lecture privée (vidéo 200 ou 206 avec `Range`) |
| `POST · DELETE /candidates/{videoCvId}/favorite` | Enregistrer (201, puis 200 si déjà fait) · retirer (204) |
| `GET /candidate-favorites` | Profils enregistrés encore visibles, les plus récents d'abord |

Sans session : 401 ; compte candidat : 403 ; recruteur sans entreprise : 409 `company.required` ; candidat non visible, inconnu ou d'accès refusé : 404 (même réponse). Paramètres stricts : un identifiant de candidat, d'entreprise ou de recruteur forgé est refusé (400).

## 4. Recherche et filtres (§7.3)

| Critère CDC | Paramètre | Règle |
|---|---|---|
| Mot-clé | `q` | titre professionnel, titre du CV vidéo, métier, compétences (profil et vidéo) ; casse, accents, variantes arabes |
| Métier | `occupationId` | catégorie du CV vidéo ; une famille inclut ses métiers |
| Compétences | `skillIds` (5 au plus) | toutes exigées (profil ou CV vidéo) |
| Ville | `cityId` | ville du profil |
| Région, mobilité | `regionId` | région de la ville **ou** de la zone de mobilité |
| Expérience (débutant, nombre d'années) | `minExperienceYears`, `maxExperienceYears` | années déclarées : somme des expériences, arrondie à l'année inférieure (O-044) |
| Disponibilité | `immediateOnly`, `availableBy` | immédiate ; ou disponible au plus tard à une date |
| Contrat | `workType` | types de poste recherchés du profil (temps plein, temps partiel, stage, mission) |
| Langues | `languageId`, `languageMinLevel` | langue déclarée, niveau minimum (échelle provisoire 3.C) |
| Formation | `educationLevelId` | diplôme de niveau au moins égal (ordre du référentiel) |
| **Secteur, télétravail, niveau de responsabilité** | — | **Non disponibles** : absents du profil candidat (O-043, O-044) |

Tri : CV vidéo les plus récemment publiés d'abord (ordre total, pagination par curseur sans doublon). **Aucun score de pertinence** : le score explicable du §8 relève du lot matching ; aucun candidat n'est caché par un score.

## 5. Application mobile

- Onglet « Talents » (espace recruteur, en premier) : fil vertical plein écran, défilement page par page ; seule la vidéo à l'écran est lue, la suivante est préchargée (§12.2), les autres ne chargent rien.
- Sur la vidéo : nom, métier (ou titre), ville, expérience, disponibilité, 3 compétences principales ; « Enregistrer le profil », « Voir le profil ».
- Recherche, panneau de filtres, état vide, chargement, erreur avec « Réessayer », actualisation, page suivante, session expirée.
- Profil complet et liste des profils enregistrés (retrait, accès au profil).
- Textes français `discovery.*` ; arabe : repli sur le français (O-015).

## 6. Décisions ouvertes et limitations

| ID | Sujet | Mise en œuvre |
|---|---|---|
| O-042 | Visibilité « uniquement après candidature » dans le fil | Visible de l'entreprise ayant reçu une candidature non retirée |
| O-043 | Secteur et télétravail recherchés par le candidat : champs absents du profil (§7.3) | Filtres non proposés ; ajout au profil à décider |
| O-044 | Calcul de l'expérience ; niveau de responsabilité (§7.3) | Somme des expériences (des expériences simultanées s'additionnent) ; niveau de responsabilité non modélisé |
| O-045 | Favoris de profils : propres au recruteur ou partagés dans l'entreprise | Propres au recruteur (une entreprise = un membre au MVP ; partage : A4) |
| A7 | Modération avant publication | Non implémentée : un CV vidéo publié apparaît directement |
| O-051 | §7.2 « éviter de reproposer excessivement les mêmes profils » | **Lot 10** : vues par recruteur, profil vu 3 fois en 7 jours retiré du fil par défaut (valeurs provisoires) ; [lot10-mvp-gaps.md](lot10-mvp-gaps.md) |
| — | Actions « ignorer », « partager », « signaler », « message » (§7.2) | « Ignorer » : **Lot 10** (rétablissable) ; « signaler » : Lot 3.J ; « message » : Lot 3.J ; « partager dans l'équipe » : A4 (post-MVP) ; « inviter à postuler » : Lot 3.I ([invitations.md](invitations.md)) |

## 7. Recette sur appareil

Procédure : [LOCAL-RUNBOOK.md](../LOCAL-RUNBOOK.md) section 14.10.
