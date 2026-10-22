# CHOOF CV — Documentation fonctionnelle

Référence : CDC v1.0, §16 « Documentation fonctionnelle ». Version du 12/10/2026. Décrit ce que fait l'application
aujourd'hui, espace par espace, avec les règles métier principales. L'état de chaque exigence est suivi dans
[DELIVERY-CHECKLIST.md](DELIVERY-CHECKLIST.md) ; les points en attente sont signalés « **En attente** ».

## 1. Principes

- Application mobile iOS et Android, vidéo verticale plein écran, exclusivement professionnelle (§1, §5).
- Deux univers séparés : **candidat** et **entreprise** ; une **console web** pour Choof CV.
- Français et arabe (affichage de droite à gauche), choisis dans l'application.
- Les compétences, l'expérience et les critères objectifs restent toujours visibles ; aucune donnée sensible
  (sexe, apparence, origine, religion…) n'entre dans le matching (§8).
- L'utilisateur contrôle la visibilité de son profil, ses coordonnées et ses notifications.

## 2. Compte

| Fonction | Règles |
| --- | --- |
| Inscription | Par e-mail ou numéro de téléphone ; rôle candidat ou recruteur ; mot de passe contrôlé ; lecture et acceptation obligatoires des conditions, de la politique de confidentialité et du consentement au traitement des données, enregistrées avec la version lue |
| Vérification | Code à 6 chiffres envoyé par e-mail (envoi réel attesté) ou SMS (**En attente** du compte Twilio) ; tentatives et renvois limités |
| Origine | Plateforme et source du lien d'inscription (`choofcv://inscription?source=…`) enregistrées pour les statistiques (§14) |
| Connexion | Tentatives limitées, verrouillage temporaire ; sessions révocables |
| Mot de passe oublié | Code de récupération ; nouveau mot de passe ; toutes les sessions révoquées |
| Langue | Français ou arabe ; anglais prévu plus tard |
| Paramètres | Notifications sur le téléphone par catégorie ; « Mes données » : copie des données, demande de suppression |
| Suppression | Compte inactif et invisible aussitôt ; effacement définitif par l'administration selon la politique de conservation (O-014) |

## 3. Espace candidat

### 3.1 Profil (§6.2)

Identité (prénom, nom, photo facultative, ville, zone de mobilité), titre professionnel, expériences, formations,
certifications, compétences (liste ou proposition contrôlée par l'administration), langues et niveaux,
disponibilité (immédiate ou date ; temps plein, partiel, stage, mission), CV PDF facultatif.

**Visibilité** : visible, masqué, ou visible uniquement après candidature. Un indicateur de complétion guide le
candidat ; le profil se complète progressivement.

### 3.2 CV vidéo (§6.3)

| Étape | Fonctionnement |
| --- | --- |
| Guide | Conseils à l'écran : présentation, expérience, compétences, disponibilité, motivation |
| Enregistrer ou importer | Caméra de l'application ou galerie ; format vertical ; durée contrôlée (réglée par l'administration, 30 à 90 s recommandés) |
| Aperçu | Lecture avant envoi ; « recommencer » |
| Envoi | Par morceaux, avec avancement en % ; reprise après coupure réseau **et après fermeture de l'application** (24 h) |
| Traitement | Compression, contrôle du format, miniature, streaming adaptatif 360p/540p/720p, en arrière-plan |
| Informations | Titre, compétences, catégorie métier |
| Sous-titres | Saisie manuelle ou correction, en français ou en arabe ; affichés sur la vidéo (sous-titres automatiques : évolution) |
| Statuts | Brouillon, en traitement, publié, refusé (avec motif), archivé |
| Fil public (D-067) | **Au choix du candidat** (case non cochée par défaut, proposée après la publication) : la vidéo apparaît dans le fil visible sans compte, avec le prénom, le titre, le métier, la ville, la disponibilité et les compétences de la vidéo ; jamais le nom de famille, la photo, les coordonnées ni le CV PDF. Retrait à tout moment, immédiat ; retiré aussi quand la vidéo est remplacée |

### 3.3 Offres et candidatures (§6.4)

- Fil d'offres recommandées (matching) et recherche par mot-clé, métier, ville, contrat et expérience.
- Fiche offre : entreprise, missions, critères, lieu, contrat, date limite ; espace de l'entreprise.
- Enregistrer une offre ; postuler avec le profil, le CV vidéo choisi et le CV PDF éventuel.
- Suivi : envoyée, consultée, présélectionnée, entretien, retenue, refusée, retirée ; retrait possible.
- Invitations reçues (postuler, entretien, demande d'information) : accepter ou refuser.

### 3.4 Accueil sans compte : fil public (D-067)

Sans compte, l'application s'ouvre sur le fil public : les CV vidéo partagés publiquement défilent en plein écran,
une vidéo par geste vertical (format TikTok, §5). Le visiteur peut regarder, mettre en pause, activer le son, lire
les sous-titres et changer de langue. Signaler, enregistrer, contacter ou voir le profil complet demandent un
compte (recruteur vérifié pour les actions de recrutement). Une vidéo disparaît du fil dès que le candidat retire le
partage, masque son profil, ou que son compte est suspendu, ou que la modération la retire.

> Ajout au périmètre du CDC demandé par Choof CV le 08/10/2026 : mise en ligne après l'accord écrit de Hiba et sa
> mention dans la politique de confidentialité.

## 4. Espace entreprise

### 4.1 Compte et fiche (§7.1)

Représentant (nom, fonction, téléphone, e-mail professionnel) ; fiche entreprise (raison sociale, logo, secteur,
ville, taille, description, site, réseaux). **Vérification par l'administration** avant l'accès complet ; avant
vérification, nombre d'offres ouvertes plafonné (paramètre, O-038). Plusieurs collaborateurs : évolution.

### 4.2 Fil de découverte (§7.2)

Défilement vertical des CV vidéo : lecture, pause, son, qualité adaptée au réseau, sous-titres, préchargement de
la vidéo suivante. Affichage du métier, de la ville, des compétences, de la disponibilité et de l'expérience.
Actions : enregistrer en favori, ignorer, signaler, inviter à postuler ou à un entretien, envoyer un message selon
les droits. Les profils déjà vus ou ignorés ne sont pas reproposés excessivement ; la visibilité choisie par le
candidat est toujours respectée. « Partager dans l'équipe » : partage d'un profil avec un collègue de l'entreprise, avec un mot (écran Équipe : membres, invitations par e-mail, profils partagés reçus et envoyés).

### 4.3 Recherche et filtres (§7.3)

Métier, secteur, compétences, mots-clés ; ville, région, mobilité, télétravail ; expérience et niveau de
responsabilité ; disponibilité ; contrat ; langues ; formation. Tri par pertinence sans masquer les autres profils.

### 4.4 Offres et candidatures (§7.4)

Créer, modifier, dupliquer, mettre en pause, clôturer ; critères obligatoires et souhaités. Candidatures par offre,
changement de statut, **notes internes** invisibles du candidat, **export** en fichier tableur, invitations à un
entretien ou demande d'information.

### 4.5 Espace entreprise, annonces et publicité (§7.5)

Espace public de l'entreprise : présentation, offres actives, annonces, événements. **Annonces professionnelles**
(recrutement, ouverture de poste, journée de recrutement, Speed Meeting, marque employeur, événement emploi) avec
vidéo verticale ou image, texte court, bouton d'action et date de fin ; mention « Sponsorisé » ; ciblage par
métier, compétences, ville, expérience, disponibilité et contrat (aucun critère discriminatoire). Résultats :
affichages, vues, clics, inscriptions, candidatures (coût : si une facturation est activée, évolution).

### 4.6 Speed Meeting et recrutement urgent (§9.4)

| Fonction | Fonctionnement |
| --- | --- |
| Création | Poste, ville, présentiel ou distance, date, horaires, durée des entretiens, places, critères ; public, sur inscription ou sur invitation |
| Diffusion | Fil professionnel et espace de l'entreprise |
| Notification urgente | Aux candidats correspondant aux critères, avec réglage de portée et respect de leurs préférences |
| Inscription | Éligibilité, confirmation, liste d'attente, désinscription |
| Rappels | Avant l'ouverture et avant le créneau du candidat |
| Déroulement | Salle d'attente, ordre de passage, absences ; entretien par lien de visioconférence. Vidéo intégrée en direct : **En attente** du fournisseur (O-004) |
| Décision | Présélection, entretien complémentaire, retenu, refusé, à revoir |
| Suivi | Tableau de bord : inscrits, présents, entretiens, résultats |

### 4.7 Directs : événements emploi et pitchs (§9.3)

| Fonction | Fonctionnement |
| --- | --- |
| Événement emploi | Programmé et présenté par une entreprise **vérifiée** ; visible des candidats (hors blocage) |
| Pitch candidat | Programmé et présenté par un candidat ; visible des **seules entreprises vérifiées** |
| Déroulement | Démarrage par le présentateur (15 minutes avant l'heure au plus tôt) ; vidéo du présentateur pour le public ; fin du direct |
| Questions | Le public écrit pendant le direct (une question toutes les 3 secondes au plus) ; le présentateur masque un message ou exclut son auteur |
| Protection | Aucun enregistrement vidéo ; chat conservé pour les signalements ; signalement d'un direct ; retrait par la modération |

## 5. Matching (§8)

Score explicable : compétences 30 %, métier et secteur 20 %, localisation et mobilité 15 %, expérience 15 %,
disponibilité 10 %, langues et formation 10 % (pondérations administrables, versionnées). Les raisons principales
de chaque score sont conservées pour l'explication et l'audit. Aucune donnée sensible n'est utilisée.

Où le score sert (demande de Choof CV du 16/10/2026, D-069) — jamais de classement par vues ni popularité :

| Écran | Classement |
|---|---|
| Fil vidéo du recruteur | Par défaut, **meilleures correspondances** : chaque candidat comparé à toutes les offres ouvertes de l'entreprise (20 plus récentes), « Proposé pour : *offre* », score et raisons ; ou pertinence pour une offre choisie ; ou « Récents ». Sans offre ouverte : classement selon le **profil de l'entreprise** (secteur, ville, métier et compétences de ses offres passées), « Proposé selon le profil de votre entreprise ». Filtres du fil applicables ; aucun profil visible masqué |
| Fil des offres du candidat | « Pour vous » par défaut : offres classées par score, raisons sur chaque carte ; filtre de compatibilité minimale (toutes, ≥ 50 %, ≥ 70 %) |
| Speed Meetings du candidat | « Recommandés pour vous » : les Speed Meetings qui lui sont ouverts, du plus compatible au moins compatible (métier, compétences, ville, expérience, disponibilité), avec l'explication |
| Notification du recruteur | **« Nouveaux talents pour vous »** (demande de Choof CV du 21/10/2026, D-074) : les CV vidéo publiés depuis la dernière notification et compatibles à 50 % ou plus avec les offres ouvertes de l'entreprise (sans offre ouverte : avec son profil) sont annoncés dans l'application et en push (« 3 nouveaux talents correspondent à votre entreprise », offre du plus pertinent). Chaque lundi à 9 h (heure du Maroc) par défaut, ou chaque jour, ou jamais : réglage dans « Paramètres ». Toucher la notification ouvre le fil des talents, déjà classé par meilleure correspondance. Profils ignorés, masqués ou bloqués jamais comptés ; aucune notification sans nouveau talent compatible |

## 6. Messagerie et notifications (§9)

- **Conversation** ouverte après une candidature ou une invitation (dans les deux sens) ; texte, pièces jointes
  (5 Mo au plus), messages système lors des changements de statut.
- **Protection** : blocage, signalement (preuve figée), archivage, limites anti-spam réglables.
- **Notifications** dans l'application : message, candidature consultée, invitation, changement de statut,
  modération. **Push** sur le téléphone par catégorie (messages, invitations, Speed Meetings) : préparé, **envoi
  réel En attente** des comptes Apple et Google. **E-mail / SMS** : vérification, sécurité, récupération.
- **Entretien vidéo privé** hors Speed Meeting : **En attente** (A2, fournisseur vidéo).

## 7. Administration (§10)

Console web : tableau de bord, utilisateurs, entreprises, modération vidéo, signalements, offres, annonces,
Speed Meetings, compétences proposées, demandes de données, référentiels, contenus (FAQ, règles, aide, textes
légaux versionnés, bannières, communications), paramètres (durée vidéo, limites, versions minimales,
pondérations). Détail : [GUIDE-ADMINISTRATION.md](GUIDE-ADMINISTRATION.md).

## 8. Sécurité et données (§11)

Mots de passe hachés, tentatives limitées, rôles séparés (candidat, recruteur, modérateur, administrateur),
communications chiffrées (HTTPS en production), fichiers privés servis par liens signés valables 1 h, journal des
décisions sensibles, sauvegardes base + fichiers vérifiées et restauration démontrée, consentements versionnés,
export et suppression des données. Procédures : [PROCEDURES-EXPLOITATION.md](PROCEDURES-EXPLOITATION.md).

## 9. Mesure (§12.1, §14)

Événements pseudonymisés (jamais l'identifiant du compte), erreurs de l'API et de l'application, délais des
requêtes, disponibilité observée, taux d'échec vidéo ; indicateurs d'acquisition, d'activation, d'engagement, de
recrutement, de qualité et techniques dans la console.

## 10. Hors périmètre actuel (évolutions, §4)

Comptes multi-utilisateurs des grandes entreprises, matching par intelligence artificielle, abonnements et
facturation, recommandations prédictives, badges, multilingue étendu, analyse vidéo, sous-titres automatiques,
formats publicitaires avancés. Espace recruteur web : à arbitrer (A5).
