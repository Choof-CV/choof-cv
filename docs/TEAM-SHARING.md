# Partager dans l’équipe — CDC §7.2

Implémentation du 13 octobre 2026, selon la règle demandée : **plusieurs recruteurs par entreprise, invités par e-mail**. Cette demande remplace le report initial A4 du cadrage MVP pour ce module.

## Parcours

- Dans **Entreprise → Équipe**, le responsable invite un recruteur par son adresse e-mail. Il choisit la langue de l’e-mail via la langue de l’application.
- Le destinataire crée ou utilise un compte **recruteur**, vérifie cette même adresse, puis ouvre **Entreprise → Équipe → Invitations reçues** pour accepter ou refuser. Il peut recevoir une invitation avant son inscription ; aucun compte n’est créé à son insu.
- Après acceptation, les recruteurs accèdent à la même entreprise et aux modules métier qui utilisent déjà son appartenance : offres, candidatures, invitations candidat, messagerie et Speed Meetings restaurés.
- Dans le fil ou la fiche candidat, **Partager dans l’équipe** enregistre le CV vidéo avec une note interne facultative. **Profils partagés** affiche cette liste à tous les membres de l’entreprise.
- Le partage n’accorde aucun nouveau droit sur le candidat : son profil et ses médias sont relus avec les règles actuelles de visibilité, candidature, blocage, suspension et publication. Une note interne n’est jamais envoyée au candidat.
- Les favoris et profils ignorés restent propres à chaque recruteur.

## Règles

Un compte recruteur appartient à une seule entreprise. L’acceptation ne transfère pas un compte déjà rattaché à une autre entreprise et ne remplace pas une fiche entreprise existante.

Le responsable gère la fiche et le logo communs, invite les collègues, renvoie les e-mails et annule les invitations en attente. Les recruteurs invités lisent la fiche commune et participent au recrutement ; ils ne peuvent ni modifier la fiche ni gérer les invitations d’équipe. L’auteur d’un partage ou le responsable peut le retirer.

Les invitations expirent après sept jours. Les adresses sont normalisées en minuscules. Une invitation en attente par entreprise et adresse, au plus 50 nouvelles invitations par entreprise sur 24 heures ; renvoi espacé d’une minute. L’acceptation exige une session active de recruteur avec l’adresse vérifiée du destinataire. Une référence d’invitation seule ne donne aucun accès. Les acceptations concurrentes sont sérialisées avec la création de fiche entreprise.

Un CV vidéo apparaît une seule fois dans la liste partagée de l’entreprise. Un nouveau partage du même CV conserve l’auteur et la note initiale. La liste est paginée et chaque lecture applique à nouveau les droits de visibilité. Les opérations sont journalisées dans `company_team_audit`.

## E-mails

Le transport reprend la configuration existante **AUTH_DELIVERY** :

- `mailpit` : message réellement transmis à l’instance Mailpit locale, en français ou en arabe, avec les instructions d’acceptation et l’expiration ;
- `outbox` : fichier `team-<invitation-id>.json` dans le dossier configuré pour les e-mails locaux.

L’invitation et son état d’envoi sont persistés. Un échec du transport conserve l’invitation avec l’état d’envoi **PENDING**, affiché à l’écran ; le traitement périodique réessaie. L’état **SENT** confirme la remise au transport local. Il ne confirme pas une réception dans une boîte externe. Comme pour la vérification des comptes actuelle, aucun fournisseur d’e-mail de production n’est configuré dans ce dépôt. L’envoi peut être répété si le processus s’arrête entre la remise au transport et l’enregistrement du succès.

## Activation

La nouvelle migration additive est `20261015120000000_company_team_sharing.sql`. Elle conserve les entreprises et membres existants, désigne un responsable par entreprise et ajoute les tables d’invitations, de partage et d’audit. Aucune migration déjà appliquée n’a été modifiée.

Sur l’environnement disposant de la base et des fichiers de secrets configurés :

```powershell
pnpm --filter @choofcv/api build
pnpm --filter @choofcv/api db:migrate:business
```

Démarrer ou redémarrer ensuite **l’API de ce dossier CHOOFCV** avec son mode de lancement habituel. Le serveur qui occupait le port 3000 pendant la vérification était lancé depuis le projet voisin `CHOOFCV-auth` ; il a été conservé. Les modifications de ce dossier ne rechargent pas ce serveur voisin. Le renvoi automatique est assuré par les tâches d’arrière-plan de l’API.

## API

Toutes les routes sont sous `/v1/recruiter`, protégées par une session recruteur et servies avec `Cache-Control: private, no-store`.

| Route | Usage |
| --- | --- |
| GET /team | Équipe, membres, invitations envoyées du responsable, invitations reçues |
| POST /team/invitations | Invitation par e-mail |
| POST /team/invitations/:id/resend | Renvoi |
| DELETE /team/invitations/:id | Annulation |
| POST /team/invitations/:id/accept | Acceptation |
| POST /team/invitations/:id/decline | Refus |
| POST /candidates/:videoCvId/share | Partage interne avec note facultative |
| GET /team/shares | Liste paginée des profils encore accessibles |
| DELETE /team/shares/:id | Retrait d’un partage |

L’entreprise et le compte auteur viennent de la session, jamais d’un champ fourni par le client. Les corps de requêtes et la pagination rejettent les champs inconnus. Les réponses et corps sont décrits dans OpenAPI.

## Validation et limite actuelle

- 338 tests mobile passent, dont les routes du nouveau client, les réponses malformées et l’expiration de session. Les catalogues français et arabe restent cohérents.
- Les 88 tests API passent : les 83 tests existants, quatre nouveaux tests des routes et du transport d’e-mail, et un test de compatibilité du lancement local.
- Les vérifications TypeScript, le lint des fichiers concernés et la compilation API passent.
- Le serveur compilé de CHOOFCV est démarré puis fermé sur un port temporaire : santé PostgreSQL 200, routes d’équipe protégées (401 sans session), routes et schémas OpenAPI présents.
- Quatre scénarios d’intégration PostgreSQL sont ajoutés dans `apps/api/test/integration/team-sharing.test.ts` : invitation/acceptation et entreprise commune, partage/pagination/isolation, retrait de visibilité/blocage/restriction, expiration/révocation/échec d’e-mail/concurrence.
- Les quatre scénarios PostgreSQL du partage et les 26 scénarios existants de recrutement/identité passent dans des schémas temporaires. L’accès à WSL exige l’exécution hors sandbox ; le test d’identité utilise son option `CHOOFCV_TEST_EXISTING_DATABASE=true`.
- La migration d’équipe est appliquée à la base locale : c’était la seule migration en attente. La compatibilité avec la variable `LIVEKIT_API_KEY` déjà utilisée localement est conservée ; `LIVEKIT_API_KEY_FILE` reste prioritaire et la clé secrète reste lue dans son fichier.
- La recette visuelle sur téléphone et la livraison des e-mails dans des boîtes externes ne sont pas certifiées par ces contrôles.

Commande de recette PostgreSQL :

```powershell
pnpm --filter @choofcv/api exec vitest run --config vitest.integration.config.mts test/integration/team-sharing.test.ts
```
