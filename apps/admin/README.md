# CHOOF CV — Console d’administration

Lot ciblé CDC v1.0 du 18/09/2026 : §10, §12.1, §15 administration et §16. Application React/TypeScript + Vite séparée dans le monorepo. Aucun changement de règle métier ou de contrat API.

## Démarrage local

Depuis la racine, avec les versions Node/pnpm du projet :

```powershell
pnpm.cmd install --frozen-lockfile
# Démarrer l’API et ses services selon docs/LOCAL-RUNBOOK.md.
$env:ADMIN_API_TARGET = 'http://127.0.0.1:3000'
pnpm.cmd --filter @choofcv/admin dev
```

Ouvrir `http://127.0.0.1:4173`. Vite relaie `/v1` vers l’API, uniquement depuis la boucle locale. `ADMIN_API_TARGET` est une variable du serveur, jamais une variable publique contenant des identifiants. Aucun CORS ni backend n’a été modifié. Le fichier `.env.example` est un exemple ; exporter la variable explicitement avant la commande.

Un compte du personnel réel doit déjà exister. Son provisionnement reste dans la commande existante `pnpm.cmd --filter @choofcv/api staff` (voir le runbook et `apps/api/db/staff.ts`) ; aucun compte, mot de passe ou référentiel n’est créé automatiquement.

```powershell
pnpm.cmd --filter @choofcv/admin test
pnpm.cmd --filter @choofcv/admin typecheck
pnpm.cmd --filter @choofcv/admin lint
pnpm.cmd --filter @choofcv/admin build
```

`dist/` contient le build statique. `preview` prévisualise les assets seulement : il ne configure pas le relais API du serveur de développement. Un déploiement devra servir `/v1` sur la même origine via un reverse proxy HTTPS ; l’hébergement/staging est hors de ce lot.

## Réutilisation et séparation

- Client HTTP indépendant de React Native : `apps/mobile/src/services/api/client.ts` (délais, erreurs RFC 9457, identifiant de corrélation, Bearer).
- Jetons de couleurs existants : `apps/mobile/src/theme/tokens.ts`.
- Schémas Zod et types des modules API réutilisés directement dans `src/contracts.ts` : réponse incompatible refusée, saisies validées avant envoi.
- React et TypeScript utilisent les versions déjà présentes ; configurations ESLint/TypeScript partagées. Vite/Vitest sont déjà utilisés par le monorepo. React DOM et Playwright Core sont propres à ce workspace.
- Les composants natifs et le stockage SecureStore du mobile ne conviennent pas au navigateur : composants HTML accessibles séparés, sans changement mobile.

## Écrans et API consommées

Tous les chemins API ci-dessous sont préfixés par `/v1`.

| Route console        | Fonctions                                                                                                                      | API                                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| connexion            | Connexion personnel, validation de session, déconnexion                                                                        | `POST auth/login`, `GET auth/me`, `POST auth/logout`                                                                                                                            |
| `#/dashboard`        | Comptes par rôle/état, vidéos, offres, candidatures, activation, recrutement, engagement et modération disponibles             | `GET admin/stats`                                                                                                                                                               |
| `#/users`            | Recherche/filtres/pagination, dossier, vérification en lecture, suspension/réactivation, activité, historique et consentements | `GET admin/users`, `GET admin/users/:id`, `POST .../:id/suspend`, `POST .../:id/reactivate`, `GET admin/content/consents/:userId`                                               |
| `#/companies`        | Recherche/filtres/pagination, représentant, vérification/refus/restriction, historique, accès aux offres                       | `GET admin/companies`, `GET .../:id`, `POST .../:id/verify`, `POST .../:id/reject`, `POST .../:id/restrict`                                                                     |
| `#/video-cvs`        | File/filtres/pagination, métadonnées, lecture privée, approbation, refus/retrait motivé et historique                          | `GET admin/video-cvs`, `GET .../:id`, `GET .../:id/video`, `POST .../:id/approve`, `POST .../:id/refuse`                                                                        |
| `#/reports`          | Filtres/pagination, catégorie/urgence, preuve, comptes concernés, prise en charge/clôture/sans suite et historique             | `GET admin/reports`, `GET .../:id`, `POST .../:id/review`, `POST .../:id/resolve`, `POST .../:id/dismiss`                                                                       |
| `#/jobs?companyId=…` | Recherche/filtres/pagination, inspection et retrait motivé                                                                     | `GET admin/jobs`, `GET .../:id`, `POST .../:id/remove`                                                                                                                          |
| `#/skill-proposals`  | Filtre/pagination, validation par rattachement ou création, refus motivé                                                       | `GET admin/skill-proposals`, `POST .../:id/approve`, `POST .../:id/reject`                                                                                                      |
| `#/data-requests`    | Filtre/pagination, états/trace, annulation motivée de suppression en attente                                                   | `GET admin/data-requests`, `POST .../:id/cancel`                                                                                                                                |
| `#/referentials`     | Recherche, actifs/inactifs, création/modification/désactivation, champs propres au type                                        | `GET/POST admin/referentials/:type`, `PUT .../:type/:id`                                                                                                                        |
| `#/content`          | FAQ/règles/aide/textes légaux, brouillon/publication, versions exactes, bannières et communications                            | `GET admin/content/pages`, `PUT .../pages/:kind/:language`, `GET .../versions`, `GET .../versions/:id`, `GET/POST .../banners`, `PUT .../banners/:id`, `POST .../announcements` |
| `#/settings`         | Limites vidéo, messagerie/recruteur, versions minimales, pondérations et historique                                            | `GET/PUT admin/settings`, `GET/PUT admin/matching/weights`                                                                                                                      |
| `#/staff`            | Compte connecté, droits et limites de gestion                                                                                  | Session vérifiée par `auth/me` ; pas de nouvelle API                                                                                                                            |

Référentiels couverts : métiers, secteurs, villes, compétences, contrats, langues, régions et niveaux de formation. Cette API n’a pas de curseur : au plus 500 résultats, avec recherche explicite. Les autres listes utilisent leurs curseurs réels, y compris précédent/suivant. Aucun filtre non supporté n’est envoyé.

## Autorisation et sécurité

Événements signalés : `#/speed-meeting-moderation?id=…` consomme `GET /v1/admin/speed-meetings/:id` et `POST /v1/admin/speed-meetings/:id/remove`. Inspection depuis un signalement ou identifiant, métadonnées/historique et retrait motivé seulement depuis PUBLISHED/LIVE. L’API n’expose pas de liste générale : aucune liste n’est inventée.

- ADMIN : toutes les pages. MODERATOR : dashboard, vidéos, signalements, modération d’événements, offres, compétences proposées et page personnel.
- Navigation et routes directes filtrées ; le serveur reste l’autorité. Les refus 403 sont conservés, une réponse 401 ferme la session locale.
- Jeton en mémoire seulement : aucun localStorage/sessionStorage/cookie/URL contenant un jeton. Rechargement = nouvelle connexion ; compte candidat/recruteur refusé et session de connexion révoquée.
- Les appels métier réutilisent les autorisations et journaux existants. Les transitions indisponibles ne sont pas proposées ; conflits serveur affichés sans inventer de transition.
- Toutes les mutations demandent une confirmation explicite. Motifs requis, formulaire désactivé pendant l’envoi, aucun retry automatique de mutation. Les changements de paramètres/pondérations présentent les valeurs à confirmer.
- Vidéo privée chargée avec Bearer, jamais avec un jeton en URL ; Blob temporaire révoqué à la fermeture. Limite connue : chargement du fichier entier en mémoire, pas de lecteur Range authentifié dédié dans ce lot.
- HTML/contenus rendus comme texte React échappé. Secrets de preuve masqués uniquement à l’affichage ; aucune altération de la preuve en base. La redaction de texte libre reste une précaution, pas une garantie universelle.
- Aucun credential réel dans l’application, les fixtures ou la documentation. Aucun log de jeton, mot de passe ou réponse métier.

## Limites et décisions externes

- Pas de vérification manuelle d’utilisateur, création/édition de rôles staff, MFA ni vue globale du journal de plateforme : API non exposée. Les historiques de dossier et de pondérations sont visibles.
- Le refus vidéo retire du fil et conserve les données ; aucune suppression permanente et aucun endpoint « remove » inventé.
- Notifications de décision : comportement backend existant. Aucun accusé de réception push/e-mail/SMS exposé. Les communications administratives ne sont pas des campagnes sponsorisées.
- Statistiques : état ACTIVE ≠ activité réelle ; présence de profil ≠ complétude. Pas de conversion détaillée, crashes, uptime ou latence opérationnelle fabriqués.
- Aucun texte juridique, traduction arabe ou jeu de référence inventé. Les pages absentes sont signalées, les saisies FR/AR doivent être fournies/approuvées.
- Décisions de seuils (plafond non vérifié, anti-spam, durées, pondérations) toujours ouvertes : valeurs existantes seulement, jamais complétées par défaut à la place du propriétaire.
- Pas de staging, déploiement HTTPS, réception provider, restauration complète, effacement définitif ou recette réelle signée. Le développement du frontend ne vaut pas recette CDC §15.

## Validation navigateur locale

Avec le serveur de développement démarré et un binaire Chromium local compatible :

```powershell
$env:ADMIN_BROWSER_EXECUTABLE = '<chemin absolu du binaire Chromium local>'
pnpm.cmd --filter @choofcv/admin test:browser
```

Playwright Core ne télécharge aucun navigateur à l’installation. `ADMIN_PLAYWRIGHT_MODULE` peut désigner une installation externe existante du module, mais n’est pas requis avec les dépendances du workspace.

`test/browser-smoke.mjs` intercepte les réponses API **uniquement dans le navigateur de test**. Il ne touche aucune base et n’est jamais importé par l’application. Il couvre login, dashboard, confirmation/annulation/suspension, pagination, états de réactivation, vérification entreprise, modération vidéo et erreur média, clôture de signalement/preuve masquée, références, absence de contenu, confirmation des paramètres, erreur/retry, logout et refus de route modérateur. Largeurs vérifiées : 1440, 820, 390 pixels ; captures dans `dist/browser-evidence/` (ignoré par Git). Cela ne démontre ni lecture vidéo réelle ni intégration API/provider/staging.
