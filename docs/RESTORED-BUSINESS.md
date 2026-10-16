# Discovery, offres et messagerie — 7 octobre 2026

> Suite du 8 octobre : préférences de compte/push et transports natifs ajoutés ; voir [NATIVE-LIVE-PUSH.md](NATIVE-LIVE-PUSH.md). Activation fournisseurs et recette sur appareils restent nécessaires.

Les modules métier de l'application originale sont réintégrés dans l'API actuelle, sans modifier le mobile ni son design. Le dossier source `CHOOFCV-auth` reste inchangé.

- Discovery : profils visibles, filtres, favoris, masquage et consultation privée des CV vidéo ; profils candidat et publication des médias.
- Offres et candidatures : brouillon, modification, publication, recherche, candidature, retrait, suivi recruteur, recommandations et fiche publique entreprise.
- Messagerie : conversations liées aux candidatures/invitations, texte, pièces jointes privées, lecture, blocage, archivage et signalement.
- Notifications : liste et pagination réunissent les événements actuels et les notifications métier originales ; le compteur de messages provient des conversations réelles.

`choofcv_v1` reste responsable des sessions actuelles. Le pont métier vérifie ces sessions à chaque requête, synchronise les comptes vérifiés avec leurs identifiants exacts dans `public`, et refuse les conflits d'identité, suspensions et demandes de suppression. Aucun ancien mécanisme de connexion n'est réactivé. Les anciennes offres et conversations sont utilisées dans leurs tables d'origine ; aucune donnée fictive n'est ajoutée à la base réelle.

Activation : `AUTH_ENABLED=true`, `RESTORED_BUSINESS_ENABLED=true`, `RESTORED_BUSINESS_SCHEMA=public`. Les paramètres `MEDIA_S3_*` permettent l'accès au stockage privé existant. Pour une base neuve : compiler l'API, appliquer `pnpm --filter @choofcv/api db:migrate`, puis `pnpm --filter @choofcv/api db:migrate:business`. Cette seconde commande respecte le registre des 22 migrations originales ; ne pas changer un fichier déjà appliqué. Le schéma métier doit être distinct du schéma d'identité.

Validation : 16 tests d'intégration PostgreSQL dans deux schémas temporaires couvrent les parcours identité/Speed Meetings et découverte → offre publiée → candidature → messages et pièce jointe, l'isolation des comptes, les profils cachés, les compteurs, le blocage, le retrait, la suspension et la déconnexion. Les médias des tests sont synthétiques ; la lecture de deux vidéos privées existantes a été vérifiée séparément sur le stockage local. Les clients originaux du mobile ont également validé les réponses du serveur local. Le rendu sur téléphone n'est pas certifié par ces contrôles.

La vérification entreprise et les limites de publication d'offres sont conservées : la société de Hiba reste dans son état réel. Une société non vérifiée avec une limite non configurée ne peut pas publier une offre. Les écrans Speed Meetings sont maintenant raccordés : voir [MOBILE-SPEED-MEETINGS.md](MOBILE-SPEED-MEETINGS.md). La livraison push externe et la visio intégrée restent à compléter ; ce document ne certifie pas tout le MVP prêt à livrer.
