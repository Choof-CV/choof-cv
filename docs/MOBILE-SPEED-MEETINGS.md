# Speed Meetings dans l'application originale — 7 octobre 2026

> Suite du 8 octobre : [entretiens natifs et push](NATIVE-LIVE-PUSH.md). Les deux fournisseurs sont maintenant implémentés derrière une configuration optionnelle. Sans identifiants configurés, le comportement décrit ici (lien HTTPS et aucun envoi externe) reste actif. Les ajouts dans les écrans utilisent les composants et le thème d'origine.

Les écrans Speed Meetings existants utilisent maintenant leurs routes métier, sous `/v1/recruiter/speed-meetings`, `/v1/candidate/speed-meetings` et `/v1/candidate/speed-meeting-alerts`. Aucun écran, style, composant ou élément de navigation mobile n'est modifié.

Le module métier original est monté dans `RestoredBusinessModule`, avec le pont d'identité actuel : comptes vérifiés et sessions opaques actuelles, vérification des rôles, suspension et isolement des entreprises. Les données utilisent les tables `public.speed_meetings` déjà migrées, les entreprises et profils complets de Discovery, leurs compétences, disponibilités, expériences et métiers. Les identifiants ne viennent jamais d'un rôle ou d'un propriétaire fourni par le client. Aucun compte ni événement fictif n'est ajouté à la base réelle.

- Recruteur : création en brouillon, modification, publication, diffusion sur la fiche entreprise, urgence ciblée, invitations individuelles/collectives, pagination des inscrits, ouverture/clôture/annulation, tableau de bord, présence, appel dans l'ordre, fin, absence et décision.
- Candidat : fil et détail, critères, consentement urgence désactivé par défaut, inscription/confirmation/refus, créneau ou liste d'attente, désinscription et promotion, salle d'attente, présence et décision reçue.
- Notifications : événements métier réels consultables dans la liste et les compteurs existants ; rappels événement/créneau idempotents ; fermeture automatique des événements échus. Retirer le consentement annule les alertes urgentes push encore en attente.
- Confidentialité : brouillons invisibles, accès invité contrôlé, critères vérifiés pour l'accès sur inscription, lien visio révélé seulement au candidat appelé, un seul entretien à la fois. La promotion ignore les candidats suspendus ou ayant un blocage avec l'entreprise.
- Administration : consultation et retrait motivé d'un événement via API staff, avec journal et notifications. Cela ne remplace pas la console admin complète restant à livrer.

Les règles de l'application originale sont conservées : une entreprise non refusée/restreinte peut publier un Speed Meeting ; l'alerte urgente ciblée exige une entreprise vérifiée. Les offres gardent leurs propres plafonds. Aucune validation fictive de l'entreprise de Hiba n'est effectuée.

La visio de ce lot passe par le lien HTTPS saisi par l'entreprise et ouvert depuis le bouton déjà présent quand le candidat est appelé. Le fournisseur intégré indique honnêtement `available: false`. Les push sont enregistrés en attente, sans envoi externe. Visio intégrée/TURN et livraison des push constituent le lot suivant, avec recette sur téléphones.

L'ancien moteur simplifié `/v1/speed-meetings`, le mode `recipe` et la page web `/recruitment` restent des parcours de recette distincts. Leurs événements, profils simplifiés et consentements ne sont pas automatiquement migrés vers les tables métier originales. Pour tester le parcours livré ici, utiliser l'application habituelle, son profil complet et ses écrans Speed Meetings. Les nouvelles données sont persistantes dans les tables métier et lisibles entre instances API.

Validation automatisée : 23 tests d'intégration PostgreSQL réussis, dont sept nouveaux parcours Speed Meetings avec les parsers de réponse originaux du mobile. Ils couvrent formulaires/rôles/propriétaires/diffusion, critères/consentement/alertes sans doublon, capacité entre deux instances et promotion, saut des comptes suspendus/bloqués, invitations/refus, ordre de passage/lien privé/décisions, rappels/clôture/annulation. Les quatre parcours Discovery/offres/messagerie et les douze parcours identité/recette sont également vérifiés. Les bases de test utilisent des schémas temporaires contrôlés et nettoyés. Typage, lint, build et les 63 tests API réussis.

Après redémarrage du serveur local, le client mobile original a accepté la liste et le détail d'un Speed Meeting déjà existant pour le compte de Hiba, ainsi que les autres pages restaurées. La session de contrôle a été supprimée ; aucun événement de démonstration n'a été créé dans la base réelle.

```powershell
$env:CHOOFCV_TEST_EXISTING_DATABASE='true'
$env:pnpm_config_verify_deps_before_run='warn'
pnpm.cmd --filter @choofcv/api exec vitest run --config vitest.integration.config.mts test/integration/restored-business.test.ts test/integration/identity-meetings.test.ts
```

La validation automatisée ne certifie pas le rendu sur téléphone, la réception des push ou un entretien audio/vidéo entre appareils. La configuration locale utilise les tables et catalogues existants ; sur une base neuve, appliquer les migrations identité et métier suivant `RESTORED-BUSINESS.md`.
