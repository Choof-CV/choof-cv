# CHOOF CV — Guide de la console d'administration

Support de la **formation de prise en main de l'administration** (CDC v1.0, §16) ; fonctions du §10. Version du
12/10/2026. Public : administrateurs et modérateurs de Choof CV.

## 1. Accès

- **Adresse** : la console est une page web (ordinateur, tablette ou téléphone). Adresse de production : **à
  définir avec l'hébergement** (O-001). En local : `pnpm --filter @choofcv/admin dev`.
- **Comptes** : créés uniquement par le responsable technique, en ligne de commande (jamais depuis l'application) :
  `node db/staff.ts create --role ADMIN|MODERATOR --email <adresse> --password-file <fichier>` (mot de passe de 12
  caractères au moins, lu dans un fichier, jamais affiché). Liste : `node db/staff.ts list`.
- **Rôles** :

| Rôle | Accès |
| --- | --- |
| **Administrateur** (ADMIN) | Toute la console |
| **Modérateur** (MODERATOR) | Tableau de bord, modération vidéo, signalements, offres, annonces professionnelles, compétences proposées |

Chaque action est contrôlée par le serveur : un modérateur ne peut pas exécuter une action d'administrateur, même
par un lien direct. Les comptes du personnel ne peuvent pas se connecter à l'application mobile.

- **Sécurité** : ne partagez jamais votre compte ; déconnectez-vous sur un ordinateur partagé ; signalez tout
  doute au responsable des incidents ([PROCEDURES-EXPLOITATION.md](PROCEDURES-EXPLOITATION.md)).

## 2. Menu de la console

| Menu | À quoi il sert |
| --- | --- |
| Tableau de bord | Indicateurs de pilotage (§14) |
| Utilisateurs | Rechercher, consulter, suspendre, réactiver |
| Entreprises | Vérifier, refuser, restreindre |
| Modération vidéo | File des CV vidéo à contrôler |
| Signalements | Traiter les signalements des utilisateurs |
| Offres | Consulter et retirer des offres |
| Annonces professionnelles | Consulter les annonces et publicités des entreprises |
| Événements signalés | Speed Meetings signalés ou à retirer |
| Directs | Événements emploi et pitchs en direct : signalements ouverts, retrait motivé |
| Compétences proposées | Valider ou refuser les compétences saisies par les candidats |
| Demandes de données | Exports et suppressions de comptes |
| Référentiels | Métiers, secteurs, villes, compétences, contrats, langues… |
| Contenus | FAQ, règles, aide, textes légaux, bannières, communications |
| Paramètres | Durée vidéo, limites, versions minimales, pondérations du matching |
| Personnel et sécurité | Compte connecté, droits |

Chaque liste se filtre (recherche, état) et s'ouvre sur un dossier détaillé. Toute décision demande un **motif**,
conservé dans le journal des décisions.

## 3. Tâches courantes

### 3.1 Modérer une vidéo (§6.3, §10)

1. **Modération vidéo**, file « pending » (vidéos à contrôler ; la modération se fait après publication, A7).
2. Ouvrir la vidéo : lecture, titre, compétences, sous-titres, signalements ouverts.
3. **Approuver**, ou **Refuser et retirer du fil** avec un motif. Le candidat est notifié du refus et peut envoyer
   une nouvelle vidéo.
4. **Fil public sans compte** (D-067) : **Retirer du fil public** avec un motif (la vidéo reste visible des
   recruteurs ; le candidat est notifié et ne peut plus la partager publiquement). **Lever le retrait du fil public**
   rend le choix au candidat : la vidéo n'y revient jamais d'office. Le tableau de bord compte les vidéos partagées
   publiquement et celles retirées du fil public.

### 3.2 Vérifier une entreprise (§7.1)

1. **Entreprises**, filtre « Vérification ».
2. Contrôler la fiche (raison sociale, secteur, ville, site, représentant).
3. **Vérifier** : accès complet (coordonnées selon A12, publication sans plafond). **Refuser** : motif obligatoire.
   **Restreindre** (fraude, abus) : l'entreprise ne peut plus publier, inviter ni écrire.

### 3.3 Traiter un signalement (§9.1, §10)

1. **Signalements**, filtre « open », trier par urgence.
2. **Prendre en charge** le dossier ; consulter la **preuve figée** (elle ne peut pas être modifiée).
3. Agir sur l'objet si nécessaire (refuser la vidéo, retirer l'offre, suspendre le compte, restreindre
   l'entreprise).
4. **Clore avec décision** ou **Classer sans suite**, avec un motif. L'auteur du signalement est informé.

Procédure complète : [PROCEDURES-EXPLOITATION.md](PROCEDURES-EXPLOITATION.md), §2.

### 3.4 Gérer un utilisateur

- **Suspendre** : le compte est déconnecté aussitôt sur tous ses appareils et ne peut plus se connecter.
- **Réactiver** : le compte retrouve son accès.
- L'historique du compte (décisions, signalements) est visible dans son dossier.

### 3.5 Retirer une offre ou un Speed Meeting

**Offres** → **Retirer l'offre** (motif obligatoire) : l'offre disparaît et ne peut pas être republiée.
**Événements signalés** → retrait du Speed Meeting, avec motif.

### 3.6 Compétences proposées (§6.2)

Un candidat peut proposer une compétence absente de la liste. **Approuver** en la rattachant à une compétence
existante, ou en créant une nouvelle compétence (code, libellé français, libellé arabe approuvé) ; ou **Refuser**.
Le candidat est notifié.

### 3.7 Demandes de données (§11)

- **Exports** : déjà remis à l'utilisateur par l'application ; la ligne sert de trace.
- **Suppressions** : le compte est déjà inactif et invisible. **Annuler la demande** si l'utilisateur le demande ;
  **Effacer définitivement** quand les règles de conservation le permettent (O-014), en recopiant l'identifiant de
  la demande pour confirmer. L'opération est refusée si des preuves doivent être revues.

## 4. Configuration

### 4.1 Référentiels (§10)

Régions, villes (avec coordonnées), secteurs, métiers (avec familles et synonymes), compétences, contrats, langues,
niveaux de formation, domaines de formation, niveaux de responsabilité.

- **Code stable** : choisi à la création, jamais modifié (les données s'y rattachent).
- **Libellé français** obligatoire ; **libellé arabe approuvé** (relu, O-015).
- **Désactiver** plutôt que supprimer : un élément désactivé n'est plus proposé, les données existantes restent
  valides.

**Importer un fichier** (bouton « Importer un fichier », un référentiel à la fois, 500 lignes au plus) :

1. **Télécharger le modèle** du référentiel choisi et le remplir dans Excel : une ligne par valeur, colonnes
   `code`, `libelle_fr`, `libelle_ar`, `ordre`, `actif` (oui / non), plus `code_region`, `latitude`, `longitude`
   (villes), `code_famille` (métiers ; vide pour une famille), `synonymes_fr`, `synonymes_ar` (métiers et
   compétences, séparés par « | »), `etat` (compétences).
2. Enregistrer sous **« CSV UTF-8 »**, puis choisir le fichier : il est **vérifié sans rien enregistrer** (valeurs à
   créer, à modifier, inchangées, erreurs avec le numéro de ligne d'Excel).
3. **Importer** : tout ou rien. Un code absent crée la valeur, un code existant la met à jour ; la famille d'un
   métier existant ne change jamais. Ordre conseillé : régions, puis villes ; familles et métiers peuvent être dans le
   même fichier. Chaque création et modification est journalisée.

### 4.2 Contenus (§10)

- **FAQ, règles, aide, pages légales** : chaque publication crée une **version** horodatée et figée ; les
  consentements des utilisateurs sont liés à la version qu'ils ont lue. Les textes légaux doivent être **fournis et
  validés par Choof CV** avec un avis juridique (G-11) : aucun texte n'est rédigé par le développeur.
- **Bannières** : messages affichés dans l'application, par langue, avec date de début et de fin, pour tous,
  les candidats ou les recruteurs.
- **Envoyer une communication** : notification dans l'application (et sur le téléphone si « push » est coché).

### 4.3 Paramètres (§10)

| Paramètre | Effet |
| --- | --- |
| Durée minimale et maximale du CV vidéo | Contrôlée à l'enregistrement, à l'import et par le serveur (recommandation CDC : 30 à 90 s) |
| Limites de la messagerie | Messages par minute, messages sans réponse, nouvelles conversations par jour, signalements par jour (anti-spam) |
| Plafond d'offres d'une entreprise non vérifiée | Nombre d'offres ouvertes avant vérification (O-038 à confirmer) |
| Limite d'invitations par jour | Par recruteur |
| Versions minimales iOS et Android | En dessous, l'application demande une mise à jour |
| Pondérations du matching (§8) | Compétences, métier, localisation, expérience, disponibilité, langues et formation ; chaque changement crée une version, avec historique |

Chaque modification demande un **motif** et est journalisée. Changer une pondération modifie l'ordre des
recommandations : tester d'abord sur quelques profils.

## 5. Tableau de bord (§14)

| Bloc | Indicateurs |
| --- | --- |
| Synthèse | Inscriptions sur 30 jours, taux de vérification, CV publiés, offres publiées, candidatures |
| Origine des inscriptions | Par plateforme (iPhone, Android) et par **source de lien** (ex. `choofcv://inscription?source=salon-casablanca`) |
| Activation | Profils complétés, premières vidéos, premières candidatures, entreprises vérifiées, premières offres, premiers favoris |
| Recrutement | Candidatures consultées, présélections, entretiens, recrutements (statut « retenu »), décisions des Speed Meetings |
| Engagement | Vues de vidéos, recherches, favoris, messages, comptes actifs et revenus d'une semaine sur l'autre |
| Modération | Signalements par état, délai moyen de traitement, vidéos refusées, comptes suspendus, suppressions en attente |
| Technique | Erreurs de l'API et de l'application, échecs vidéo, délais (médiane, 95 %, part au-delà de 2 s), disponibilité observée, opérations les plus lentes |

**Créer un lien de source** pour une campagne (salon, école, partenaire, publicité) : utiliser
`choofcv://inscription?source=<code>` (code en minuscules, chiffres, « - » ou « _ », 40 caractères au plus). Le
**coût par inscription** se calcule hors de la console : dépense de la campagne ÷ inscriptions de sa source.

## 6. Bonnes pratiques

- Toujours écrire un motif clair et factuel : il peut être montré à l'utilisateur et sert de preuve.
- Ne jamais juger sur l'apparence (§5, §8) : seuls le contenu professionnel et les règles comptent.
- Ne jamais copier de données personnelles hors de la console.
- En cas de doute (contenu illégal, menace, fuite) : appliquer [PROCEDURES-EXPLOITATION.md](PROCEDURES-EXPLOITATION.md).

## 7. Exercices de la formation

1. Se connecter, parcourir le tableau de bord, expliquer trois indicateurs.
2. Refuser une vidéo de test avec motif, vérifier la notification sur le téléphone du candidat.
3. Vérifier une entreprise de test ; en restreindre une autre et constater le blocage.
4. Traiter un signalement de bout en bout.
5. Ajouter une ville et une compétence avec libellés français et arabe ; désactiver une compétence.
6. Publier une page d'aide ; créer une bannière ; envoyer une communication de test.
7. Modifier la durée maximale de la vidéo puis la remettre, avec motif.
8. Suspendre puis réactiver un compte de test.
