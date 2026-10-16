# Speed Meetings et recrutement urgent — module de démonstration locale

Ajout du 7 octobre 2026, à la demande de l'utilisateur. Il fournit les règles métier, une API NestJS et un parcours web fonctionnel utilisant les comptes fictifs du module. Il ne remplace pas la future authentification métier ni une livraison mobile complète.

> Étape suivante implémentée : comptes inscrits, validation entreprise et stockage PostgreSQL, décrits dans [IDENTITY-POSTGRES.md](IDENTITY-POSTGRES.md). Les limites ci-dessous décrivent la démo initiale à comptes fictifs, toujours conservée séparément.

## Démarrage

Depuis la racine du dépôt :

```bash
pnpm demo:speed-meetings
```

Sous PowerShell avec scripts désactivés :

```powershell
pnpm.cmd demo:speed-meetings
```

Ouvrir <http://127.0.0.1:3100/speed-meeting-demo>. L'installation des dépendances existantes est nécessaire. Aucun nouveau paquet, service payant ou compte tiers n'est ajouté. Docker/PostgreSQL ne sont pas nécessaires pour cette démonstration. `/health` reste la sonde PostgreSQL du socle ; son éventuel 503 ne mesure pas la disponibilité du fichier de démonstration.

Les données sont enregistrées dans `apps/api/.local/speed-meetings.json` lors d'un lancement par cette commande. Le fichier est ignoré par Git. Chaque mutation est sérialisée et enregistrée par remplacement de fichier ; elle est conservée après redémarrage. Un seul processus doit utiliser ce fichier. Les sessions et la signalisation sont en mémoire : après redémarrage, reconnecter les comptes et rejoindre les appels.

## Comptes de test

| Compte | Usage et critères |
| --- | --- |
| Hiba · Entreprise démo | Recruteur, création et pilotage |
| Amina | Casablanca, vente/accueil, consentement urgent actif |
| Youssef | Casablanca, vente/logistique, consentement urgent actif |
| Salma | Rabat, informatique, consentement urgent inactif |

Le sélecteur crée une session opaque limitée à huit heures. Chaque onglet conserve sa propre session. Les profils ci-dessus sont fictifs ; aucun compte personnel de Mme Hiba n'a été créé. Le module n'est activé que par le point d'entrée de démonstration ou explicitement dans les tests. `NODE_ENV=production` interdit son activation et son démarrage.

## Fonctions présentes

- Création/publication : poste, entreprise, description, ville, distant/présentiel, adresse, dates, durée, capacité, critères de compétences et ville, accès public ou sur invitation, urgence.
- Contrôle de durée : l'événement doit contenir assez de temps pour toutes les places ; adresse obligatoire en présentiel ; pas de début antérieur de plus d'une minute.
- Ciblage urgent : notification interne immédiate pour les comptes éligibles ayant consenti ; aucune diffusion publique d'un événement privé. Les compétences requises sont cumulatives et la ville ciblée est optionnelle.
- Invitations individuelles ou collectives via API ; bouton web d'invitation de tous les candidats éligibles. Une invitation ne contourne pas les critères.
- Inscription avec confirmation en un clic ; créneau attribué par ordre d'inscription, liste d'attente, désinscription et promotion automatique FIFO sur un créneau disponible.
- Salle d'attente : confirmation nécessaire, ouverture au plus tôt quinze minutes avant l'événement, présence et ordre/horaires visibles chez le recruteur.
- Jour J : appel d'un candidat présent après le début de l'événement, un seul entretien actif, mode présentiel ou salle WebRTC 1:1 privée pour le distant.
- Appel : caméra/micro, flux local/distant, minuteur, commandes micro/caméra, quitter, signalisation authentifiée et récupération d'une nouvelle négociation après un retour dans l'appel.
- Fin de durée : les accès de signalisation expirent, le client coupe ses médias au zéro du minuteur ; le recruteur enregistre ensuite la décision. Ceci n'est pas une coupure autoritaire des médias par SFU : les médias circulent directement entre les navigateurs.
- Décisions : présélection, entretien complémentaire, retenu, refusé, à revoir ; notes recruteur non exposées au candidat ; décisions et notifications visibles des deux côtés.
- Absences : uniquement pour un candidat non présent à partir de son créneau ; clôture/annulation et notification d'annulation.
- Tableau de bord : confirmés, attente, présents, entretiens réalisés, absences, statuts et résultats individuels.
- Notifications internes, lecture et rappels dédupliqués quinze minutes avant le début et cinq minutes avant le créneau ; vérification périodique toutes les quinze secondes pendant que le serveur tourne.
- Interface responsive français/arabe et RTL ; contrôles d'accès côté serveur et journal des mutations persisté.

## Recette à faire avec Mme Hiba

1. Dans une fenêtre, choisir Hiba. Créer un événement distant urgent : Casablanca, compétence `vente`, une place, cinq minutes par entretien, fin au moins quinze minutes plus tard. Pour tester immédiatement, mettre le début sur la minute actuelle.
2. Dans une seconde fenêtre, choisir Amina. Vérifier la notification urgente, consulter l'événement et s'inscrire. Le créneau est confirmé.
3. Dans un troisième onglet, choisir Youssef et s'inscrire. Vérifier la liste d'attente. Salma ne doit pas recevoir l'alerte urgente et ne peut pas s'inscrire à cette rencontre.
4. Retirer Amina : Youssef devient confirmé. Vérifier sa notification. Pour poursuivre avec Amina, retirer Youssef et réinscrire Amina.
5. Côté Hiba, ouvrir la salle. Côté Amina, entrer dans la salle d'attente. Hiba voit sa présence.
6. Hiba appelle Amina, puis les deux rejoignent la vidéo et autorisent caméra/micro. Vérifier image, son, commandes, minuteur et sortie. Un troisième candidat ne doit pas accéder à la salle.
7. Hiba enregistre une présélection et une note privée. Amina voit le résultat et sa notification, sans la note. Hiba peut ensuite clôturer l'événement.
8. Refaire le parcours en présentiel, puis avec un accès sur invitation. Vérifier les absences, l'annulation et les critères.
9. Changer la langue vers l'arabe, vérifier le RTL. Redémarrer le serveur et confirmer que rencontres, inscriptions, résultats et notifications persistent.

Utiliser deux onglets dans un même navigateur peut produire de l'écho audio ; utiliser un casque et couper un micro pendant le contrôle. Sur localhost, les navigateurs permettent généralement caméra/micro sans HTTPS. La prise en charge et le partage de caméra entre fenêtres restent à vérifier dans le navigateur choisi.

## API

Préfixe : `/v1/speed-meetings`. Les routes métier exigent `Authorization: Bearer <token>`. La documentation des routes est exposée dans `/docs` et `/openapi.json` lors du lancement de démonstration ; les schémas d'entrée sont définis par Zod dans `model.ts` et `controller.ts`.

| Méthode et route | Fonction |
| --- | --- |
| `GET /accounts` | Comptes fictifs |
| `POST /session` | `{ "accountId": "recruiter" }` ou compte candidat |
| `POST /logout` | Révoquer la session |
| `GET /` et `POST /` | Liste autorisée et création |
| `POST /:id/invitations` | `{ "candidateIds": ["amina", "youssef"] }` |
| `POST /:id/register` | Inscription |
| `POST /:id/withdraw` | Désinscription |
| `POST /:id/check-in` | Salle d'attente |
| `POST /:id/status` | `{ "status": "open" }`, `closed` ou `cancelled` |
| `POST /:id/registrations/:registrationId/call` | Commencer l'entretien |
| `POST /:id/registrations/:registrationId/finish` | `{ "decision": "shortlisted", "note": "..." }` |
| `POST /:id/registrations/:registrationId/absent` | Constat d'absence |
| `GET /notifications` | Notifications du compte |
| `POST /notifications/:noticeId/read` | Marquer comme lu |
| `GET /rtc-config` | Configuration ICE de la démo |
| `GET /:id/rooms/:registrationId/signals?after=0` | Lecture de signalisation par curseur |
| `POST /:id/rooms/:registrationId/signals` | Offre/réponse SDP, ICE, demande de renégociation ou sortie |

Les notes et les dossiers des autres candidats sont retirés des réponses candidat. L'accès à une salle exige une inscription active et l'identité du candidat concerné ou du recruteur propriétaire. Les signaux sont bornés et ne sont pas persistés ; la vidéo n'est pas enregistrée.

## Configuration

| Variable | Valeur par défaut |
| --- | --- |
| `SPEED_MEETING_PORT` | `3100` |
| `SPEED_MEETING_DATA_FILE` | `.local/speed-meetings.json`, relatif au répertoire de lancement |
| `SPEED_MEETING_ICE_SERVERS` | `[]`, tableau JSON de serveurs ICE |

Le serveur écoute uniquement `127.0.0.1`. Pour la recette locale sur deux fenêtres, aucun serveur externe n'est configuré. La configuration ICE peut recevoir des serveurs STUN/TURN approuvés, sans les inscrire dans Git. Les credentials TURN fournis à une vraie application devront être temporaires et générés par le serveur.

## Ce qui reste avant la livraison MVP

Ce module permet de tester les règles et le parcours local ; il n'est pas une certification de recette du CDC §9.4.

- Authentification réelle, vérification des entreprises, vrais profils et consentements modifiables, invitations aux vrais utilisateurs.
- Stockage PostgreSQL avec migrations/transactions et fonctionnement multi-instance ; raccorder le journal au système d'audit central.
- Notifications push mobiles FCM/APNs, rappels lorsque l'app est fermée, préférences et plafonds anti-spam. Ici, les notifications sont internes à la page et n'appellent aucun fournisseur.
- Intégration dans les apps mobile, fil professionnel et page entreprise ; le parcours web ajouté sert à la recette locale.
- Fournisseur live/SFU et TURN, HTTPS, jetons de salle temporaires, présence fiable, reconnexion, audio seul et signalement/modération pendant l'appel. La WebRTC P2P locale ne garantit pas les connexions entre réseaux marocains différents.
- Gestion de vrais créneaux réservables/ajustables, politique de retard et de réaffectation des absences. La démo attribue les créneaux automatiquement et conserve une place occupée après un entretien ou une absence.
- Tests vidéo réels sur Android/iPhone et réseaux Maroc Telecom/Orange/inwi, mesures de qualité/coût et validation Hiba. Le navigateur de test intégré n'a pas pu démarrer pendant cette session ; aucun appel audiovisuel n'a été certifié.

## Validation technique

Les tests ajoutés couvrent capacité et concurrence, promotion, critères, confidentialité, invitations, consentement urgent, droits, attente, timing, absence, décision, signalisation, expiration, conservation et isolation du mode démo. Les tests HTTP exercent le parcours métier complet et les ressources de la page.

```bash
pnpm --filter @choofcv/api test
pnpm --filter @choofcv/api typecheck
pnpm --filter @choofcv/api lint
```

Le build et le démarrage local sont vérifiés. La présence de tests de signalisation ne valide pas à elle seule les médias caméra/micro : la recette décrite plus haut est nécessaire.

Résultats de la session : 57 tests API réussis, lint et typecheck du monorepo réussis ; ressources web et liste authentifiée vérifiées par HTTP sur le serveur démarré. Le contrôle global de format signale des fichiers Android/CMake générés du POC et son `app.json`, hors du changement Speed Meeting. Le contrôle global des licences échoue parce que le cache pnpm manque l'index de `@types/node@24.13.6` (`ERR_PNPM_MISSING_PACKAGE_INDEX_FILE`). Aucune dépendance n'a été ajoutée ; ces deux contrôles globaux ne sont donc pas déclarés verts.
