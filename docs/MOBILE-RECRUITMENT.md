# Parcours mobile de recette — 7 octobre 2026

Le projet Expo démarre sur l'accueil « Votre talent, en vidéo », restauré depuis la capture CHOOFCV1 fournie par l'utilisateur. L'accueil contient le choix français/arabe, candidat/recruteur, le bouton de continuation vers l'inscription et le lien de connexion. Le rôle et la langue choisis sont transmis au formulaire. « Retour » ramène à l'accueil. Le parcours utilise les mêmes utilisateurs, profils, sessions et Speed Meetings PostgreSQL que la console web. Aucun compte fictif du POC ne permet de se connecter à cette interface. Revenir à l'accueil ferme la session en mémoire du client et demande une nouvelle connexion au prochain accès au compte.

## Fonctions disponibles

- Français/arabe, textes et alignements RTL sans relancer l'application.
- Adresse API configurable avant connexion ; un changement supprime la session et les anciennes données affichées.
- Inscription candidat/recruteur avec consentement explicite et version légale fournie par le serveur, code de vérification, renvoi, connexion, récupération de mot de passe et déconnexion.
- Profil candidat minimal : nom, ville, métier, compétences, préférence d'alertes urgentes. Profil entreprise minimal et statut de vérification, avec les restrictions serveur déjà appliquées.
- Liste des rencontres autorisées, critères, urgence, créneau, statut d'inscription et décision. Inscription, liste d'attente, retrait et confirmation de présence via les routes existantes. L'API contrôle éligibilité, invitation, capacité et fenêtres de présence.
- Notifications in-app : invitations, urgence, promotion, rappel, appel et décision ; lecture persistée dans PostgreSQL. Rafraîchissement manuel et toutes les quinze secondes lorsque l'application est active, reprise au premier plan.
- Console recruteur/admin accessible par lien web. Elle exige sa propre connexion : aucun token n'est transmis dans l'URL et le téléphone ne copie pas sa session au navigateur.

Le token reste en mémoire et disparaît lorsque le processus de l'application redémarre. Aucune sauvegarde de mot de passe ni de token dans un fichier non protégé. Un stockage natif sécurisé pourra compléter cette recette ultérieurement. Une session expirée est supprimée sur réponse HTTP 401 ; les formulaires ne sont pas réinitialisés par le polling des rencontres.

## Démarrage sur ce poste

Garder `pnpm.cmd dev:keepalive` ouvert pour PostgreSQL/Mailpit, puis `pnpm.cmd dev:identity` pour l'API. Ne pas lancer une seconde API sur le même port si celle de la session Codex tourne déjà.

Depuis un autre terminal :

```powershell
pnpm.cmd --filter @choofcv/feed-poc start
```

Sur émulateur Android, l'adresse proposée est `http://10.0.2.2:3000`. Sur simulateur iOS, elle est `http://127.0.0.1:3000` ; le simulateur iOS exige macOS. Sur téléphone physique, renseigner dans l'écran de connexion l'adresse IPv4 du PC sur le même réseau, par exemple `http://192.168.1.12:3000`. `127.0.0.1` sur téléphone désigne le téléphone.

Pour une recette sur téléphone, l'API doit écouter sur l'interface réseau du PC. Arrêter l'API locale, puis la relancer avec cette variable dans son terminal :

```powershell
$env:HOST = '0.0.0.0'
pnpm.cmd dev:identity
```

Autoriser si nécessaire le port 3000 sur le réseau privé Windows. Mailpit reste accessible sur le PC : <http://127.0.0.1:8025>. Le lot est configuré pour des données fictives de recette locale ; un environnement distant avec données réelles doit utiliser HTTPS et une configuration de production appropriée.

On peut aussi intégrer une adresse au bundle, sans secret :

```powershell
$env:EXPO_PUBLIC_API_URL = 'http://192.168.1.12:3000'
pnpm.cmd --filter @choofcv/feed-poc start
```

Les paquets Expo/React Native/vidéo installés dans ce dépôt sont ceux du POC. Utiliser un client natif compatible avec ces versions ; ce guide ne certifie pas la compatibilité d'un Expo Go déjà installé sur le téléphone. Aucun APK/IPA signé ni compte de store n'est produit par l'export JavaScript.

## Préservation du POC vidéo

Pour les mesures décrites dans `docs/poc/feed-perf.md`, sélectionner explicitement le POC avant de démarrer ou de construire :

```powershell
$env:EXPO_PUBLIC_APP_MODE = 'feed-poc'
pnpm.cmd --filter @choofcv/feed-poc start
```

Le parseur des liens de mesure, les catalogues synthétiques et les tests de performance restent disponibles dans ce mode dédié. Supprimer cette variable pour retrouver l'accueil de référence. Les liens d'ouverture Expo ordinaires ne sont pas interprétés comme des liens de mesure dans le mode d'accueil. Ne pas interpréter la lecture des vidéos synthétiques du POC comme un fil recruteur de CV réels.

## Vérification et recette restante

Typecheck et lint du projet mobile réussis. Les tests mobile/outillage passent : 103 réussis, un test préexistant ignoré sous Windows. Cinq nouveaux tests vérifient la validation d'adresse, les vrais échanges HTTP du client (méthode/JSON/Bearer), le traitement des erreurs et sessions expirées, l'absence de token dans les requêtes publiques et les conditions d'affichage de l'inscription.

`pnpm.cmd --filter @choofcv/feed-poc bundle:mobile` a également réussi : bundles Hermes Android et iOS dans `apps/feed-poc/dist`. L'exécution initiale du compilateur Hermes était bloquée par le sandbox Windows ; la même commande a réussi avec l'autorisation d'exécution locale. Cette vérification compile le code React Native, sans exécuter l'interface sur appareil et sans produire d'APK/IPA signé.

Recette à effectuer sur Android et iPhone : inscription/code/connexion, profils candidat et entreprise, validation entreprise sur le web, création d'un événement, inscription d'un candidat et attente d'un second, retrait/promotion, présence, notification et décision. Refaire après mise en arrière-plan, perte réseau et expiration de session. Vérifier clavier, lisibilité, arabe et RTL sur chaque appareil.

Le lot ne contient pas encore les push natifs, la caméra/import CV vidéo, la visio native, la création/gestion native des rencontres côté recruteur, les profils complets du CDC ni les offres/candidatures. La console web conserve les commandes recruteur/admin. Les appels ne doivent pas être lancés dans l'application native avant l'intégration d'une solution audiovisuelle compatible et sa recette sur appareils. Une notification « appelé » dans l'application ne constitue pas un entretien vidéo natif.

## Proportions des vidéos — 8 octobre 2026

Les CV vidéo acceptent désormais toutes les proportions : verticale, horizontale,
carrée, 4:3 et autres. La sélection mobile, la validation API, le traitement, la
publication et les copies jointes aux candidatures ne requièrent plus du 9:16.
Les aperçus suivent les dimensions de la vidéo et le fil recruteur affiche le
cadre complet. Les fichiers valides MP4/MOV restent soumis aux limites de durée
et de taille configurées.

La migration `20261015100000000_video_aspect_ratios` retire les contraintes
verticales dans `video_cvs` et `applications`. Utiliser la commande
`pnpm --filter @choofcv/api db:migrate:business` après compilation pour les bases
existantes. Le registre original des migrations exige une date `run_on` explicite ;
le runner la fournit maintenant. Les migrations déjà appliquées sont conservées.


Le fil Talents sans connexion est désormais le premier écran après déconnexion ou au premier démarrage. Il charge `GET /v1/talents` par curseur, affiche une vidéo par page verticale et lit uniquement la vidéo à l'écran. La suivante est préchargée. La connexion et l'inscription restent accessibles depuis le fil.

Le candidat choisit « Afficher ma vidéo dans le fil public Talents » dans les métadonnées puis enregistre. Le champ `publicListing` est désactivé par défaut, y compris sur les anciennes vidéos ; un ancien client qui omet ce champ conserve le choix existant. Seules les vidéos traitées, publiées, explicitement partagées, appartenant à un compte actif et à un profil VISIBLE apparaissent. Masquer le profil, retirer le partage, archiver ou refuser la vidéo retire aussi son accès média public.

Les routes publiques affichent uniquement prénom, titre, métier, ville et dimensions/durée. Elles ne donnent pas accès au profil complet, aux coordonnées, aux favoris ou aux invitations. Chaque lecture `GET /v1/talents/:videoCvId/video` vérifie à nouveau la visibilité, accepte les requêtes Range et utilise Cache-Control: no-store. La lecture se met en pause quand l'application passe en arrière-plan.

Migration : `20261015110000000_public_talents.sql`. Validation : parcours d'intégration avec lecture anonyme, pagination, retraits de partage/visibilité, suspension, état brouillon et contrôle des routes recruteur ; tests du client public, du lecteur et du balayage mobile.

## Aperçu distant dans Safari

L’interface mobile peut être exportée pour le web afin de faire visiter l’app depuis un iPhone sans installation. `react-native-web` fournit le rendu ; les sessions web restent en mémoire dans l’onglet.

Le partage temporaire préparé pour Hiba utilise `scripts/share-preview.mjs` et l’état local `.local/preview-hiba.json`. Le lien et son expiration sont conservés dans ce fichier ; `.local/preview-hiba-link.txt` contient le lien à copier. Le PC, le serveur API et le processus de partage doivent rester actifs.

En mode `--public`, le serveur impose par défaut un aperçu visiteur. L’option explicite `--allow-accounts` active la connexion, l’inscription et la récupération de mot de passe. Pour toute autre route privée, la passerelle vérifie à chaque requête une session candidat ou recruteur avec `/v1/auth/me` ; les contrôles de rôle et de propriété de l’API restent appliqués. Les accès administratifs restent refusés. Le lien contient une clé aléatoire, expire après la période définie et ne sert pas les cartes de source.

Les codes de vérification de cet environnement sont capturés dans Mailpit sur le PC (`http://127.0.0.1:8025`) ; ils ne sont pas envoyés aux adresses e-mail externes. La vérification reste obligatoire.

Les vidéos privées du fil et du profil préparent une session média avec une requête HEAD authentifiée. Une clé aléatoire HttpOnly, Secure et SameSite=Strict permet ensuite au lecteur HTML de demander les plages d’octets du seul fichier autorisé. La clé expire après cinq minutes ; chaque lecture revalide le compte puis les droits du fichier auprès de l’API. Le token du compte reste absent des URL. Pour les autres API web, le lecteur utilise un fichier temporaire en mémoire, libéré lors d’un changement de session ou à la fermeture du lecteur.

L’export utilise `CHOOFCV_WEB_BASE_PATH` pour les ressources sous le lien privé et `EXPO_PUBLIC_API_URL=https://choofcv-preview.invalid/<chemin-privé>/api`. Le serveur remplace cette origine réservée par l’adresse HTTPS du partage. Les variables du serveur Expo Go local conservent leur adresse Wi-Fi.

Validation : export web, types et lint mobile, tests de session native/web et du fil visiteur, tests du serveur de partage, requêtes HTTPS aux scripts et au fil public, transmission des formulaires d’identité, refus des accès privés sans session et des sessions révoquées. Le rendu sur l’iPhone doit être confirmé par la personne qui ouvre le lien.
