# CHOOF CV — Plan de tests et de recette

Référence : CDC v1.0, §15 « Recette et critères d'acceptation », §15.1 « Niveaux d'anomalie », §16 « Plan de tests,
résultats de recette et liste des anomalies corrigées ou acceptées », §17 étape 4. Version du 12/10/2026.

## 1. Principe

Une fonctionnalité est **livrée** seulement si elle fonctionne sur l'environnement de test, respecte les maquettes
validées, couvre les règles métier, ne présente pas d'anomalie bloquante et est documentée (§15).

La recette se fait en deux niveaux :

1. **Tests automatisés** (développeur) : lancés à chaque modification ; ils doivent tous passer avant une version
   de recette.
2. **Recette métier** (Choof CV + développeur) : les parcours du §15 sont joués sur de vrais téléphones, avec de
   vrais comptes de test, sur l'environnement de préproduction.

## 2. Tests automatisés (état au 12/10/2026)

| Ensemble | Contenu | Commande |
| --- | --- | --- |
| API — unitaires | 34 fichiers, 264 tests : règles métier, validation, erreurs, sécurité des en-têtes, mesures | `pnpm --filter @choofcv/api test` |
| API — intégration | 37 fichiers sur une **vraie base PostgreSQL 18.6** et un stockage S3 jetables (Testcontainers), FFmpeg réel pour la vidéo | `pnpm --filter @choofcv/api test:integration` |
| Application mobile | 48 fichiers, 346 tests : services, règles d'affichage, envoi par morceaux, liens, polices | `pnpm --filter @choofcv/mobile test` |
| Console d'administration | 14 tests + parcours navigateur | `pnpm --filter @choofcv/admin test` |
| Qualité | types, lint, format, licences, secrets | `pnpm check` |

Les tests d'intégration couvrent notamment : inscription et vérification, connexion et récupération,
profil et sections, CV vidéo (envoi, reprise, traitement, streaming, sous-titres), offres et candidatures, fil
recruteur et favoris, invitations, messagerie (blocage, signalement), Speed Meetings, annonces, matching,
administration et modération, demandes de données, sauvegarde et restauration, migrations (montée, descente,
reprise).

Limites : les tests automatisés ne remplacent pas la recette sur appareil (affichage, son, caméra, réseau réel,
notifications push, arabe de droite à gauche).

## 3. Préparation de la recette métier

| Élément | Exigence |
| --- | --- |
| Environnement | Préproduction séparée (§12.2), données de test seulement — **en attente de l'hébergement (O-001)** |
| Version | Version installable iOS et Android (TestFlight / test interne Play) — **en attente des comptes (L-1)** |
| Appareils | Liste de [APPAREILS-COMPATIBLES.md](APPAREILS-COMPATIBLES.md) |
| Comptes de test | 2 candidats, 2 recruteurs (une entreprise vérifiée, une non vérifiée), 1 administrateur, 1 modérateur |
| Langues | Chaque parcours en français ; parcours 1, 2, 3 et 5 aussi en arabe |
| Réseau | Wi-Fi, puis 4G ou 3G pour les parcours vidéo |
| Envois réels | E-mail (attesté) ; SMS (Twilio, en attente) ; notifications push (en attente des comptes) |

## 4. Parcours critiques (§15)

Pour chaque parcours : exécuter les étapes, noter **OK / KO**, et ouvrir une fiche d'anomalie pour chaque écart.

### P1 — Inscription

Critère CDC : *le code est vérifié, le rôle est correct et les consentements sont enregistrés.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Choisir « Candidat », saisir une adresse e-mail et un mot de passe | Étapes suivantes accessibles ; mot de passe contrôlé |
| 2 | Ouvrir et accepter les trois documents (conditions, confidentialité, traitement des données) | Inscription impossible sans les trois |
| 3 | Valider | Code reçu par e-mail (ou SMS pour un numéro) |
| 4 | Saisir un code faux, puis le bon | Faux : refusé ; bon : compte actif, espace candidat ouvert |
| 5 | Refaire avec « Recruteur » | Espace recruteur ouvert |
| 6 | Ouvrir l'application par un lien `choofcv://inscription?source=test-recette` puis s'inscrire | Inscription comptée pour la source « test-recette » (console, tableau de bord) |
| 7 | Console : vérifier l'utilisateur | Rôle correct, consentements enregistrés avec la version affichée |

### P2 — CV vidéo

Critère CDC : *le candidat enregistre ou importe, prévisualise, publie et retrouve sa vidéo.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Lire le guide, enregistrer une vidéo verticale de 30 à 90 s | Aperçu avec durée, possibilité de recommencer |
| 2 | Importer une vidéo depuis la galerie | Contrôle de durée et de format ; message clair si refus |
| 3 | Envoyer ; couper le Wi-Fi pendant l'envoi, puis le rétablir | Avancement en % ; reprise à l'endroit atteint |
| 4 | Fermer l'application pendant un envoi, la rouvrir | « Envoi interrompu retrouvé » ; reprise sans renvoyer ce qui est arrivé |
| 5 | Attendre le traitement | Statut « En traitement » puis brouillon prêt ; miniature générée |
| 6 | Ajouter titre, compétences, catégorie, sous-titres ; publier | Statut « Publiée » |
| 7 | Fermer et rouvrir l'application | Vidéo retrouvée, lecture fluide (qualité adaptée au réseau) |

### P3 — Fil recruteur

Critère CDC : *les vidéos autorisées se chargent, les filtres agissent et les favoris persistent.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Ouvrir le fil (recruteur d'une entreprise vérifiée) | Vidéos plein écran, défilement vertical, son, pause |
| 2 | Vérifier les informations affichées | Métier, ville, compétences, disponibilité, expérience |
| 3 | Masquer son profil côté candidat, recharger le fil | Le profil masqué n'apparaît plus |
| 4 | Appliquer des filtres (métier, ville, expérience, disponibilité, contrat, langue, formation) | Résultats filtrés |
| 5 | Ajouter un favori, fermer et rouvrir | Favori conservé |
| 6 | Ignorer un profil ; signaler un profil | Profil non reproposé ; signalement visible dans la console |

### P4 — Offre

Critère CDC : *le recruteur crée, publie, modifie, suspend et clôture une offre.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Créer une offre avec critères obligatoires et souhaités ; publier | Offre visible par les candidats |
| 2 | Modifier ; dupliquer | Modifications visibles ; copie en brouillon |
| 3 | Mettre en pause, reprendre ; clôturer | Pause : invisible ; clôture : plus de candidature possible |
| 4 | Entreprise non vérifiée : publier au-delà du plafond | Refus avec message clair (plafond O-038 à confirmer) |

### P5 — Candidature

Critère CDC : *le candidat postule et les deux parties voient le bon statut.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Candidat : rechercher une offre, l'enregistrer, postuler avec son CV vidéo | Candidature « Envoyée » |
| 2 | Recruteur : ouvrir la candidature | Candidat : statut « Consultée » |
| 3 | Recruteur : présélectionner, inviter à un entretien, ajouter une note interne | Candidat : statut et invitation visibles ; note invisible pour lui |
| 4 | Recruteur : exporter la liste des candidatures | Fichier lisible (tableur) |
| 5 | Candidat : retirer une autre candidature | Statut « Retirée » des deux côtés |

### P6 — Messagerie

Critère CDC : *les utilisateurs autorisés échangent et peuvent bloquer ou signaler.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Après candidature ou invitation, échanger des messages et une pièce jointe (≤ 5 Mo) | Messages reçus des deux côtés ; notification |
| 2 | Sans candidature ni invitation, tenter d'écrire | Impossible |
| 3 | Signaler un message ; bloquer le contact | Signalement dans la console ; plus d'échange possible |

### P7 — Speed Meeting

Critère CDC : *l'entreprise crée un événement urgent, cible les candidats, envoie les notifications, gère les
créneaux et enregistre les décisions.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Créer un Speed Meeting (poste, mode, date, durée des entretiens, places, critères) | Annonce visible dans le fil et l'espace entreprise |
| 2 | Notification urgente aux candidats correspondants | Reçue par les candidats ciblés (push : en attente des comptes) |
| 3 | Candidat : s'inscrire ; liste d'attente quand c'est complet ; se désinscrire | États corrects |
| 4 | Rappels avant l'ouverture et avant le créneau | Rappels reçus |
| 5 | Jour J : salle d'attente, ordre de passage, absence | Ordre affiché ; absence enregistrée |
| 6 | Entretien vidéo court | **En attente du fournisseur vidéo en direct** (lien de visioconférence externe en attendant) |
| 7 | Enregistrer les décisions ; tableau de bord de l'entreprise | Inscrits, présents, entretiens et résultats exacts |

### P8 — Annonce sponsorisée

Critère CDC : *l'entreprise publie une campagne clairement identifiée, ciblée selon les critères autorisés et
mesurable.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Créer une annonce avec image ou vidéo verticale, texte, bouton, date de fin, ciblage (métier, compétences, ville, expérience, disponibilité, contrat) | Aucun critère discriminatoire proposé |
| 2 | Publier | Mention « Sponsorisé » visible ; affichée seulement aux candidats ciblés |
| 3 | Candidat : voir, cliquer | Résultats : affichages, vues, clics, inscriptions, candidatures |

### P9 — Administration

Critère CDC : *l'administrateur traite une vidéo, une entreprise et un signalement.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Refuser une vidéo avec motif | Candidat notifié ; décision au journal |
| 2 | Vérifier une entreprise ; en restreindre une autre | Vérifiée : accès complet ; restreinte : actions sortantes bloquées |
| 3 | Traiter un signalement (preuve figée, décision, motif) | Auteur du signalement informé ; dossier clos |
| 4 | Suspendre puis réactiver un utilisateur | Suspendu : déconnecté aussitôt ; réactivé : connexion possible |
| 5 | Tableau de bord | Indicateurs cohérents avec les actions de la recette |

### P10 — Suppression

Critère CDC : *l'utilisateur demande la suppression et le traitement est traçable.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Paramètres → Mes données → recevoir une copie | Fichier d'export reçu |
| 2 | Demander la suppression du compte | Compte inactif et invisible aussitôt ; demande visible dans la console |
| 3 | Console : effacement définitif (selon O-014) | Données et fichiers effacés, ou refus motivé si des preuves doivent être revues |

### P11 — Sauvegarde

Critère CDC : *une restauration de test est démontrée avant mise en production.*

| # | Étape | Résultat attendu |
| --- | --- | --- |
| 1 | Sauvegarde base + fichiers sur la préproduction | Manifeste avec empreintes et nombre de lignes |
| 2 | Restauration dans une nouvelle base, contrôle | Toutes les tables et tous les fichiers conformes |

Procédure : [BACKUP-RESTORE.md](BACKUP-RESTORE.md). Déjà démontré le 10/10/2026 sur l'environnement de
développement ; **à refaire sur la préproduction**.

### Contrôles transverses

| Contrôle | Attendu |
| --- | --- |
| Arabe | Textes en arabe, affichage de droite à gauche, polices arabes (IBM Plex Sans Arabic) |
| Délais (§12.2) | Écrans courants en moins de 2 s sur réseau moyen (chronomètre sur l'appareil ; tableau de bord : part des requêtes au-delà de 2 s) |
| Coupure réseau | Message clair, aucune perte de saisie ni doublon |
| Sécurité | Un candidat ne voit jamais les coordonnées ni les données d'un autre ; liens de fichiers expirés refusés |
| Accessibilité | Taille de texte agrandie lisible ; boutons d'au moins 44 points |

## 5. Niveaux d'anomalie (§15.1)

| Niveau | Définition | Condition de réception |
| --- | --- | --- |
| **Bloquante** | Empêche un parcours critique, risque de perte de données ou de sécurité | Aucune ouverte |
| **Majeure** | Fonction importante incorrecte sans solution acceptable | Aucune ouverte au lancement |
| **Mineure** | Défaut limité n'empêchant pas l'usage | Planifiée et acceptée par écrit |
| **Cosmétique** | Écart visuel sans impact fonctionnel | Peut être reportée d'un commun accord |

## 6. Fiche d'anomalie

```
Anomalie n° ……        Parcours / étape : P… / …        Niveau : bloquante / majeure / mineure / cosmétique
Appareil et système : ……        Langue : FR / AR        Réseau : Wi-Fi / 4G / 3G
Version de l'application : ……        Date : ……        Signalée par : ……
Étapes pour reproduire : ……
Résultat obtenu : ……        Résultat attendu : ……
Capture ou vidéo : ……
Correction (version, date) : ……        Vérifiée par : ……        Statut : ouverte / corrigée / acceptée par écrit
```

La **liste des anomalies** (corrigées ou acceptées) est tenue dans un tableau partagé avec Choof CV (§17.1) et jointe
au procès-verbal.

## 7. Modèle de procès-verbal de recette

```
PROCÈS-VERBAL DE RECETTE — CHOOF CV

Version recettée : application iOS …… / Android …… / API …… / console ……
Environnement : préproduction ……        Période de recette : du …… au ……
Appareils : ……

Résultat par parcours (§15) :
  P1 Inscription ……   P2 CV vidéo ……   P3 Fil recruteur ……   P4 Offre ……   P5 Candidature ……
  P6 Messagerie ……   P7 Speed Meeting ……   P8 Annonce sponsorisée ……   P9 Administration ……
  P10 Suppression ……   P11 Sauvegarde ……

Anomalies ouvertes : bloquantes …… (doit être 0) / majeures …… (doit être 0) /
                     mineures …… (liste acceptée par écrit, jointe) / cosmétiques ……
Livrables remis (§16) : maquettes / code et historique / applications / console / API et base /
                        documentation / plan de tests et résultats / comptes et accès / formation

Décision : □ recette prononcée   □ recette prononcée avec réserves (liste jointe)   □ recette refusée

Pour Choof CV : Hiba Ghiati, fondatrice        Date : ……        Signature : ……
Pour le prestataire : ……                       Date : ……        Signature : ……
```

La garantie corrective (au moins 60 jours, §19) court à partir de la date de ce procès-verbal.
