# Annonces entreprise avec image ou vidéo

Les annonces professionnelles existantes acceptent désormais un média facultatif. Les annonces texte restent disponibles, avec les mêmes critères de ciblage, liens d'action, règles de visibilité, dates de fin et statistiques.

## Parcours

1. Recruteur : ouvrir **Entreprise → Annonces professionnelles**, puis créer une annonce.
2. Saisir le texte, la date de fin, le ciblage et le bouton vers l'entreprise, une offre ou un Speed Meeting.
3. Choisir une image ou une vidéo depuis l'appareil, ou utiliser la caméra sur mobile. L'aperçu local précède l'envoi.
4. Consulter l'aperçu de l'annonce complète et enregistrer le brouillon. Si l'envoi du fichier échoue après sa création, la nouvelle tentative conserve l'identifiant du brouillon.
5. Attendre la fin du traitement vidéo, puis ouvrir **Prévisualiser et publier** et confirmer la publication.
6. Candidat : ouvrir **Offres → Annonces**. Le fil respecte le ciblage et les blocages ; le bouton mène au parcours existant de candidature ou d'inscription.
7. Personnel : inspecter l'image ou lire la vidéo dans le dossier de l'annonce avant un éventuel retrait motivé.

Le média peut être remplacé ou retiré en brouillon. Une annonce publiée, en pause, clôturée ou retirée ne permet pas de changer son fichier. Une annonce dont le média est en traitement ou en échec ne peut pas être publiée.

## Fichiers et lecture

| Média | Limites |
|---|---|
| Image | JPEG ou PNG, 5 Mio maximum ; contenu, dimensions, type déclaré et extension contrôlés. |
| Vidéo | MP4 ou MOV, 100 Mio maximum, durée cible de 1 à 90 secondes, tolérance technique d'une seconde, format vertical 9:16 avec tolérance de ratio de 0,02. La rotation du conteneur est prise en compte. |
| Miniature | JPEG/PNG. Générée par le client ; peut être produite par FFmpeg si celui-ci est configuré côté serveur. |

Le serveur inspecte le contenu réel et retire les métadonnées JPEG. Le traitement vidéo utilise le fournisseur existant : FFmpeg si `VIDEO_FFMPEG_PATH` est configuré, sinon vérification du conteneur et utilisation de la miniature fournie. Le mode de vérification n'effectue pas de compression serveur.

Les états sont `PROCESSING`, `READY` et `FAILED`. Les tâches sont conservées en base, protégées par un bail de traitement et reprises après interruption. Les échecs transitoires sont retentés jusqu'à trois tentatives. L'interface suit les changements d'état et permet le remplacement d'un fichier en échec.

Les fichiers restent dans le stockage privé existant ; aucune clé de stockage ni adresse publique n'est exposée par les réponses métier. Chaque lecture contrôle le rôle, l'entreprise et, pour le candidat, la visibilité actuelle : publication, expiration, ciblage, blocage et disponibilité de l'offre ou de l'événement lié. Les vidéos prennent en charge HTTP Range. Le retrait d'une annonce coupe son accès côté candidat ; le personnel conserve son accès de modération.

Dans le navigateur, les médias privés sont chargés avec Bearer puis exposés par une URL mémoire révocable. Les jetons ne passent pas dans les URL. Le lecteur vidéo s'arrête hors écran, quand une autre page est ouverte et lorsque l'application ou l'onglet passe en arrière-plan. La lecture reste déclenchée par l'utilisateur.

## Mesure

Les compteurs existants restent dédupliqués par candidat et par annonce : affichage, vue et clic. Une vue image demande un affichage chargé et visible pendant deux secondes. Une vue vidéo demande une progression réelle de lecture ; le chargement ou un déplacement dans la vidéo ne suffit pas. L'aperçu recruteur ne produit pas de vue candidat. Les candidatures et inscriptions utilisent l'attribution aux clics déjà présente ; aucune facturation n'est ajoutée.

## Migration et installation locale

Migration ajoutée : `apps/api/restored-migrations/20261025100000000_professional_campaign_media.sql`. Elle crée la table des médias, étend la vue des références et programme le nettoyage des anciens fichiers après remplacement ou suppression. Les campagnes existantes conservent un média nul. Les anciennes migrations ne sont pas réécrites.

Depuis la racine, avec les services locaux et les variables habituelles disponibles :

```powershell
pnpm.cmd --filter @choofcv/api build
pnpm.cmd --filter @choofcv/api db:migrate:business
```

Redémarrer ensuite l'API utilisée par l'application. Pour préparer l'espace recruteur et la console :

```powershell
pnpm.cmd build:recruiter-web
pnpm.cmd build:admin
```

La compilation seule ne remplace pas l'application de la migration sur la base cible. Les sauvegardes et la configuration des fournisseurs de production restent celles du projet.

## Vérification

Tests ciblés API :

```powershell
pnpm.cmd --filter @choofcv/api exec vitest run --config vitest.config.mts test/campaign-media.test.ts
```

Scénarios PostgreSQL : sur un environnement disposant de Docker, la suite crée son propre conteneur ; elle n'exige pas de fichier `.env` pour ce mode. Pour utiliser la base locale existante, définir `CHOOFCV_TEST_EXISTING_DATABASE=true` ; les secrets restent lus depuis leurs fichiers et les scénarios créent des schémas temporaires isolés.

```powershell
pnpm.cmd --filter @choofcv/api exec vitest run --config vitest.integration.config.mts test/integration/campaign-media.test.ts
```

La recette manuelle doit couvrir image et vidéo sur Android/iPhone et web, une coupure d'envoi suivie d'une nouvelle tentative, publication après traitement, ciblage, pause/expiration/retrait, métriques, modération et FR/AR/RTL. La vérification visuelle n'a pas été possible dans la session de développement : le navigateur intégré n'était pas disponible.

### Résultats de la livraison

- 93 tests API, 353 tests mobile et 14 tests administration réussis.
- Huit scénarios PostgreSQL des médias réussis dans des schémas isolés ; aucun schéma temporaire restant. [Journal](../.local/campaign-media-integration-2026-10-15.txt).
- Contrôles TypeScript et lint des fichiers concernés réussis ; builds API, administration et portail recruteur réussis.
- Migration appliquée à la base locale et table vérifiée ; aucune autre migration métier en attente.
- Les URL des médias sont versionnées par leur date de mise à jour pour que le remplacement d'un fichier soit visible après actualisation, y compris lorsqu'un autre collaborateur effectue le changement.

Le runtime de l'API et l'application doivent charger cette nouvelle version pour utiliser ces routes. Aucune publication de production ni soumission aux stores n'a été effectuée.
