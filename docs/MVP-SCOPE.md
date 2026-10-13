# CHOOF CV — Périmètre MVP

| Élément | Valeur |
|---|---|
| **Version** | **0.2** |
| **Source fonctionnelle** | **CDC Choof CV v1.0 du 18/09/2026** |
| **Statut** | **Cadrage technique — non définitif** |
| Date | 23 septembre 2026 |
| Source utilisée | `Cahier_des_charges_Choof_CV (1).docx` (hors dépôt, non modifié) — voir [PROJECT-TECHNICAL-FRAMING.md](PROJECT-TECHNICAL-FRAMING.md) |
| Autorité | Ce document est la **source autoritaire des arbitrages de périmètre A1–A14**. Les autres documents y renvoient. |

> **Règles.**
> 1. Le classement suit le tableau du CDC §4 (« MVP obligatoire » / « Évolution après validation ») et les mentions explicites du CDC. Un classement non explicite est marqué **ambiguïté CDC** et renvoyé à un arbitrage.
> 2. Une fonctionnalité **post-MVP** n'est ni développée ni préparée par des champs ou tables « pour plus tard ».
> 3. Une fonctionnalité **MVP conditionnelle** n'est développée qu'après validation écrite de l'arbitrage correspondant (CDC §17.1).
> 4. Une **proposition** du cadrage n'est jamais présentée comme une exigence du CDC.

**Légende :** **MVP** = MVP obligatoire selon le CDC · **COND (Ax)** = MVP conditionnel à l'arbitrage Ax · **POST** = post-MVP selon le CDC · **AMB (Ax)** = ambiguïté CDC, voir arbitrage Ax · **PROPOSÉ** = ajout du cadrage non exigé par le CDC.

---

## 1. Blocs MVP du CDC §4

| Bloc CDC §4 « MVP obligatoire » | Correspondance « Évolution après validation » (même ligne du tableau §4) |
|---|---|
| Inscription candidat et recruteur | Comptes multi-utilisateurs pour grandes entreprises |
| Profil candidat avec CV vidéo vertical | Matching avancé assisté par intelligence artificielle |
| Profil entreprise et publication d'offres | Abonnements, facturation et options sponsorisées |
| Fil vidéo recruteur, recherche et filtres | Recommandations prédictives et automatisations avancées |
| Candidature, favoris et messagerie | Badges, vérification renforcée et partenaires |
| Speed Meetings et recrutements urgents en direct | Multilingue étendu et déploiement international |
| Notifications et tableau de bord administrateur | Analyse vidéo, recommandations et automatisations avancées |
| Signalement, blocage, modération et statistiques | Formats publicitaires avancés et automatisation des campagnes |

---

## 2. Matrice complète des fonctionnalités du CDC

### 2.1 Candidat — création de compte (§6.1)
| Fonctionnalité | Classement | Remarque |
|---|---|---|
| Inscription par téléphone ou e-mail avec vérification par code | MVP | Mécanisme : O-026 ; mode de connexion : O-008 |
| Acceptation CGU, confidentialité, consentement au traitement | MVP | Enregistrés et versionnés (§15) |
| Choix de langue français / arabe | MVP | §19 « à confirmer » |
| Anglais | POST | « pouvant être ajouté ensuite » ; architecture i18n seulement |
| Choix du statut candidat, complétion progressive | MVP | Un compte = un rôle : A11 |
| Âge minimal | AMB (A10) | Non traité par le CDC |

### 2.2 Profil candidat (§6.2)
| Fonctionnalité | Classement | Remarque |
|---|---|---|
| Identité (prénom, nom, photo facultative, ville, mobilité) | MVP | |
| Titre professionnel, expériences, formations, certifications | MVP | Niveaux de diplôme : référentiel support |
| Compétences (tags + ajout manuel contrôlé) | MVP | Validation admin des ajouts : PROPOSÉ |
| Langues et niveau déclaré | MVP | |
| Disponibilité et types de contrat | MVP | |
| CV PDF facultatif | MVP | |
| « Autres justificatifs uniquement si nécessaires » | AMB (A13) | |
| Confidentialité du profil : visible / masqué / après candidature | MVP | |
| Contrôle de la visibilité des coordonnées | MVP (§5, §7.1) | Défaut et options : A12 |

### 2.3 CV vidéo (§6.3)
| Fonctionnalité | Classement | Remarque |
|---|---|---|
| Enregistrement dans l'app ou import | MVP | |
| Format 9:16, aperçu, recommencer | MVP | Vidéos paysage : O-010 |
| Durée configurable par l'admin (30–90 s recommandé ; max 90 s « à confirmer » §19) | MVP | Durée minimale : O-028 |
| Guide à l'écran | MVP | |
| Titre, compétences, catégorie métier, miniature | MVP | |
| Compression, contrôle du format, traitement en arrière-plan | MVP | |
| Statuts brouillon / en traitement / publié / refusé / archivé | MVP | Statuts techniques additionnels : PROPOSÉ |
| Sous-titres automatiques | POST | « à prévoir en évolution » |
| Saisie ou correction manuelle des sous-titres | AMB (A6) | « souhaitable » |

### 2.4 Recherche d'emploi et candidature (§6.4)
| Fonctionnalité | Classement |
|---|---|
| Fil d'offres recommandé | MVP |
| Recherche par mot-clé, métier, ville, contrat, expérience | MVP |
| Fiche offre (entreprise, missions, critères, lieu, contrat, date limite) | MVP |
| Candidature avec profil, vidéo choisie, CV PDF éventuel | MVP |
| Suivi des statuts (envoyée, consultée, présélectionnée, entretien, retenue, refusée, retirée) | MVP |
| Enregistrer une offre ; retirer une candidature | MVP |

### 2.5 Compte entreprise (§7.1)
| Fonctionnalité | Classement | Remarque |
|---|---|---|
| Création par un représentant (nom, fonction, téléphone, e-mail pro) | MVP | |
| Fiche entreprise (raison sociale, logo, secteur, ville, taille, description, site, réseaux) | MVP | |
| Vérification par l'administrateur avant accès complet aux coordonnées / publication illimitée | MVP | « Manuelle au MVP — à confirmer » (§19) ; identifiant légal : O-023 |
| Gestion de plusieurs collaborateurs et rôles | POST | « à prévoir en évolution » ; §4 |

### 2.6 Fil de découverte des candidats (§7.2)
| Fonctionnalité | Classement | Remarque |
|---|---|---|
| Défilement vertical, lecture, pause, son, profil complet | MVP | |
| Affichage métier, ville, compétences, disponibilité, expérience | MVP | |
| Enregistrer, ignorer, signaler | MVP | |
| Inviter à postuler | MVP | Table `invitations` (type `APPLY`) |
| Envoyer un message selon les droits | MVP | |
| Partager dans l'équipe | AMB (A4) | Dépend du multi-collaborateurs (POST) |
| Anti-répétition, respect de la visibilité | MVP | |

### 2.7 Recherche et filtres recruteur (§7.3)
| Fonctionnalité | Classement |
|---|---|
| Filtres métier, localisation, expérience, disponibilité, contrat, langues, formation | MVP |

### 2.8 Offres et suivi des candidatures (§7.4)
| Fonctionnalité | Classement | Remarque |
|---|---|---|
| Créer, modifier, dupliquer, mettre en pause, clôturer | MVP | |
| Critères obligatoires et souhaités | MVP | |
| Candidatures par offre, évolution des statuts | MVP | |
| Notes internes | MVP | |
| Export des candidatures autorisées « dans un format courant » | MVP | CSV : PROPOSÉ |
| Invitation à un entretien ou demande d'information | MVP | L'invitation est MVP ; la **tenue de l'entretien en vidéo dans l'app** relève de A2 |

### 2.9 Espace entreprise, annonces et publicité (§7.5)
| Fonctionnalité | Classement | Remarque |
|---|---|---|
| Espace identifiable (logo, présentation, secteur, localisation, offres actives) | MVP | Rattaché au bloc « Profil entreprise » (§4) |
| Événements de recrutement dans l'espace (Speed Meetings) | MVP | Diffusion exigée par §9.4 |
| Annonces professionnelles (recrutement, journée, marque employeur, événement emploi) avec vidéo/image, texte, bouton, date de fin | COND (A1) | Non payantes uniquement |
| Statistiques simples (affichages, clics) des annonces | COND (A1) | |
| Contenus sponsorisés, mention « sponsorisé » | POST | « options sponsorisées » (§4) |
| Ciblage publicitaire (métier, compétences, ville…) | POST | Lié aux campagnes ; §4 « formats publicitaires avancés » |
| Résultats de campagne avec coût | POST | « si une facturation est activée » ; facturation §4 |
| Règle : contenus liés à l'emploi uniquement | MVP (règle) | S'applique à tout contenu entreprise |

### 2.10 Matching (§8)
| Fonctionnalité | Classement |
|---|---|
| Score explicable sur critères structurés, pondérations initiales | MVP — Lot 8 (D-056, règles provisoires O-049) |
| Pondérations administrables et testables | MVP — API du Lot 8 (D-056) ; console : D-020 |
| Tri par pertinence sans masquer les autres profils | MVP |
| Recommandations d'offres au candidat | MVP |
| Exclusion des données sensibles | MVP |
| Conservation des raisons pour explication et audit | MVP |
| IA avancée | POST |

### 2.11 Messagerie, notifications, direct (§9)
| Fonctionnalité | Classement | Remarque |
|---|---|---|
| Conversation après candidature, invitation ou action autorisée | MVP | |
| Texte, pièces jointes limitées, messages système | MVP | |
| Blocage, signalement, archivage, anti-spam, conservation des preuves | MVP | |
| Notifications in-app, push, e-mail/SMS selon §9.2 | MVP | |
| Speed Meeting (création, diffusion, notification urgente, invitation, inscription, rappels, salle d'attente, entretien vidéo court, absences, décisions, tableau de bord) | MVP | « Fonction centrale du MVP, chiffrage séparé si nécessaire — à confirmer techniquement » (§19) — Lot 9 (D-057) : livré par l'API et l'application, entretien à distance par lien de visio ; visio intégrée : D-013 / O-004 |
| Recrutement urgent en direct | MVP | Speed Meeting marqué urgent |
| Mode présentiel du Speed Meeting | MVP | |
| **Entretien vidéo privé planifié** (hors Speed Meeting) | **DÉCISION OUVERTE — A2** | Proposition : inclusion |
| Pitchs candidats, événements emploi en direct (un-vers-plusieurs) | AMB (A3) | Proposition : post-MVP |

### 2.12 Administration et modération (§10)
| Module | Classement | Remarque |
|---|---|---|
| Utilisateurs (rechercher, vérifier, suspendre, réactiver, historique) | MVP | |
| Vidéos (file, motif de refus, retrait, journal) | MVP | Moment : A7 (V1 : après publication, D-055) |
| Entreprises (vérification, validation, offres, restrictions) | MVP | |
| Signalements (catégorie, urgence, pièces, traitement, décision, notification) | MVP | |
| Référentiels (métiers, secteurs, villes, compétences, contrats, langues) | MVP | |
| Contenus (FAQ, règles, aide, textes légaux, **bannières et notifications**) | MVP | Communications administratives : bannière, in-app, push |
| Statistiques (comptes, vidéos, offres, candidatures, conversion, modération) | MVP | |
| Paramètres (durée vidéo, limites, pondérations, versions minimales) | MVP | |
| MFA des comptes d'administration | PROPOSÉ | D-017 |

### 2.13 Sécurité et données (§11)
Toutes les exigences du §11 sont **MVP** : accès sécurisé, hachage robuste, vérification, limitation des tentatives, rôles séparés, chiffrement, stockage privé, liens temporaires, journalisation, sauvegardes testées, consentement, conservation, export, suppression, minimisation, conformité 09-08 (et RGPD si utilisateurs européens), procédures incident / contenu abusif / exercice des droits.

### 2.14 Exigences techniques (§12)
| Exigence | Classement | Remarque |
|---|---|---|
| Applications Android et iOS | MVP | |
| Console d'administration responsive | MVP | |
| Espace recruteur web | AMB (A5) | « Recommandé » (§12.1) ; proposition de départ du CDC §19 : « Web responsive et accès mobile — à arbitrer » |
| API documentée, base documentée, vidéo, recherche, notifications, temps réel, mesure | MVP | |
| Performance, reprise d'upload, FR/AR + RTL, tests automatisés, préproduction | MVP | Liste des versions OS : O-009 |
| Propriété et réversibilité (§12.3) | MVP | |

### 2.15 Indicateurs (§14)
| Indicateur | Classement | Remarque |
|---|---|---|
| Inscriptions, taux de vérification | MVP | |
| Origine et coût par inscription | AMB (A14) | Nécessite des données d'acquisition externes |
| Activation candidat / recruteur, engagement, recrutement, qualité, technique | MVP | Via événements pseudonymisés et métriques |

### 2.16 Livrables et organisation (§15–§17)
| Élément | Classement |
|---|---|
| Recette des parcours critiques §15 (hors « Annonce sponsorisée » : A1) | MVP |
| Restauration de test démontrée avant production (§15) | MVP |
| Maquettes, code, apps, API, base, migrations, configuration, documentation, plan de tests (§16) | MVP (livrables) |
| Comptes et accès remis à Hiba Ghiati (§16) | MVP (livrable) |
| Formation de prise en main de l'administration (§16) | MVP (livrable) |
| Procédure de reprise par un tiers (§12.3) | MVP (livrable) |
| Période de garantie corrective (§16, §19 « au moins 60 jours — à négocier ») | Contractuel, hors développement |

### 2.17 Publics (§3)
| Public | Classement |
|---|---|
| Candidat, recruteur/entreprise, administrateur | MVP |
| Partenaire emploi ou école | POST (« partenaires », §4) |

### 2.18 Modèle économique (§19)
| Élément | Classement | Remarque |
|---|---|---|
| Accès candidat gratuit au lancement | MVP (« à confirmer ») | Aucun paiement |
| Accès recruteur : test gratuit puis formule entreprise | AMB (A9) | Facturation POST |

---

## 3. Synthèse

### 3.1 MVP obligatoire (définitif sous réserve des points §19 « à confirmer »)
Inscription et consentements ; profil candidat complet avec visibilité du profil et des coordonnées ; CV vidéo (capture, import, traitement, statuts, modération) ; entreprise, représentant, vérification manuelle, espace entreprise ; offres et critères ; recherche et filtres ; matching explicable ; fil recruteur, favoris, anti-répétition ; candidatures, statuts, notes, export ; invitations (à postuler, à un entretien hors vidéo in-app, demande d'information, Speed Meeting) ; messagerie ; notifications ; Speed Meeting et recrutement urgent (distant avec vidéo 1:1, et présentiel) ; signalement, blocage, modération ; console d'administration (dont communications administratives) ; statistiques et indicateurs ; sécurité, export et suppression traçables, sauvegardes testées ; FR/AR + RTL ; livrables §16 dont formation admin et reprise par un tiers.

### 3.2 MVP conditionnel
| Fonctionnalité | Arbitrage | Proposition |
|---|---|---|
| Annonces professionnelles non payantes + statistiques simples | A1 | Inclure |
| Entretien vidéo privé planifié dans l'app | A2 | Inclure |
| Espace recruteur web | A5 | Aucune proposition tranchée (voir A5) |

### 3.3 Post-MVP (ne pas développer, ne pas préparer par des tables/champs)
Multi-collaborateurs et rôles d'entreprise ; partage en équipe (sauf arbitrage A4 contraire) ; matching IA ; abonnements, facturation ; sponsorisation payante, mention « sponsorisé », ciblage publicitaire, campagnes et leur coût ; recommandations prédictives et automatisations avancées ; badges, vérification renforcée ; partenaires et écoles ; multilingue étendu (anglais compris) et international ; analyse vidéo automatique ; sous-titres automatiques ; formats publicitaires avancés ; lives un-vers-plusieurs (sauf arbitrage A3 contraire).

---

## 4. Arbitrages de périmètre (source autoritaire)

Statut de tous les arbitrages : **PROPOSITION — DÉCISION OUVERTE** (aucun n'est validé).

| # | Sujet | Constat dans le CDC | Proposition du cadrage | Impact si inclus au MVP | Bloque |
|---|---|---|---|---|---|
| A1 | **Annonces et publicité** (§7.5) | §4 classe « options sponsorisées » et « formats publicitaires avancés » en évolution ; §15 liste « Annonce sponsorisée » comme parcours critique de recette ; §7.5 décrit annonces, ciblage, résultats | **MVP potentiel** : annonces professionnelles **non payantes** (vidéo ou image, texte, bouton, date de fin), modérées, marquées « Annonce entreprise », statistiques simples (affichages, clics). **Post-MVP** : sponsorisation payante, facturation publicitaire, ciblage publicitaire avancé, campagnes payantes avancées. Le critère §15 « Annonce sponsorisée » est à **reformuler par écrit** en « annonce entreprise clairement identifiée et mesurable » | +1 lot (LOT 32) | LOT 32 |
| A2 | **Entretien vidéo privé** hors Speed Meeting | §9.3 cite les entretiens privés ; §7.4 exige l'invitation à un entretien ; §4 ne liste que « Speed Meetings et recrutements urgents » | **Inclure** au MVP (réutilise la brique vidéo 1:1 du Speed Meeting). Sans validation : l'invitation à entretien existe avec modalité présentiel/téléphone uniquement | +1 lot (LOT 31) | LOT 31 |
| A3 | **Lives un-vers-plusieurs** (pitchs candidats, événements emploi) | §9.3 les cite ; §4 ne les liste pas | **Post-MVP** | Élevé (diffusion, modération en direct, coût) | — |
| A4 | **Partager dans l'équipe** (§7.2) | Suppose plusieurs collaborateurs, post-MVP (§4, §7.1) | **Post-MVP** | Dépend du multi-collaborateurs | — |
| A5 | **Espace recruteur web** | §12.1 « recommandé » ; §19 proposition de départ « Web responsive et accès mobile », statut « à arbitrer » | **Pas de proposition tranchée** : option (a) mobile seul au MVP, web ensuite ; option (b) web recruteur responsive au MVP, conformément à la proposition de départ du §19. L'API le permet dans les deux cas | Option (b) : +2 à 4 lots non planifiés à ce jour | LOT 22 (fil) et suivants côté recruteur |
| A6 | **Sous-titres manuels** | §6.3 « souhaitable » | **Post-MVP** | Faible à moyen | — |
| A7 | **Modération avant ou après publication** (source autoritaire) | §10 exige file, motif, retrait, journal, sans préciser le moment | **Avant publication** (pré-modération). **Choix de l'utilisateur du 04/10/2026 pour la V1 (Lot 3.K) : après publication** — file des CV publiés non examinés ou signalés, refus motivé, jamais de suppression (D-055) | Charge et délai de publication (organisation : O-011) | LOT 17 |
| A8 | **Coût de campagne** (§7.5) | « si une facturation est activée » | **Post-MVP** | — | — |
| A9 | **Accès recruteur** (§19) | « Test gratuit puis formule entreprise — à définir » | MVP **sans aucun paiement** ; limites d'usage paramétrables | — | — |
| A10 | **Âge minimal** des candidats | Non traité | Fixer un âge minimal et son contrôle à l'inscription (avis juridique) | Juridique | LOT 09 |
| A11 | **Un compte = un rôle** (source autoritaire) | Deux univers séparés (§5) ; non précisé pour une même personne | Un compte = un rôle au MVP | Faible | LOT 09 |
| A12 | **Visibilité des coordonnées par défaut** | §5 « contrôle sur la visibilité de ... ses coordonnées » ; §7.1 accès complet après vérification | Options : jamais / après candidature ou invitation acceptée / entreprises vérifiées. Proposition de défaut : **après candidature ou invitation acceptée, entreprises vérifiées uniquement** | Faible | LOT 13 |
| A13 | **« Autres justificatifs »** (§6.2) | « uniquement si nécessaires » | Hors MVP (seul le CV PDF facultatif est géré) | Faible | — |
| A14 | **Origine et coût par inscription** (§14) | Nécessite données d'acquisition et de dépenses marketing | MVP : origine technique si disponible (plateforme, lien) ; coût par inscription calculé hors application — **mis en œuvre le 12/10/2026** (plateforme, code de source du lien, statistiques par source) | Faible | LOT 34 |

### 4.1 Points du CDC §19 « à confirmer » (rappel, non techniques)
Nom public ; marché initial Maroc ; langues FR/AR ; accès candidat gratuit ; durée maximale 90 s ; Speed Meeting central au MVP ; vérification entreprise manuelle ; hébergement (O-001) ; délai de garantie ; budget et planning.

---

## 5. Critères de recette CDC §15 → lots → tests

| Parcours critique (§15) | Critère d'acceptation (§15) | Lots | Tests principaux |
|---|---|---|---|
| Inscription | Le code est vérifié, le rôle est correct et les consentements sont enregistrés | 09, 10 | API (parcours complet, erreurs, limitations), Maestro inscription |
| CV vidéo | Le candidat enregistre ou importe, prévisualise, publie et retrouve sa vidéo | 15, 16, 17 | Fixtures vidéo, machine à états, Maestro, appareils réels |
| Fil recruteur | Les vidéos autorisées se chargent, les filtres agissent et les favoris persistent | 20, 21, 22 | API visibilité/anti-répétition, Maestro, profilage |
| Offre | Le recruteur crée, publie, modifie, suspend et clôture une offre | 19 | Unitaires transitions, API, Maestro |
| Candidature | Le candidat postule et les deux parties voient le bon statut | 23, 24 | Unitaires, API (notes invisibles au candidat), Maestro |
| Messagerie | Les utilisateurs autorisés échangent et peuvent bloquer ou signaler | 26, 27 | Intégration WebSocket, API autorisations, Maestro |
| Speed Meeting | L'entreprise crée un événement urgent, cible les candidats, envoie les notifications, gère les créneaux et enregistre les décisions | 28, 29, 30 | Machines à états, charge notifications, tests multi-appareils |
| Annonce sponsorisée | L'entreprise publie une campagne clairement identifiée, ciblée selon les critères autorisés et mesurable | 32 **si A1** | **Critère à reformuler selon A1** ; sans A1, ce parcours sort de la recette MVP par accord écrit |
| Administration | L'administrateur traite une vidéo, une entreprise et un signalement | 17, 18, 27, 33 | Playwright |
| Suppression | L'utilisateur demande la suppression et le traitement est traçable | 35 | Intégration cascade, réconciliation fournisseurs, `data_requests` |
| Sauvegarde | Une restauration de test est démontrée avant mise en production | 12, 38 | Exercice de restauration documenté |

Critères complémentaires issus du CDC (§12.3, §16) : reprise par un tiers démontrée (LOT 37) ; formation admin réalisée (LOT 37) ; accès et documentation remis (LOT 38).

Définition de « livré » (§15) : fonctionne sur l'environnement de test, respecte les maquettes validées, couvre les règles métier, sans anomalie bloquante, documenté.
