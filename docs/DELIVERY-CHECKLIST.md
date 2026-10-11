# Liste de livraison — écarts ouverts (CDC v1.0)

Audit post-implémentation du Lot 9 (Speed Meeting), 05/10/2026, sur le code et les tests réels ; consolidation du même
jour : SM-3 à SM-10 (sauf SM-7) et SM-13 traités. Une interface, une
doublure, un lien externe ou un test automatisé ne vaut **pas** exigence livrée. Statuts : **RED** (exigence MVP non
remplie), **YELLOW** (remplie partiellement ou sans preuve suffisante), **GREEN** (remplie et testée).
« Bloqué » : décision ouverte nommée ou identifiants externes manquants.

Mise à jour ciblée du lot console : frontend responsive `apps/admin` implémenté sur les API existantes, tests locaux et smoke navigateur avec réponses interceptées. **Pas de recette API/staging/opérateur signée.** Détails : [ADMIN-CONSOLE-REPORT.md](ADMIN-CONSOLE-REPORT.md). Les autres blocages restent inchangés.

## 1. Speed Meeting (§9.4) et recette (§15)

| # | Exigence | Statut | Bloqué par | Prochaine étape (la plus petite) | Test d'acceptation |
|---|---|---|---|---|---|
| SM-1 | Entretien vidéo court **dans l'application** (§9.3, §9.4 « Déroulement », §12.1 temps réel) | RED | D-013, O-004 (fournisseur, compte payant) | Décision du fournisseur ; pilote `LiveProvider` réel (jeton par inscription, durée courte) ; client vidéo mobile dans une build de développement (hors Expo Go) | Intégration : seul le candidat appelé obtient un jeton pour sa salle (autres : 403) ; recette sur 2 appareils en 4G |
| SM-2 | Notification **push** immédiate et rappels push (§9.2, §9.4) | RED | D-015 ; identifiants Apple (APNs) et Google (FCM) ; build EAS | Pilote `PushProvider` FCM HTTP v1 + APNs choisi par configuration ; enregistrement du jeton natif dans une build de développement | Unitaires (contenu, jeton masqué, nouvel essai) ; réception réelle d'une alerte et d'un rappel sur iOS et Android |
| SM-3 | Annonce dans **l'espace de l'entreprise** côté candidat (§9.4 « Diffusion », §7.1) | GREEN — 05/10/2026 : `GET /v1/candidate/companies/{id}` et écran « Entreprise » (tests d'intégration et mobiles) | — | `GET /v1/candidate/companies/{id}` (fiche publique, offres ouvertes, événements à venir ; refusée, restreinte ou bloquée → 404) ; écran mobile ouvert depuis l'offre et l'événement | Intégration : visibilité (restreinte, blocage, brouillon masqués) ; gardes de forme mobiles |
| SM-4 | Annulation d'un **brouillon** | GREEN — corrigé par `20261009090000000_lot9b_speed_meeting_hardening` (test de non-régression) | — | Migration corrective de `speed_meetings_published_check` : `status <> 'DRAFT' OR published_at IS NULL` et `status NOT IN ('PUBLISHED', 'LIVE', 'ENDED') OR published_at IS NOT NULL` | Intégration : annuler un brouillon → 200, statut CANCELLED (aujourd'hui : violation de contrainte → 500, prouvée sur base jetable) |
| SM-5 | Événement publié jamais ouvert, date passée : jamais clôturé, absences non enregistrées | GREEN — clôture automatique dans la boucle des rappels (test d'intégration) ; règle « présents non reçus » : O-050 | Règle produit (O-050) | Clôture automatique par la boucle des rappels après `ends_at` (règle à valider) | Intégration : événement échu → ENDED, inscrits confirmés → NO_SHOW |
| SM-6 | Rappels envoyés à un compte suspendu ou à un candidat qui a bloqué l'entreprise depuis l'inscription | GREEN — rappels filtrés (compte actif, aucun blocage), test d'intégration | — | Filtrer compte actif et blocage dans `dueEventReminders` / `dueSlotReminders` | Intégration : aucun rappel dans ces deux cas |
| SM-7 | Retrait du consentement : alertes déjà en file push non annulées ; pas d'historique du consentement | GREEN — Lot 10 : retrait daté (`urgent_alerts_withdrawn_at`), alertes en attente d'envoi push annulées (test d'intégration) | — | Au retrait : `push_status = 'NONE'` des alertes en attente ; historique (date de retrait) | Intégration : retrait → aucune alerte en attente |
| SM-8 | Isolation entre entreprises (événement ou inscription d'une autre entreprise) | GREEN — test d'intégration d'isolation (404) | — | Ajouter le cas au test d'intégration | Recruteur B sur événement et inscription de A → 404 |
| SM-9 | Liste des inscriptions limitée à 2 000 lignes sans pagination | GREEN — pagination par curseur, filtre par statut (tests d'intégration, unitaires et mobiles) | — | Pagination ou compteur « liste tronquée » | Intégration : liste paginée |
| SM-10 | Modération d'un événement signalé (§10) | YELLOW — API de retrait motivé/journal existante ; inspecteur et retrait dans `apps/admin`, accessibles depuis le signalement | Recette API/staging/opérateur | Recette réelle du retrait et de l'historique | Retrait → invisible, inscrits notifiés ; aucun live/provider ajouté |
| SM-11 | Textes en arabe et affichage RTL (§12 « français et arabe, droite à gauche ») | RED (traductions) / YELLOW (RTL) | O-015 (registre arabe) ; §19 « Langues MVP à confirmer » | Après O-015 : catalogue `ar.ts` complet et test « aucune clé manquante » ; contrôle visuel RTL | Test de catalogue ; captures RTL sur appareil |
| SM-12 | Maquettes validées des écrans Speed Meeting (§15 « respecte les maquettes validées », §16) | RED | Validation Choof CV | Maquettes des 5 écrans (fil, détail candidat, liste, éditeur, tableau de bord) | Validation écrite |
| SM-13 | Documentation fonctionnelle et technique du Lot 9 (§15, §16) | GREEN — [database/speed-meetings.md](database/speed-meetings.md) | — | `docs/database/speed-meetings.md` (modèle, états, règles, API) | Relecture |
| SM-14 | Recette sur l'environnement de test et sur appareils réels ; procès-verbal (§15) | RED | Environnement de test (staging) absent ; appareils | Recette iPhone et Android du parcours §15 « Speed Meeting » | Procès-verbal signé, anomalies classées (§15.1) |

## 2. Livrables (§16), hors Lot 9

| # | Livrable | Statut | Bloqué par | Prochaine étape |
|---|---|---|---|---|
| L-1 | Applications Android et iOS prêtes à soumettre | YELLOW — configuration prête (09/10/2026) : identifiant `ma.choofcv.app`, version 1.0.0, profils EAS `preview` et `production` (`apps/mobile/eas.json`) ; aucun build réalisé | Compte Expo, comptes Apple et Google de Choof CV ; icône et écran de démarrage validés ; API de préproduction HTTPS | `eas init`, `eas build --profile preview`, puis `production` et soumission |
| L-2 | Console d'administration | YELLOW — frontend responsive implémenté et testé localement | Staging, accès staff, maquettes/recette opérateur | Recette réelle selon ADMIN-CONSOLE-REPORT.md |
| L-3 | Documentation installation, déploiement, sauvegarde, exploitation | YELLOW (installation locale seulement : `LOCAL-RUNBOOK.md`) | Hébergement (O-001) | Lot 13 |
| L-4 | Plan de tests, résultats de recette, liste des anomalies | YELLOW (tests automatisés seulement) | Recette réelle | Plan de recette par parcours §15 |
| L-5 | Comptes, services tiers et accès remis à Hiba Ghiati | RED | Comptes à créer par Choof CV | Inventaire des comptes |
| L-6 | Maquettes validées de tous les parcours | RED (UI-0 : direction retenue pour le développement, **non signée par Choof CV** — palette et logo « non validés officiellement » selon `ui-ux-prototype/README.md` ; aucun écran Speed Meeting, administration ni Lot 10) | Validation Choof CV | Compléter les maquettes |

## 3. Audit MVP du Lot 10 (CDC §4, §5–§15) — 05/10/2026

Statut au regard du CDC, après le Lot 10. « GREEN (API) » : règle métier livrée et testée par l'API et l'application,
recette sur appareil et maquettes validées restant à faire (§15) — voir SM-12, SM-14, L-6.

| # | Exigence | Réf. CDC | Statut | Preuve | Bloqué par | Prochaine étape |
|---|---|---|---|---|---|---|
| G-1 | Récupération du mot de passe | §9.2, §11 | GREEN (API) — envoi réel YELLOW | `lot10.int.test.ts` ; écran « Mot de passe oublié » | Envoi réel : O-005 (SMS), O-006 (e-mail) | Pilote d'envoi réel après choix des fournisseurs |
| G-2 | Langue de l'utilisateur enregistrée | §6.1, §13 | GREEN (API) | préférences du compte ; synchronisation à la connexion | — | — |
| G-3 | Contrôle des notifications (push par catégorie) | §5 | GREEN (API) — push réel RED (SM-2) | test du distributeur (catégorie refusée → NONE) | D-015 | voir SM-2 |
| G-4 | Copie des données | §11 | GREEN (API) | export sans clé ni empreinte, tracé | Notes internes : O-014 | Après O-014 : périmètre définitif |
| G-5 | Suppression du compte demandée et traçable | §11, §15 | YELLOW | demande tracée, compte inactif et invisible, annulation journalisée | **Effacement définitif : O-014** (délai de grâce, conservation des preuves §9.1, réconciliation des fichiers) | Après O-014 : traitement d'effacement, test de cascade |
| G-6 | Statistiques d'administration | §10, §14 | YELLOW — API et dashboard local | `GET /v1/admin/stats`, `apps/admin` | Recette ; origine/coût A14 et KPIs non exposés restent manquants | Recette réelle du dashboard |
| G-7 | Paramètres : durée vidéo, limites, versions minimales | §10 | YELLOW — API et écran local | journal, configuration publique, écran « mise à jour », console | Recette opérateur ; valeurs provisoires inchangées | Recette réelle des modifications |
| G-8 | Référentiels administrables | §10 | YELLOW — API et écran local | création, désactivation, codes stables, console | Données/libellés approuvés ; recette | Recette réelle |
| G-9 | Ajout manuel contrôlé des compétences | §6.2, §10 | YELLOW — API et écran local | validation, refus, notification, console | Recette et libellés approuvés | Recette réelle |
| G-10 | Gestion des offres par l'administration | §10 | YELLOW — API et écran local | retrait motivé, non republiable, console | Recette réelle | Recette réelle |
| G-11 | Contenus : FAQ, règles, aide, textes légaux, bannières, communications | §10 | YELLOW | pages versionnées, bannières, communications ; lien depuis l'inscription ; console locale | **Textes à fournir par Choof CV** ; textes juridiques : avis juridique (version des consentements provisoire) ; recette console requise | Saisie des textes validés et recette réelle ; aucune approbation juridique inventée |
| G-12 | « Ignorer » et anti-répétition du fil | §7.2 | GREEN (API) — valeurs provisoires O-051 | `lot10.int.test.ts` | Valeurs : O-051 | Valider les valeurs |
| G-13 | Arabe et affichage de droite à gauche | §6.1, §12.2 | RED | catalogue `ar.ts` vide | O-015 | voir SM-11 |
| G-14 | Événements analytiques pseudonymisés, mesure | §12.1, §13, §14 | YELLOW — instrumentation locale partielle | événements d'opérations dans les logs JSON ; version/date/contexte fixe, HMAC par processus ; tests unitaires et HTTP | O-019, politique de collecte/conservation, pseudonymisation durable : validation externe ; KPI complets non implémentés | Collecteur et mesures validés ; voir LOCAL-CDC-GAPS-REPORT.md |
| G-15 | Annonces professionnelles de l'entreprise | §7.5, §15 « Annonce sponsorisée » | YELLOW — implémentées et testées (07–09/10/2026) : texte, mention sponsorisée, bouton d'action, date de fin, ciblage professionnel, résultats ; **image et vidéo verticale** (09/10/2026 : contrôles 9:16, traitement, publication bloquée tant que la vidéo n'est pas prête) | `campaigns.int.test.ts` (16), `campaign-media.int.test.ts` (7), `campaigns.test.ts` mobile ; console admin (retrait) | **A1** (périmètre MVP à confirmer par Choof CV) ; recette sur appareil | Confirmation A1, recette §15 « Annonce sponsorisée » |
| G-16 | Entretien vidéo privé hors Speed Meeting | §9.3, §7.4 | RED | invitation à entretien présentiel ou téléphone seulement | **A2** ; D-013 / O-004 | Après A2 et D-013 |
| G-17 | Visibilité des coordonnées du candidat | §5, §7.1 | YELLOW | coordonnées jamais exposées à l'entreprise | **A12** | Après A12 |
| G-18 | Plafond d'offres d'une entreprise non vérifiée | §7.1 | YELLOW — garde technique testée | paramètre administrable ; nul bloque désormais publication/reprise non vérifiée ; 0 interdit, valeur finie plafonne, vérifiée exemptée | **O-038** (valeur, toujours non inventée) | Saisir une valeur approuvée dans les paramètres |
| G-19 | E-mails et SMS transactionnels | §9.2 | YELLOW — e-mail : envoi réel attesté le 09/10/2026 (Gmail de test choofcv@gmail.com, inscription depuis l'iPhone, code reçu et accepté) ; SMS Twilio implémenté (09/10/2026), envoi réel non encore attesté | `verification-email.int.test.ts` : inscription et mot de passe oublié par un vrai envoi SMTP vers Mailpit jetable, 503 si SMTP injoignable ; `verification-email.test.ts` | Compte SMTP du fournisseur e-mail (O-006) ; fournisseur SMS (O-005) | Lancement : fournisseur e-mail professionnel sur le domaine de Choof CV (Gmail limité aux tests) ; SMS : compte Twilio, recette d'un envoi réel |
| G-20 | Console d'administration responsive | §12.1, §16 | YELLOW — frontend local implémenté | `apps/admin` ; tests, build, smoke navigateur avec fixtures | Recette API/staging/opérateur, accès et maquettes ; fonctions non exposées signalées | voir L-2 et ADMIN-CONSOLE-REPORT.md |
| G-21 | Espace recruteur web | §12.1 « recommandé », §19 | RED (si retenu) | application mobile seulement | **A5** | Après A5 |
| G-22 | Préproduction, sauvegardes testées, restauration démontrée | §11, §12.2, §15 | YELLOW — sauvegarde cohérente base + fichiers, vérification SHA-256, restauration contrôlée (migrations et lignes de chaque table) et exercice réalisé le 10/10/2026 sur l'environnement de développement (71 tables, 9 fichiers) : [BACKUP-RESTORE.md](BACKUP-RESTORE.md) ; **préproduction absente** | `backup.int.test.ts` (7 cas, vrais `pg_dump`/`pg_restore` 18.6) | O-001, O-029 (hébergement), O-013 (fréquence, conservation, RPO/RTO) | Planifier la tâche et refaire l'exercice sur la préproduction ; copie hors site chiffrée |
| G-23 | Âge minimal des candidats | (non traité par le CDC) | — | — | **A10** | Après A10 |
| G-24 | Signalement des offres, des entreprises et des annonces | §5, §7.5, §10, §13 | GREEN (API) — 10/10/2026 : par le candidat, objet qui lui est visible, preuve figée, file d'administration filtrable avec lien vers l'entreprise concernée ; bouton « Signaler » sur l'offre, l'espace entreprise et l'annonce | `report-targets.int.test.ts` (6 cas, rollback compris) | — | Recette sur appareil |
| G-25 | Sous-titres saisis ou corrigés par le candidat | §6.3 « saisie manuelle ou correction souhaitable » | GREEN (API) — 11/10/2026 : français ou arabe (droite à gauche), texte complet réparti automatiquement puis corrigé, règles contrôlées (ordre, 0,3 à 10 s, 120 caractères, 2 lignes, fin avant la vidéo) ; affichés par-dessus la vidéo dans le fil, le détail candidat et les candidatures (copie figée) ; visibles en modération et dans l'export des données ; supprimés au remplacement de la vidéo | `video-subtitles.int.test.ts` (7 cas), tests mobiles des règles et du découpage ; **essai sur iPhone réussi le 11/10/2026** (saisie, répartition, affichage) | Sous-titres **automatiques** : évolution (§6.3) | Recette formelle (procès-verbal §15) |
| G-26 | Reprise d'un téléversement interrompu | §12.2 | GREEN (API) — 11/10/2026 : vidéo envoyée par morceaux de 1 Mio, chacun confirmé par le serveur ; coupure : nouveaux essais automatiques, puis « Renvoyer » reprend à la position reçue (sans doublon ni renvoi de ce qui est arrivé) ; avancement en % ; session personnelle de 24 h, morceaux supprimés après usage ou abandon ; repli sur l'envoi en une fois si le fichier n'est pas lisible par morceaux | `video-uploads.int.test.ts` (5 cas, coupure simulée), `resumableUpload.test.ts` (6 cas) | Reprise **après redémarrage de l'application** non conservée (la session reste valable 24 h côté serveur) | Recette sur iPhone (couper le Wi-Fi pendant l'envoi) |
| G-27 | Liens d'accès limités dans le temps pour les fichiers privés | §11 | GREEN (API) — 11/10/2026 : lien signé par fichier, lié à la session, à la lecture et à l'adresse exacte, valable 1 h ; à l'usage, la route applique ses contrôles d'accès habituels (profil masqué, entreprise restreinte… : refus immédiat) ; déconnexion ou compte suspendu : liens refusés aussitôt ; l'application affiche photos, logos, miniatures et images d'annonces par ces liens (mise en cache possible), avec repli sur la session ; vidéos : liens signés du streaming (D-011) | `media-links.int.test.ts` (6 cas), `mediaLinks.test.ts` (6 cas) | — | Recette sur appareil |

## 4. Audit final d'acceptation — 05/10/2026 (état du dépôt : `main` @ `4730be5` + modifications non commitées des Lots 1 à 10)

**Portée des statuts.** Dans les sections 1 à 3, « GREEN » signifie : règle métier livrée et prouvée par des tests
automatisés (API, intégration, application). **Aucune exigence n'est acceptée au sens du §15** : aucun environnement
de test (préproduction) n'existe, aucune maquette n'est signée par Choof CV (L-6), aucune recette sur appareil
réel n'est consignée dans un procès-verbal (SM-14) et la documentation d'exploitation est incomplète (L-3).

**Constats de l'audit (documentation).**

| # | Constat | Correction |
|---|---|---|
| A-1 | `MVP-SCOPE.md` (ligne Speed Meeting) indique « livré par l'API et l'application » alors que l'entretien vidéo intégré manque (SM-1) et qu'aucune recette n'existe | Lire « règles livrées, non acceptées » ; SM-1 et SM-14 font foi |
| A-2 | `LOCAL-RUNBOOK.md` s'arrête au Lot 3.I : aucune procédure pour la messagerie, l'administration (`db/staff.ts`), le matching, le Speed Meeting ni le Lot 10 | Compléter le guide (§12.3, §16) |
| A-3 | Aucune procédure de sauvegarde, de restauration, de déploiement ni de reprise par un tiers (§11, §12.3, §15 « Sauvegarde ») | Sauvegarde et restauration : [BACKUP-RESTORE.md](BACKUP-RESTORE.md) (10/10/2026) ; déploiement et reprise par un tiers : L-3 reste YELLOW |
| A-4 | Contradiction du CDC sur l'annonce sponsorisée : §4 classe « options sponsorisées » en évolution, §7.5 décrit annonces et publicités, §15 en fait un parcours critique de recette | Décision A1 OUVERTE ; exigence conservée (G-15) |
| A-5 | Ancien écart de lien des consentements et de version affichée | Instantanés immuables et IDs affichés acceptés explicitement ; régression publication entre lecture et acceptation testée. Textes approuvés absents : blocage mobile, preuves historiques provisoires non promues en preuves légales |
| A-6 | Médias privés servis par l'API authentifiée (jamais publics), sans lien à durée limitée ; aucune compression ni diffusion adaptative côté serveur (vidéo servie telle qu'envoyée) | Compression FFmpeg (Lot local MVP) puis **streaming adaptatif HLS** des CV vidéo (10/10/2026, D-011) : 360p/540p/720p, liens de lecture signés valables 1 h (`video-stream.int.test.ts`, vrai encodeur) ; restent en lecture progressive authentifiée : vidéos des annonces et console d'administration ; fournisseur vidéo (O-003) non requis ; liens de fichiers à durée limitée (11/10/2026, G-27) |



## Complément technique de durcissement — 05/10/2026

Voir [HARDENING-OPERATIONS.md](HARDENING-OPERATIONS.md) pour les procédures réellement disponibles et leurs limites. Le mécanisme de lien des consentements aux instantanés publiés existe désormais (Lot 10.B), sans création de textes juridiques ; les versions provisoires restent sans document et ne valent pas validation légale. La preuve de sauvegarde/restauration et les mesures, lorsqu’elles ont été exécutées avec succès, figurent dans `docs/evidence/hardening-evidence.json`. L-3/G-22 restent partiels : aucune préproduction, sauvegarde automatique de production ni restauration des médias n’est livrée. Les exigences interdites dans cette continuation et les décisions ouvertes conservent leur statut et leur portée MVP. Aucun résultat de mesure API ne vaut recette écran <2s.
