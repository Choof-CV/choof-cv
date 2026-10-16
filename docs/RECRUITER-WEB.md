# Espace recruteur web — §12.1

L’utilisateur a demandé sa réalisation le 13 octobre 2026. Le choix optionnel A5 est donc implémenté dans ce dépôt. Cela ne vaut pas une recette métier ni une validation visuelle par Hiba.

## Parcours disponibles

Une version web dédiée réutilise les écrans, les comptes vérifiés et les règles de l’API du mobile :

- Connexion, inscription recruteur, code de vérification et récupération du mot de passe.
- Talents : recherche, filtres, CV vidéo, profils, favoris, invitations et partage dans l’équipe.
- Entreprise commune, logo, membres et invitations par e-mail.
- Offres : création, édition, publication et autres transitions déjà autorisées par l’API.
- Candidatures : filtres, détail, statuts, notes, invitations à un entretien, export CSV et téléchargement du CV.
- Messagerie, pièces jointes, signalement, blocage et notifications dans l’application.
- Speed Meetings : création, suivi et entretien vidéo navigateur.
- Paramètres du compte, français/arabe et sens RTL.

**Raccordements manquants confirmés le 13/10/2026 :** les écrans d’annonces, d’export/suppression du compte et de contenus d’aide sont présents, mais leurs routes ne sont pas activées dans l’API actuelle de CHOOFCV et renvoient 404. Ils restent à raccorder ; voir la [comparaison CDC/code](CDC-CODE-AUDIT-2026-10-13.md). Les préférences de langue et de notifications sont raccordées.

Sur ordinateur, un menu latéral reste visible. Sur petit écran, le bouton Menu donne accès aux mêmes sections. Le fil vidéo dispose de boutons précédent/suivant accessibles au clavier. Les détails ont des URL restaurables après rechargement ; un compte candidat affiche un écran demandant un compte recruteur.

## Lancer localement

Démarrer les services et l’API de **ce dossier CHOOFCV**, avec l’identité et les modules métier activés selon [.env.example](../.env.example). Si le port 3000 est utilisé par une autre copie, choisir un autre port pour cette API et transmettre sa destination au serveur web.

Depuis la racine :

```powershell
pnpm dev:recruiter-web
```

La commande compile la version dédiée puis sert **http://127.0.0.1:4173**. Pour une API sur le port 3002 :

```powershell
$env:CHOOFCV_RECRUITER_API_TARGET = "http://127.0.0.1:3002"
pnpm dev:recruiter-web
```

Pour reconstruire et servir séparément :

```powershell
pnpm build:recruiter-web
pnpm --filter @choofcv/mobile web:serve
```

La sortie est dans `apps/mobile/.local/recruiter-web`, ignorée par Git. Le port web est configurable avec `CHOOFCV_RECRUITER_WEB_PORT`. Le serveur écoute uniquement sur l’interface locale.

La version mobile et son aperçu web habituel gardent leur entrée existante. Seules les commandes dédiées activent `EXPO_PUBLIC_RECRUITER_WEB=true`.

## Authentification et données privées

Le navigateur appelle `/api/v1/…` sur son propre domaine. Le serveur relaie ces appels vers l’API configurée : JSON, multipart et fichiers, sans créer de compte ni modifier les autorisations. Les jetons restent dans les en-têtes, jamais dans les URL. Les réponses du relais ne sont pas mises en cache.

La session web dédiée utilise `sessionStorage` : elle survit au rechargement du même onglet et est retirée à la déconnexion ; le jeton est revérifié par `/v1/auth/me`. Si ce stockage est bloqué, une session en mémoire reste possible. L’aperçu web général conserve son stockage en mémoire et Android/iOS conservent leur trousseau natif.

Les images privées utilisent des blobs authentifiés, libérés au changement de session ou au démontage. Les CV, exports CSV et pièces jointes sont téléchargés avec authentification, sans redirection du jeton. Les vidéos privées réutilisent le chargeur existant. Aucun droit d’accès n’est accordé par le frontend.

## Entretien vidéo navigateur

Le module web utilise le SDK JavaScript LiveKit déjà installé, avec réception et détachement des pistes selon la [documentation LiveKit](https://docs.livekit.io/reference/client-sdk-js/enums/RoomEvent.html). Le module WebRTC natif est absent du bundle d’entretien web.

Microphone et caméra restent désactivés jusqu’à une action explicite. Le navigateur doit autoriser les médias sur un contexte sécurisé (HTTPS ou localhost). Le bouton d’activation du son traite les restrictions de lecture automatique. Quitter la salle ou fermer la fenêtre d’entretien déconnecte le SDK et arrête les pistes locales.

## Vérifications et recette

- Export web Expo compilé ; module vidéo web distinct du module natif.
- TypeScript application, tests et nouveaux outils ; lint et formatage ciblés.
- Suite mobile : 344 tests réussis, dont session par onglet, téléchargement privé et routage web.
- Relais HTTP : routes directes, ressources statiques, méthodes et corps JSON, multipart, fichiers privés, erreurs 403/502 et rejet des traversées de chemin.
- Recette HTTP sur l’API locale avec PostgreSQL : page, bundle et route directe en 200 ; santé base en 200 ; routes talents/offres/équipe en 401 sans session.

Le navigateur intégré était indisponible pendant l’implémentation. Le rendu visuel, le clavier, le retour navigateur, le rechargement d’une route après connexion et un appel audiovisuel réel à deux participants restent à vérifier sur Chrome/Firefox/Safari, en français et arabe, à 1440 px et 390 px. Aucun hébergement public n’a été déployé ; le serveur local suffit à la recette de ce dépôt. Pour héberger, prévoir HTTPS, le relais `/api` vers la bonne API et un repli SPA vers `index.html` pour les routes de l’espace recruteur.

Le contrôle TypeScript global de la racine signale des erreurs préexistantes dans `scripts/share-preview.mjs` et `scripts/share-preview.test.mjs`. Les nouveaux outils sont contrôlés séparément et ces scripts n’ont pas été modifiés.


Mise à jour du 13/10/2026 : les API de base des annonces, l’export/demande de suppression, les contenus et la configuration sont maintenant raccordés. Voir [le bilan administration](ADMIN-MODERATION-2026-10-13.md). Les médias des annonces et les décisions de conservation restent à compléter avant clôture.
