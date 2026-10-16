# Entretiens natifs et push — 8 octobre 2026

Le mobile original conserve son design, ses composants et ses écrans Speed Meetings. Le bouton de participation peut ouvrir un entretien intégré, dans une feuille existante, avec caméra/micro, état de connexion/reconnexion et sortie. Les médias restent désactivés jusqu'à une action explicite du participant. Quitter, changer de session ou passer en arrière-plan déconnecte la salle et libère les médias. La lecture périodique de l'événement ferme l'entretien lorsqu'il se termine ou devient inaccessible ; une erreur de lecture ferme aussi la feuille.

L'implémentation est optionnelle : sans identifiants LiveKit, le serveur annonce `available: false` et conserve le lien HTTPS fourni par l'entreprise. Aucun serveur payant ni compte tiers n'est créé. Expo Go continue de charger le mobile sans initialiser WebRTC ou les push natifs. Pour les fonctions natives, construire et installer l'application de développement depuis `apps/mobile`, puis une build signée pour la livraison.

Les deux routes POST sont protégées par les sessions vérifiées actuelles et répondent avec `Cache-Control: no-store` :

- `/v1/candidate/speed-meetings/:id/live-session`
- `/v1/recruiter/speed-meetings/:id/registrations/:registrationId/live-session`

L'API exige un événement REMOTE/LIVE non échu, une inscription CONFIRMED/IN_INTERVIEW, le bon candidat ou l'entreprise propriétaire et l'absence de blocage. Les jetons LiveKit sont émis uniquement lors de l'entrée explicite, sont valables 120 secondes et autorisent la salle précise, la caméra et le micro. Ils ne contiennent ni nom ni e-mail. Les lectures ordinaires de l'événement ne fournissent aucun jeton. Une salle accepte deux participants. Fin d'entretien, clôture manuelle, clôture automatique et retrait administratif demandent sa suppression au SFU.

Limite à valider en recette : avec LiveKit auto-hébergé, supprimer une salle ne révoque pas un JWT déjà émis. Pendant sa validité restante, il peut encore permettre une reconnexion. Le backend refuse tout nouveau jeton après la fin. Une révocation immédiate, y compris blocage/logout d'un client qui ignorerait les instructions du mobile, exige une politique SFU supplémentaire. Ne pas présenter le délai de 120 secondes comme une expiration automatique d'une connexion déjà établie.

Le nouveau dispatcher envoie les notifications métier originales via FCM HTTP v1 sur Android et APNs HTTP/2 sur iOS. Les clés restent sur le serveur, l'authentification FCM utilise une assertion RSA et celle d'APNs une signature P-256. Les messages affichés sont génériques FR/AR, avec les identifiants nécessaires à la navigation et celui du destinataire ; aucune conversation privée ni CV n'est envoyé au fournisseur. Un appui sur le push ouvre l'écran existant, aussi après un lancement à froid, uniquement pour le compte destinataire.

La migration `003-native-push.sql` lie les appareils à la session actuelle, avec suppression en cascade lors du logout/rétablissement du mot de passe. Les anciennes inscriptions sans session doivent être réenregistrées lors de la prochaine connexion. Un token déplacé vers un autre compte est retiré de l'ancien compte. Les sessions expirées et les comptes suspendus/non vérifiés ne reçoivent plus d'envoi. Les préférences `/v1/account/preferences` sont maintenant persistées ; désactiver une catégorie annule ses push en attente. Les alertes urgentes exigent aussi le consentement du profil, et les blocages de l'événement, de la conversation ou de l'invitation sont vérifiés avant l'envoi.

Les verrous PostgreSQL évitent deux dispatchers concurrents sur la même notification. Les accusés par appareil et version de notification empêchent les répétitions normales lors d'un échec partiel et permettent d'envoyer une nouvelle mise à jour de conversation. Les erreurs temporaires suivent un délai croissant et au plus cinq tentatives. Les tokens explicitement invalidés par FCM/APNs sont retirés ; `INVALID_ARGUMENT` seul ne supprime pas un token FCM. `SENT` signifie accepté par le fournisseur, pas reçu sur le téléphone. Un arrêt du processus après acceptation externe, avant la persistance de l'accusé, peut encore provoquer un doublon. Sans fournisseur configuré, aucune file n'est consommée. Une plateforme non configurée reste en attente.

Configuration et lancement local :

```powershell
$env:pnpm_config_verify_deps_before_run='warn'
pnpm.cmd --filter @choofcv/api build
pnpm.cmd --filter @choofcv/api db:migrate
pnpm.cmd --filter @choofcv/api db:migrate:business
pnpm.cmd --filter @choofcv/mobile exec expo prebuild --platform android --no-install
pnpm.cmd --filter @choofcv/mobile exec expo run:android
```

Les variables `LIVEKIT_*`, `PUSH_FCM_SERVICE_ACCOUNT_FILE` et `PUSH_APNS_*` sont décrites dans `.env.example`. Toute configuration partielle échoue au démarrage avec un message qui ne contient aucune clé. L'hôte LiveKit nécessite des transports/TURN accessibles entre réseaux et TLS en production. Le fichier Google destiné à la build doit correspondre à `CHOOFCV_ANDROID_PACKAGE` ; le topic APNs doit correspondre à `CHOOFCV_IOS_BUNDLE_ID`, avec les droits de signature/Push Notifications et le bon environnement sandbox/production. Les identifiants par défaut `ma.choofcv.development` concernent uniquement la build locale et ne sont pas des identifiants validés pour livraison.

État local : aucune clé LiveKit/Firebase/Apple n'est configurée et aucun téléphone USB n'est connecté. Les transports sont vérifiés par des tests avec clés synthétiques et réponses simulées, et les règles métier par PostgreSQL isolé. Cela ne prouve ni la réception native ni l'échange audio/vidéo entre deux appareils. Restent la configuration des comptes appartenant au projet, une build signée, la recette Android/iPhone (réseaux distincts, permissions/refus, appel, reconnexion, fin, push premier plan/arrière-plan/app fermée), et le reste du CDC décrit dans l'audit. Le garde-fou qui interdit l'authentification locale en production reste actif.

Vérification native locale : `expo prebuild --platform android --no-install` réussit avec les plugins. La compilation `:app:assembleDebug` s'arrête lors de la génération du cache `gradle-api-9.3.1.jar` ; l'espace restant sur C était alors environ 250 Mo. Seul le cache Gradle créé par cette tentative a été nettoyé. Aucune APK n'a été produite et la compatibilité native compilée n'est donc pas certifiée ; libérer plusieurs Go avant la prochaine compilation. Les fichiers Android/iOS générés ne sont pas versionnés : ils sont reproductibles avec la configuration Expo.

L'export Hermes Android/iOS de cette intervention échoue également avec `ENOSPC` dans Expo : les bundles finaux ne sont pas certifiés. Les nouveaux fichiers Metro de cette tentative ont été nettoyés dans le cache temporaire, sans suppression de documents personnels. L'adresse Wi-Fi a changé depuis le 7 octobre ; les configurations locales API/mobile ont été mises à jour vers `192.168.110.140`.

Références primaires : [LiveKit Expo](https://docs.livekit.io/transport/sdk-platforms/expo/), [jetons et révocation LiveKit](https://docs.livekit.io/frontends/reference/tokens-grants/), [configuration Expo push](https://docs.expo.dev/push-notifications/push-notifications-setup/), [FCM HTTP v1](https://firebase.google.com/docs/cloud-messaging/send/v1-api), [erreurs FCM](https://firebase.google.com/docs/cloud-messaging/error-codes), [requêtes APNs](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns).

Validation du code : 68 tests API, 25 tests d'intégration PostgreSQL et 314 tests mobile réussis ; typage/lint API et mobile, build API et contrôle des licences réussis (889 paquets, aucune licence non autorisée). Les tests d'intégration emploient deux schémas temporaires et des fournisseurs simulés. Les nouveaux cas couvrent l'accès pendant l'entretien, les propriétaires, l'indisponibilité, la fermeture manuelle/automatique, les retries par appareil/version, les préférences, le consentement, le blocage et la suppression des appareils au logout. La migration 003 a été appliquée localement ; après redémarrage, les clients mobiles originaux acceptent de nouveau les pages et l'événement réel existant de Hiba, sans création d'événement fictif.
